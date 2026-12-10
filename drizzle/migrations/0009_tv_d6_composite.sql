BEGIN;
-- D6 has its own catalog identity: historical D5 requests, costs and reports never change.
ALTER TABLE public.bundle_components DROP CONSTRAINT bundle_components_slug_check;
ALTER TABLE public.bundle_components ADD CONSTRAINT bundle_components_slug_check CHECK(slug IN ('serasa','spc-brasil','boa-vista','quod','cenprot','cadin'));
CREATE OR REPLACE FUNCTION public.tv_sync_five_bases() RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE n int;cost int;docs text[];auth_required boolean;
BEGIN
 UPDATE public.provider_catalog SET active=false WHERE provider='tv-composite' AND environment='test' AND slug='diagnostico-cinco-bases';
 SELECT count(*),coalesce(sum(cost_cents),0),coalesce(bool_or(pede_autorizacao),false) INTO n,cost,auth_required
 FROM public.provider_catalog WHERE provider='partnerhub' AND environment='test' AND active AND slug IN ('spc-brasil','boa-vista','quod','cenprot','cadin');
 SELECT ARRAY(SELECT d FROM unnest(ARRAY['cpf','cnpj']) d WHERE NOT EXISTS(SELECT 1 FROM public.provider_catalog p WHERE p.provider='partnerhub' AND p.environment='test' AND p.active AND p.slug IN ('spc-brasil','boa-vista','quod','cenprot','cadin') AND NOT d=ANY(p.documentos))) INTO docs;
 INSERT INTO public.provider_catalog(provider,environment,slug,nome,categoria,descricao,documentos,pede_autorizacao,cost_cents,active,synced_at)
 VALUES('tv-composite','test','diagnostico-seis-bases','D6 — Diagnóstico Completo de 6 Bases','Diagnóstico integrado','SPC/Serasa (retorno combinado), SCPC / Boa Vista, QUOD, CENPROT e CADIN. Seis bases em cinco consultas, sem somar registros potencialmente repetidos.',docs,auth_required,cost,n=5 AND cardinality(docs)>0,now())
 ON CONFLICT(provider,environment,slug) DO UPDATE SET documentos=excluded.documentos,pede_autorizacao=excluded.pede_autorizacao,cost_cents=excluded.cost_cents,active=excluded.active,synced_at=excluded.synced_at;
