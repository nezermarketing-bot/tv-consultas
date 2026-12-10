BEGIN;
CREATE TABLE public.bundle_components(
 request_id uuid NOT NULL REFERENCES public.consultation_requests(id) ON DELETE CASCADE,
 slug text NOT NULL CHECK(slug IN ('serasa','spc-brasil','boa-vista','quod','cenprot')),
 label text NOT NULL, cost_cents integer NOT NULL CHECK(cost_cents>=0),
 status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','submitted','processing','success','no_records','failed','ambiguous')),
 protocol text UNIQUE, result jsonb, submitted_at timestamptz, updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(request_id,slug)
);
ALTER TABLE public.bundle_components ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.bundle_components FROM PUBLIC,anon,authenticated;
GRANT ALL ON public.bundle_components TO service_role;
CREATE TABLE public.retail_product_prices(
 org_id uuid NOT NULL REFERENCES public.orgs(id), catalog_id uuid NOT NULL REFERENCES public.provider_catalog(id),
 price_cents integer NOT NULL CHECK(price_cents BETWEEN 100 AND 10000000), enabled boolean NOT NULL DEFAULT false,
 updated_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(org_id,catalog_id)
);
ALTER TABLE public.retail_product_prices ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.retail_product_prices FROM PUBLIC,anon,authenticated;
GRANT ALL ON public.retail_product_prices TO service_role;
-- A derived catalog row is intentionally separate from the provider's own products.
CREATE FUNCTION public.tv_sync_five_bases() RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE n int;cost int;docs text[];auth_required boolean;
BEGIN
 SELECT count(*),coalesce(sum(cost_cents),0),coalesce(bool_or(pede_autorizacao),false) INTO n,cost,auth_required
 FROM public.provider_catalog WHERE provider='partnerhub' AND environment='test' AND active AND slug IN ('serasa','spc-brasil','boa-vista','quod','cenprot');
 SELECT ARRAY(SELECT d FROM unnest(ARRAY['cpf','cnpj']) d WHERE NOT EXISTS(SELECT 1 FROM public.provider_catalog p WHERE p.provider='partnerhub' AND p.environment='test' AND p.active AND p.slug IN ('serasa','spc-brasil','boa-vista','quod','cenprot') AND NOT d=ANY(p.documentos))) INTO docs;
 INSERT INTO public.provider_catalog(provider,environment,slug,nome,categoria,descricao,documentos,pede_autorizacao,cost_cents,active,synced_at)
 VALUES('tv-composite','test','diagnostico-cinco-bases','Diagnóstico Completo — 5 Bases','Diagnóstico integrado','Serasa, SPC/Serasa, SCPC / Boa Vista, QUOD e CENPROT em um relatório. Registros por base, sem somar ocorrências potencialmente repetidas.',docs,auth_required,cost,n=5 AND cardinality(docs)>0,now())
 ON CONFLICT(provider,environment,slug) DO UPDATE SET documentos=excluded.documentos,pede_autorizacao=excluded.pede_autorizacao,cost_cents=excluded.cost_cents,active=excluded.active,synced_at=excluded.synced_at;
END $$;
SELECT public.tv_sync_five_bases();
-- Claim is atomic and commits before the external POST. Never retry an uncertain submission.
CREATE FUNCTION public.tv_bundle_claim(_id uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r public.consultation_requests%ROWTYPE;c public.bundle_components%ROWTYPE;cnt int;
BEGIN
 SELECT * INTO r FROM public.consultation_requests WHERE id=_id FOR UPDATE;
 IF NOT FOUND OR r.product_slug<>'diagnostico-cinco-bases' OR r.environment<>'test' OR r.status NOT IN ('reserved','submitted','processing','reconciliation_required') THEN RETURN NULL; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.wallet_reservations WHERE request_id=r.id AND status='reserved') THEN RAISE EXCEPTION 'reserva ausente'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.bundle_components WHERE request_id=r.id) THEN
  INSERT INTO public.bundle_components(request_id,slug,label,cost_cents)
   SELECT r.id,slug,nome,cost_cents FROM public.provider_catalog WHERE provider='partnerhub' AND environment='test' AND active AND r.document_type=ANY(documentos) AND (NOT pede_autorizacao OR r.autorizacao_enviada) AND slug IN ('serasa','spc-brasil','boa-vista','quod','cenprot');
  GET DIAGNOSTICS cnt=ROW_COUNT;
  IF cnt<>5 OR (SELECT sum(cost_cents) FROM public.bundle_components WHERE request_id=r.id)<>r.cost_cents THEN RAISE EXCEPTION 'composição alterada; revisar pedido'; END IF;
 END IF;
 UPDATE public.bundle_components SET status='ambiguous',updated_at=now() WHERE request_id=r.id AND status='submitted' AND updated_at<now()-interval '2 minutes';
 IF EXISTS(SELECT 1 FROM public.bundle_components WHERE request_id=r.id AND status IN('failed','ambiguous','submitted')) THEN RETURN NULL; END IF;
 SELECT * INTO c FROM public.bundle_components WHERE request_id=r.id AND status='pending' ORDER BY slug LIMIT 1 FOR UPDATE;
 IF NOT FOUND THEN RETURN NULL; END IF;
 UPDATE public.bundle_components SET status='submitted',submitted_at=now(),updated_at=now() WHERE request_id=r.id AND slug=c.slug RETURNING * INTO c;
 UPDATE public.consultation_requests SET status='processing',provider_protocol='bundle-'||r.id::text,submitted_at=coalesce(submitted_at,now()),updated_at=now() WHERE id=r.id;
 RETURN to_jsonb(c);
END $$;
CREATE FUNCTION public.tv_bundle_save(_id uuid,_slug text,_status text,_protocol text,_result jsonb) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE c public.bundle_components%ROWTYPE;
BEGIN
 IF _status NOT IN ('processing','success','no_records','failed','ambiguous') THEN RAISE EXCEPTION 'status inválido'; END IF;
 SELECT * INTO c FROM public.bundle_components WHERE request_id=_id AND slug=_slug FOR UPDATE;
 IF NOT FOUND OR c.status NOT IN ('submitted','processing') THEN RETURN; END IF;
 IF c.protocol IS NOT NULL AND c.protocol IS DISTINCT FROM _protocol THEN RAISE EXCEPTION 'protocolo divergente'; END IF;
 IF _status IN ('success','no_records','processing') AND (_protocol IS NULL OR _result->>'teste' IS DISTINCT FROM 'true') THEN RAISE EXCEPTION 'retorno inválido'; END IF;
 UPDATE public.bundle_components SET status=_status,protocol=coalesce(_protocol,c.protocol),result=_result,updated_at=now() WHERE request_id=_id AND slug=_slug;
END $$;
REVOKE ALL ON FUNCTION public.tv_sync_five_bases(),public.tv_bundle_claim(uuid),public.tv_bundle_save(uuid,text,text,text,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.tv_sync_five_bases(),public.tv_bundle_claim(uuid),public.tv_bundle_save(uuid,text,text,text,jsonb) TO service_role;
NOTIFY pgrst,'reload schema';
COMMIT;
