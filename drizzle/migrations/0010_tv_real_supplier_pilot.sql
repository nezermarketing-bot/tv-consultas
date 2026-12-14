BEGIN;
-- Real supplier homologation, explicitly office-funded, admin-only.
-- No Stripe payments, partner wallet credits or change to integration_settings.
CREATE TABLE public.tv_real_pilot_orders(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), org_id uuid NOT NULL REFERENCES public.orgs(id),
 actor_id uuid NOT NULL, attempt uuid NOT NULL, slug text NOT NULL CHECK(slug IN('diagnostico-seis-bases','rating')),
 document_canonical text, document_masked text NOT NULL, document_type text NOT NULL CHECK(document_type IN('cpf','cnpj')),
 authorization_ref text NOT NULL CHECK(length(authorization_ref) BETWEEN 10 AND 200),
 cost_cents integer NOT NULL CHECK(cost_cents BETWEEN 1 AND 100000),
 status text NOT NULL DEFAULT 'queued' CHECK(status IN('queued','processing','review','completed')),
 created_at timestamptz NOT NULL DEFAULT now(), completed_at timestamptz, retention_until timestamptz,
 UNIQUE(actor_id,attempt), CHECK(status='completed' OR document_canonical IS NOT NULL)
);
-- A single active real pilot across this supplier account; unresolved charges stop further purchases.
CREATE UNIQUE INDEX tv_real_pilot_one_active ON public.tv_real_pilot_orders((true)) WHERE status IN('queued','processing','review');
CREATE TABLE public.tv_real_pilot_components(
 order_id uuid NOT NULL REFERENCES public.tv_real_pilot_orders(id) ON DELETE CASCADE,
 slug text NOT NULL CHECK(slug IN('spc-brasil','boa-vista','quod','cenprot','cadin','rating')),
 cost_cents integer NOT NULL CHECK(cost_cents BETWEEN 1 AND 100000),
 status text NOT NULL DEFAULT 'pending' CHECK(status IN('pending','submitted','processing','success','no_records','failed','ambiguous')),
 protocol text UNIQUE, result jsonb, updated_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(order_id,slug)
);
ALTER TABLE public.tv_real_pilot_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tv_real_pilot_components ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.tv_real_pilot_orders,public.tv_real_pilot_components FROM PUBLIC,anon,authenticated;
GRANT ALL ON public.tv_real_pilot_orders,public.tv_real_pilot_components TO service_role;
CREATE FUNCTION public.tv_real_pilot_assert_admin(_org uuid,_actor uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.orgs o JOIN public.memberships m ON m.org_id=o.id WHERE o.id=_org AND o.slug='tvbancario' AND m.user_id=_actor AND m.role='admin' AND m.active AND m.revoked_at IS NULL) THEN RAISE EXCEPTION 'acesso restrito'; END IF;
END $$;
CREATE FUNCTION public.tv_real_pilot_begin(_org uuid,_actor uuid,_attempt uuid,_slug text,_doc text,_mask text,_type text,_auth text,_cost integer,_items jsonb) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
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
 IF EXISTS(SELECT 1 FROM public.tv_real_pilot_orders WHERE slug=_slug AND document_masked=_mask AND created_at>now()-interval '5 minutes') THEN RAISE EXCEPTION 'consulta recente; verifique histórico'; END IF;
 SELECT count(*),sum(x.cost),array_agg(x.slug ORDER BY x.slug) INTO n,total,slugs FROM jsonb_to_recordset(_items) AS x(slug text,cost integer);
 IF total IS DISTINCT FROM _cost::bigint OR _cost NOT BETWEEN 1 AND 100000 OR NOT coalesce((_slug='rating' AND n=1 AND slugs=ARRAY['rating']) OR (_slug='diagnostico-seis-bases' AND n=5 AND slugs=ARRAY['boa-vista','cadin','cenprot','quod','spc-brasil']),false) THEN RAISE EXCEPTION 'composição divergente'; END IF;
 INSERT INTO public.tv_real_pilot_orders(org_id,actor_id,attempt,slug,document_canonical,document_masked,document_type,authorization_ref,cost_cents)
 VALUES(_org,_actor,_attempt,_slug,_doc,_mask,_type,_auth,_cost) RETURNING * INTO o;
 INSERT INTO public.tv_real_pilot_components(order_id,slug,cost_cents) SELECT o.id,x.slug,x.cost FROM jsonb_to_recordset(_items) AS x(slug text,cost integer);
 RETURN o.id;