END $$;
CREATE OR REPLACE FUNCTION public.tv_bundle_claim(_id uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r public.consultation_requests%ROWTYPE;c public.bundle_components%ROWTYPE;cnt int;
BEGIN
 SELECT * INTO r FROM public.consultation_requests WHERE id=_id FOR UPDATE;
 IF NOT FOUND OR r.product_slug NOT IN ('diagnostico-cinco-bases','diagnostico-seis-bases') OR r.environment<>'test' OR r.status NOT IN ('reserved','submitted','processing','reconciliation_required') THEN RETURN NULL; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.wallet_reservations WHERE request_id=r.id AND status='reserved') THEN RAISE EXCEPTION 'reserva ausente'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.bundle_components WHERE request_id=r.id) THEN
  INSERT INTO public.bundle_components(request_id,slug,label,cost_cents)
   SELECT r.id,slug,nome,cost_cents FROM public.provider_catalog WHERE provider='partnerhub' AND environment='test' AND active AND r.document_type=ANY(documentos) AND (NOT pede_autorizacao OR r.autorizacao_enviada) AND slug IN ('spc-brasil','boa-vista','quod','cenprot',CASE WHEN r.product_slug='diagnostico-seis-bases' THEN 'cadin' ELSE 'serasa' END);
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
CREATE OR REPLACE FUNCTION public.tv_retail_begin(_user uuid,_email text,_attempt uuid,_slug text,_document text,_masked text,_price integer) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE o uuid;p public.provider_catalog%ROWTYPE;pr public.retail_product_prices%ROWTYPE;r public.retail_orders%ROWTYPE;n int;
BEGIN
 IF _document NOT IN('52998224725','11144477735','39053344705','12345678909') OR length(_email)>254 THEN RAISE EXCEPTION 'sandbox apenas'; END IF;
 -- Serializes order creation per verified account and prevents multiple open charges.
 PERFORM pg_advisory_xact_lock(hashtextextended(_user::text,20261210));
 SELECT * INTO r FROM public.retail_orders WHERE user_id=_user AND attempt=_attempt;
 IF FOUND THEN
  IF r.product_slug<>_slug OR r.document_canonical<>_document OR r.price_cents<>_price OR r.email<>_email THEN RAISE EXCEPTION 'intenção divergente'; END IF;
  RETURN to_jsonb(r);
 END IF;
 IF (SELECT count(*) FROM public.retail_orders WHERE user_id=_user AND status IN ('awaiting_payment','paid','processing','review'))>=3 THEN RAISE EXCEPTION 'pedidos pendentes'; END IF;
 SELECT id INTO o FROM public.orgs WHERE slug='tvbancario';
 SELECT * INTO p FROM public.provider_catalog WHERE provider=CASE WHEN _slug IN ('diagnostico-cinco-bases','diagnostico-seis-bases') THEN 'tv-composite' ELSE 'partnerhub' END AND environment='test' AND slug=_slug AND active AND 'cpf'=ANY(documentos) AND NOT pede_autorizacao;
 IF NOT FOUND THEN RAISE EXCEPTION 'produto indisponível'; END IF;
 SELECT * INTO pr FROM public.retail_product_prices WHERE org_id=o AND catalog_id=p.id AND enabled;
 IF NOT FOUND OR pr.price_cents<>_price OR _price<p.cost_cents THEN RAISE EXCEPTION 'preço divergente'; END IF;
 INSERT INTO public.retail_orders(org_id,user_id,email,attempt,catalog_id,product_slug,product_name,document_canonical,document_masked,price_cents,cost_cents)
 VALUES(o,_user,_email,_attempt,p.id,p.slug,p.nome,_document,_masked,_price,p.cost_cents) RETURNING * INTO r;
 IF p.provider='tv-composite' THEN
  INSERT INTO public.retail_order_components(order_id,slug,label,cost_cents) SELECT r.id,slug,nome,cost_cents FROM public.provider_catalog WHERE provider='partnerhub' AND environment='test' AND active AND 'cpf'=ANY(documentos) AND NOT pede_autorizacao AND slug IN ('spc-brasil','boa-vista','quod','cenprot',CASE WHEN p.slug='diagnostico-seis-bases' THEN 'cadin' ELSE 'serasa' END);
  GET DIAGNOSTICS n=ROW_COUNT;
  IF n<>5 OR (SELECT sum(cost_cents) FROM public.retail_order_components WHERE order_id=r.id)<>r.cost_cents THEN RAISE EXCEPTION 'composição alterada'; END IF;
 ELSE INSERT INTO public.retail_order_components(order_id,slug,label,cost_cents) VALUES(r.id,p.slug,p.nome,p.cost_cents); END IF;
 RETURN to_jsonb(r);
END $$;
CREATE OR REPLACE FUNCTION public.tv_retail_finish(_id uuid,_report jsonb) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r public.retail_orders%ROWTYPE;n int;complete int;
BEGIN
 SELECT * INTO r FROM public.retail_orders WHERE id=_id FOR UPDATE;
 IF NOT FOUND OR r.status NOT IN('paid','processing') THEN RETURN; END IF;
 SELECT count(*),count(*) FILTER(WHERE status IN('success','no_records')) INTO n,complete FROM public.retail_order_components WHERE order_id=r.id;
 IF n<>(CASE WHEN r.product_slug IN ('diagnostico-cinco-bases','diagnostico-seis-bases') THEN 5 ELSE 1 END) OR n<>complete OR _report->>'teste' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'resultado incompleto'; END IF;
 IF r.product_slug IN ('diagnostico-cinco-bases','diagnostico-seis-bases') AND EXISTS(SELECT 1 FROM public.retail_order_components WHERE order_id=r.id AND slug NOT IN ('spc-brasil','boa-vista','quod','cenprot',CASE WHEN r.product_slug='diagnostico-seis-bases' THEN 'cadin' ELSE 'serasa' END)) THEN RAISE EXCEPTION 'composição divergente'; END IF;
 UPDATE public.retail_orders SET status='completed',result=_report,completed_at=now(),retention_until=now()+interval '90 days' WHERE id=r.id;
 INSERT INTO public.retail_email_outbox(order_id) VALUES(r.id) ON CONFLICT DO NOTHING;
