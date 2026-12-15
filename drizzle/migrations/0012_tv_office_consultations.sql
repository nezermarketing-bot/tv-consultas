BEGIN;
-- Office-funded operation: keep one active order globally, quarantine review without deleting or marking it paid.
DROP INDEX public.tv_real_pilot_one_active;
CREATE UNIQUE INDEX tv_real_pilot_one_active ON public.tv_real_pilot_orders((true)) WHERE status IN('queued','processing');
ALTER TABLE public.tv_real_pilot_orders DROP CONSTRAINT tv_real_pilot_orders_slug_check;
ALTER TABLE public.tv_real_pilot_orders ADD CONSTRAINT tv_real_pilot_orders_slug_check CHECK(slug IN('diagnostico-seis-bases','rating','spc-brasil','boa-vista','quod','cenprot','cadin'));
CREATE OR REPLACE FUNCTION public.tv_real_pilot_begin(_org uuid,_actor uuid,_attempt uuid,_slug text,_doc text,_mask text,_type text,_auth text,_cost integer,_items jsonb) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE o public.tv_real_pilot_orders%ROWTYPE; n integer; total bigint; slugs text[];
BEGIN
 PERFORM public.tv_real_pilot_assert_admin(_org,_actor);
 PERFORM pg_advisory_xact_lock(20261214,910);
 IF _doc IS NULL OR _doc !~ '^[0-9]{11,14}$' OR (_type='cpf' AND length(_doc)<>11) OR (_type='cnpj' AND length(_doc)<>14) OR _type NOT IN('cpf','cnpj') OR _doc IN('52998224725','11144477735','39053344705','12345678909') OR _auth IS NULL OR length(btrim(_auth)) NOT BETWEEN 10 AND 200 THEN RAISE EXCEPTION 'documento ou autorização inválida'; END IF;
 SELECT * INTO o FROM public.tv_real_pilot_orders WHERE actor_id=_actor AND attempt=_attempt;
 IF FOUND THEN
  IF o.org_id<>_org OR o.slug<>_slug OR o.document_masked<>_mask OR (o.document_canonical IS NOT NULL AND o.document_canonical<>_doc) OR o.cost_cents<>_cost OR o.authorization_ref<>_auth THEN RAISE EXCEPTION 'intenção divergente'; END IF;
  RETURN o.id;
 END IF;
 -- Quarantine an unresolved document, including overlapping products, without blocking unrelated office requests.
 IF EXISTS(SELECT 1 FROM public.tv_real_pilot_orders WHERE status='review' AND (document_canonical=_doc OR (document_canonical IS NULL AND document_masked=_mask))) THEN RAISE EXCEPTION 'Documento com consulta em revisão; não reenviar'; END IF;
 IF EXISTS(SELECT 1 FROM public.tv_real_pilot_orders WHERE slug=_slug AND document_masked=_mask AND created_at>now()-interval '5 minutes') THEN RAISE EXCEPTION 'consulta recente; verifique histórico'; END IF;
 SELECT count(*),sum(x.cost),array_agg(x.slug ORDER BY x.slug) INTO n,total,slugs FROM jsonb_to_recordset(_items) AS x(slug text,cost integer);
 IF total IS DISTINCT FROM _cost::bigint OR _cost NOT BETWEEN 1 AND 100000 OR NOT coalesce((_slug IN('rating','spc-brasil','boa-vista','quod','cenprot','cadin') AND n=1 AND slugs=ARRAY[_slug]) OR (_slug='diagnostico-seis-bases' AND n=5 AND slugs=ARRAY['boa-vista','cadin','cenprot','quod','spc-brasil']),false) THEN RAISE EXCEPTION 'composição divergente'; END IF;
 INSERT INTO public.tv_real_pilot_orders(org_id,actor_id,attempt,slug,document_canonical,document_masked,document_type,authorization_ref,cost_cents)
 VALUES(_org,_actor,_attempt,_slug,_doc,_mask,_type,_auth,_cost) RETURNING * INTO o;
 INSERT INTO public.tv_real_pilot_components(order_id,slug,cost_cents) SELECT o.id,x.slug,x.cost FROM jsonb_to_recordset(_items) AS x(slug text,cost integer);
 RETURN o.id;
END $$;
-- Retain a conservative buffer for unresolved components; never assume a refund.
CREATE FUNCTION public.tv_office_review_exposure() RETURNS bigint LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $exposure$
 SELECT coalesce(sum(c.cost_cents),0)::bigint
 FROM public.tv_real_pilot_components c JOIN public.tv_real_pilot_orders o ON o.id=c.order_id
 WHERE o.status='review' AND c.status IN('submitted','processing','failed','ambiguous')
$exposure$;
REVOKE ALL ON FUNCTION public.tv_office_review_exposure() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.tv_office_review_exposure() TO service_role;
NOTIFY pgrst,'reload schema';
COMMIT;