END $$;
CREATE FUNCTION public.tv_real_pilot_claim(_org uuid,_actor uuid,_id uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE o public.tv_real_pilot_orders%ROWTYPE;c public.tv_real_pilot_components%ROWTYPE;
BEGIN
 PERFORM public.tv_real_pilot_assert_admin(_org,_actor);
 SELECT * INTO STRICT o FROM public.tv_real_pilot_orders WHERE id=_id AND org_id=_org AND actor_id=_actor FOR UPDATE;
 IF o.status NOT IN('queued','processing') THEN RETURN NULL; END IF;
 UPDATE public.tv_real_pilot_components SET status='ambiguous',updated_at=now() WHERE order_id=_id AND status='submitted' AND updated_at<now()-interval '2 minutes';
 IF EXISTS(SELECT 1 FROM public.tv_real_pilot_components WHERE order_id=_id AND status IN('failed','ambiguous')) THEN UPDATE public.tv_real_pilot_orders SET status='review' WHERE id=_id; RETURN NULL; END IF;
 IF EXISTS(SELECT 1 FROM public.tv_real_pilot_components WHERE order_id=_id AND status IN('submitted','processing')) THEN RETURN NULL; END IF;
 SELECT * INTO c FROM public.tv_real_pilot_components WHERE order_id=_id AND status='pending' ORDER BY slug LIMIT 1 FOR UPDATE;
 IF NOT FOUND THEN RETURN NULL; END IF;
 UPDATE public.tv_real_pilot_components SET status='submitted',updated_at=now() WHERE order_id=_id AND slug=c.slug RETURNING * INTO c;
 UPDATE public.tv_real_pilot_orders SET status='processing' WHERE id=_id;
 RETURN to_jsonb(c);
END $$;
CREATE FUNCTION public.tv_real_pilot_save(_org uuid,_actor uuid,_id uuid,_slug text,_status text,_protocol text,_result jsonb) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE o public.tv_real_pilot_orders%ROWTYPE;c public.tv_real_pilot_components%ROWTYPE;
BEGIN
 PERFORM public.tv_real_pilot_assert_admin(_org,_actor);
 SELECT * INTO STRICT o FROM public.tv_real_pilot_orders WHERE id=_id AND org_id=_org AND actor_id=_actor FOR UPDATE;
 IF o.status NOT IN('queued','processing') THEN RETURN; END IF;
 SELECT * INTO STRICT c FROM public.tv_real_pilot_components WHERE order_id=_id AND slug=_slug FOR UPDATE;
 IF c.status NOT IN('submitted','processing') THEN RETURN; END IF;
 IF _status NOT IN('processing','success','no_records','failed','ambiguous') THEN RAISE EXCEPTION 'estado inválido'; END IF;
 IF _status IN('processing','success','no_records') AND (_protocol IS NULL OR _protocol !~ '^[A-Za-z0-9_-]{1,64}$' OR _result->>'teste' IS DISTINCT FROM 'false' OR _result->>'id' IS DISTINCT FROM _protocol OR (c.protocol IS NOT NULL AND c.protocol<>_protocol)) THEN RAISE EXCEPTION 'retorno divergente'; END IF;
 IF _status IN('success','no_records') AND (_result->>'precoCentavos' IS DISTINCT FROM c.cost_cents::text OR _result->'produto'->>'slug' IS DISTINCT FROM c.slug OR _result->>'situacao' IS DISTINCT FROM CASE WHEN _status='success' THEN 'concluida' ELSE 'nada_consta' END) THEN RAISE EXCEPTION 'custo ou produto divergente'; END IF;
 UPDATE public.tv_real_pilot_components SET status=_status,protocol=coalesce(_protocol,c.protocol),result=_result,updated_at=now() WHERE order_id=_id AND slug=_slug;
 IF _status IN('failed','ambiguous') THEN UPDATE public.tv_real_pilot_orders SET status='review' WHERE id=_id;
 ELSIF NOT EXISTS(SELECT 1 FROM public.tv_real_pilot_components WHERE order_id=_id AND status NOT IN('success','no_records')) THEN
  UPDATE public.tv_real_pilot_orders SET status='completed',document_canonical=NULL,completed_at=now(),retention_until=now()+interval '90 days' WHERE id=_id;
 END IF;
END $$;
REVOKE ALL ON FUNCTION public.tv_real_pilot_assert_admin(uuid,uuid),public.tv_real_pilot_begin(uuid,uuid,uuid,text,text,text,text,text,integer,jsonb),public.tv_real_pilot_claim(uuid,uuid,uuid),public.tv_real_pilot_save(uuid,uuid,uuid,text,text,text,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.tv_real_pilot_begin(uuid,uuid,uuid,text,text,text,text,text,integer,jsonb),public.tv_real_pilot_claim(uuid,uuid,uuid),public.tv_real_pilot_save(uuid,uuid,uuid,text,text,text,jsonb) TO service_role;
NOTIFY pgrst,'reload schema';
COMMIT;