END $$;
CREATE OR REPLACE FUNCTION public.tv_capture_supplier_cost() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE o uuid;ch text;ref uuid;slug text;cost integer;reported integer;protocol text;env public.provider_env;typ text;
BEGIN
 IF NEW.status NOT IN ('success','no_records') OR OLD.status IN ('success','no_records') THEN RETURN NEW; END IF;
 IF TG_TABLE_NAME='consultation_requests' THEN
  IF NEW.product_slug IN ('diagnostico-cinco-bases','diagnostico-seis-bases') THEN RETURN NEW; END IF;
  o:=NEW.org_id;ch:=CASE WHEN NEW.partner_account_id IS NULL THEN 'internal' ELSE 'partner' END;ref:=NEW.id;slug:=NEW.product_slug;cost:=NEW.cost_cents;protocol:=NEW.provider_protocol;env:=NEW.environment;typ:='consultation';
 ELSIF TG_TABLE_NAME='bundle_components' THEN
  SELECT org_id,CASE WHEN partner_account_id IS NULL THEN 'internal' ELSE 'partner' END,environment INTO o,ch,env FROM public.consultation_requests WHERE id=NEW.request_id;
  ref:=NEW.request_id;slug:=NEW.slug;cost:=NEW.cost_cents;protocol:=NEW.protocol;typ:='bundle_component';
  IF jsonb_typeof(NEW.result->'precoCentavos')='number' AND NEW.result->>'precoCentavos'~'^[0-9]{1,9}$' THEN reported:=(NEW.result->>'precoCentavos')::integer; END IF;
 ELSE
  SELECT org_id INTO o FROM public.retail_orders WHERE id=NEW.order_id;
  ch:='retail';env:='test';ref:=NEW.order_id;slug:=NEW.slug;cost:=NEW.cost_cents;protocol:=NEW.protocol;typ:='retail_component';
  IF jsonb_typeof(NEW.result->'precoCentavos')='number' AND NEW.result->>'precoCentavos'~'^[0-9]{1,9}$' THEN reported:=(NEW.result->>'precoCentavos')::integer; END IF;
 END IF;
 INSERT INTO public.supplier_cost_events(org_id,channel,reference_type,reference_id,product_slug,provider_protocol,expected_cost_cents,reported_cost_cents,environment,settlement_status)
 VALUES(o,ch,typ,ref,slug,protocol,cost,reported,env,CASE WHEN reported IS NOT NULL AND reported<>cost THEN 'review' ELSE 'blocked' END) ON CONFLICT(reference_type,reference_id,product_slug) DO NOTHING;
 RETURN NEW;
END $$;
SELECT public.tv_sync_five_bases();
-- Copy existing test-channel prices only if they cover the new cost. No production approval.
INSERT INTO public.retail_product_prices(org_id,catalog_id,price_cents,enabled)
SELECT p.org_id,n.id,p.price_cents,p.enabled AND n.active FROM public.retail_product_prices p JOIN public.provider_catalog old ON old.id=p.catalog_id JOIN public.provider_catalog n ON n.provider='tv-composite' AND n.environment='test' AND n.slug='diagnostico-seis-bases'
WHERE old.provider='tv-composite' AND old.environment='test' AND old.slug='diagnostico-cinco-bases' AND p.price_cents>=n.cost_cents ON CONFLICT DO NOTHING;
INSERT INTO public.product_prices(org_id,catalog_id,partner_account_id,categoria,sale_price_cents,approved_for_production,updated_by)
SELECT p.org_id,n.id,p.partner_account_id,p.categoria,p.sale_price_cents,false,p.updated_by FROM public.product_prices p JOIN public.provider_catalog old ON old.id=p.catalog_id JOIN public.provider_catalog n ON n.provider='tv-composite' AND n.environment='test' AND n.slug='diagnostico-seis-bases'
WHERE old.provider='tv-composite' AND old.environment='test' AND old.slug='diagnostico-cinco-bases' AND p.sale_price_cents>=n.cost_cents ON CONFLICT DO NOTHING;
NOTIFY pgrst,'reload schema';
COMMIT;
