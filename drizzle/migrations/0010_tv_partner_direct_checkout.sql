BEGIN;
-- Direct partner checkout shares the existing test payment and fulfillment engine.
-- It never credits or spends a generic wallet. Real payment and supplier modes remain locked.
ALTER TABLE public.retail_orders ADD COLUMN partner_account_id uuid REFERENCES public.partner_accounts(id), ADD COLUMN partner_authorization_confirmed boolean NOT NULL DEFAULT false;
ALTER TABLE public.retail_orders ADD CONSTRAINT direct_partner_confirmation CHECK(partner_account_id IS NOT NULL OR NOT partner_authorization_confirmed);
CREATE INDEX retail_partner_history_idx ON public.retail_orders(org_id,partner_account_id,created_at DESC) WHERE partner_account_id IS NOT NULL;
CREATE UNIQUE INDEX direct_partner_open_uq ON public.retail_orders(org_id,partner_account_id,product_slug,document_canonical) WHERE partner_account_id IS NOT NULL AND status IN ('awaiting_payment','paid','processing','review');
-- Serialize both purchase entry points for a single partner/document/product.
CREATE FUNCTION public.tv_partner_purchase_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE doc text;
BEGIN
 IF NEW.partner_account_id IS NULL THEN RETURN NEW; END IF;
 IF TG_TABLE_NAME='retail_orders' THEN doc:=NEW.document_canonical;
 ELSE SELECT document_canonical INTO STRICT doc FROM public.customer_records WHERE id=NEW.customer_id AND org_id=NEW.org_id AND partner_account_id=NEW.partner_account_id; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(NEW.org_id::text||':'||NEW.partner_account_id::text||':'||NEW.product_slug||':'||doc,20261214));
 IF TG_TABLE_NAME='retail_orders' THEN
  IF EXISTS(SELECT 1 FROM public.consultation_requests r JOIN public.customer_records c ON c.id=r.customer_id WHERE r.org_id=NEW.org_id AND r.partner_account_id=NEW.partner_account_id AND r.product_slug=NEW.product_slug AND c.document_canonical=doc AND r.status IN ('draft','reserved','submitted','processing','ambiguous','reconciliation_required')) THEN RAISE EXCEPTION 'consulta em andamento na carteira'; END IF;
 ELSE
  IF EXISTS(SELECT 1 FROM public.retail_orders r WHERE r.org_id=NEW.org_id AND r.partner_account_id=NEW.partner_account_id AND r.product_slug=NEW.product_slug AND r.document_canonical=doc AND r.status IN ('awaiting_payment','paid','processing','review')) THEN RAISE EXCEPTION 'pedido PIX em andamento'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER direct_order_cross_guard BEFORE INSERT ON public.retail_orders FOR EACH ROW EXECUTE FUNCTION public.tv_partner_purchase_guard();
CREATE TRIGGER wallet_order_cross_guard BEFORE INSERT ON public.consultation_requests FOR EACH ROW EXECUTE FUNCTION public.tv_partner_purchase_guard();
-- Existing commercial catalog guard must recognize partner purchases.
CREATE OR REPLACE FUNCTION public.tv_catalog_order_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE pr public.catalog_presentations%ROWTYPE;ch text;
BEGIN
 SELECT * INTO pr FROM public.catalog_presentations WHERE org_id=NEW.org_id AND catalog_id=NEW.catalog_id FOR SHARE;
 IF NOT FOUND THEN RETURN NEW; END IF;
 IF NEW.partner_account_id IS NOT NULL THEN ch:='partner';
 ELSIF TG_TABLE_NAME='retail_orders' THEN ch:='retail'; ELSE ch:='internal'; END IF;
 IF pr.deleted_at IS NOT NULL OR pr.archived_at IS NOT NULL OR NOT pr.sales_enabled
  OR (ch='internal' AND NOT pr.visible_internal) OR (ch='partner' AND NOT pr.visible_partner) OR (ch='retail' AND NOT pr.visible_retail) THEN RAISE EXCEPTION 'produto indisponível neste canal'; END IF;
 RETURN NEW;
END $$;
CREATE FUNCTION public.tv_partner_order_begin(_user uuid,_org uuid,_partner uuid,_attempt uuid,_slug text,_document text,_masked text,_price integer,_authorization boolean) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE p public.provider_catalog%ROWTYPE;r public.retail_orders%ROWTYPE;n integer;price integer;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.memberships m JOIN public.partner_accounts a ON a.id=m.partner_account_id AND a.org_id=m.org_id WHERE m.user_id=_user AND m.org_id=_org AND m.partner_account_id=_partner AND m.role='parceiro' AND m.active AND m.revoked_at IS NULL AND a.active) THEN RAISE EXCEPTION 'parceiro inválido'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.integration_settings WHERE org_id=_org AND active_environment='test' AND NOT production_enabled) THEN RAISE EXCEPTION 'sandbox apenas'; END IF;
 IF _slug NOT IN ('diagnostico-seis-bases','rating') OR _document NOT IN('52998224725','11144477735','39053344705','12345678909') OR _masked IS DISTINCT FROM ('***.'||substring(_document,4,3)||'.'||substring(_document,7,3)||'-**') THEN RAISE EXCEPTION 'produto ou fixture inválido'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(_user::text,20261210));
 SELECT * INTO r FROM public.retail_orders WHERE user_id=_user AND attempt=_attempt;
 IF FOUND THEN
  IF r.org_id<>_org OR r.partner_account_id IS DISTINCT FROM _partner OR r.product_slug<>_slug OR r.document_canonical<>_document OR r.price_cents<>_price OR r.partner_authorization_confirmed IS DISTINCT FROM _authorization THEN RAISE EXCEPTION 'intenção divergente'; END IF;
  RETURN to_jsonb(r);
 END IF;
 IF (SELECT count(*) FROM public.retail_orders WHERE org_id=_org AND partner_account_id=_partner AND status IN ('awaiting_payment','paid','processing','review'))>=3 THEN RAISE EXCEPTION 'pedidos pendentes'; END IF;
 SELECT * INTO p FROM public.provider_catalog WHERE provider=CASE WHEN _slug='rating' THEN 'partnerhub' ELSE 'tv-composite' END AND environment='test' AND slug=_slug AND active AND 'cpf'=ANY(documentos);
 IF NOT FOUND OR (p.pede_autorizacao AND NOT coalesce(_authorization,false)) THEN RAISE EXCEPTION 'produto ou autorização indisponível'; END IF;
 SELECT sale_price_cents INTO price FROM public.product_prices WHERE org_id=_org AND catalog_id=p.id AND (partner_account_id=_partner OR partner_account_id IS NULL) ORDER BY (partner_account_id IS NOT NULL) DESC LIMIT 1;
 IF price IS NULL OR price<>_price OR price<p.cost_cents OR price<100 THEN RAISE EXCEPTION 'preço divergente'; END IF;
 -- Never use alias to send mail: partner orders have no email outbox.
 INSERT INTO public.retail_orders(org_id,user_id,email,attempt,catalog_id,product_slug,product_name,document_canonical,document_masked,price_cents,cost_cents,partner_account_id,partner_authorization_confirmed)
 VALUES(_org,_user,'partner-'||_user::text||'@example.invalid',_attempt,p.id,p.slug,p.nome,_document,_masked,price,p.cost_cents,_partner,coalesce(_authorization,false)) RETURNING * INTO r;
 IF p.provider='tv-composite' THEN
  INSERT INTO public.retail_order_components(order_id,slug,label,cost_cents) SELECT r.id,slug,nome,cost_cents FROM public.provider_catalog WHERE provider='partnerhub' AND environment='test' AND active AND 'cpf'=ANY(documentos) AND (NOT pede_autorizacao OR coalesce(_authorization,false)) AND slug IN ('spc-brasil','boa-vista','quod','cenprot','cadin');
  GET DIAGNOSTICS n=ROW_COUNT;
  IF n<>5 OR (SELECT sum(cost_cents) FROM public.retail_order_components WHERE order_id=r.id)<>r.cost_cents THEN RAISE EXCEPTION 'composição alterada'; END IF;
 ELSE INSERT INTO public.retail_order_components(order_id,slug,label,cost_cents) VALUES(r.id,p.slug,p.nome,p.cost_cents); END IF;
 RETURN to_jsonb(r);
END $$;
-- Retail idempotency must not return a partner order, even with the same user/attempt.
CREATE OR REPLACE FUNCTION public.tv_retail_begin(_user uuid,_email text,_attempt uuid,_slug text,_document text,_masked text,_price integer) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE o uuid;p public.provider_catalog%ROWTYPE;pr public.retail_product_prices%ROWTYPE;r public.retail_orders%ROWTYPE;n int;
BEGIN
 IF _document NOT IN('52998224725','11144477735','39053344705','12345678909') OR length(_email)>254 THEN RAISE EXCEPTION 'sandbox apenas'; END IF;
 -- Serializes order creation per verified account and prevents multiple open charges.
 PERFORM pg_advisory_xact_lock(hashtextextended(_user::text,20261210));
 SELECT * INTO r FROM public.retail_orders WHERE user_id=_user AND attempt=_attempt;
 IF FOUND THEN
  IF r.partner_account_id IS NOT NULL OR r.product_slug<>_slug OR r.document_canonical<>_document OR r.price_cents<>_price OR r.email<>_email THEN RAISE EXCEPTION 'intenção divergente'; END IF;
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
 IF r.partner_account_id IS NULL THEN INSERT INTO public.retail_email_outbox(order_id) VALUES(r.id) ON CONFLICT DO NOTHING; END IF;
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
  SELECT org_id,CASE WHEN partner_account_id IS NULL THEN 'retail' ELSE 'partner' END INTO o,ch FROM public.retail_orders WHERE id=NEW.order_id;
  env:='test';ref:=NEW.order_id;slug:=NEW.slug;cost:=NEW.cost_cents;protocol:=NEW.protocol;typ:='retail_component';
  IF jsonb_typeof(NEW.result->'precoCentavos')='number' AND NEW.result->>'precoCentavos'~'^[0-9]{1,9}$' THEN reported:=(NEW.result->>'precoCentavos')::integer; END IF;
 END IF;
 INSERT INTO public.supplier_cost_events(org_id,channel,reference_type,reference_id,product_slug,provider_protocol,expected_cost_cents,reported_cost_cents,environment,settlement_status)
 VALUES(o,ch,typ,ref,slug,protocol,cost,reported,env,CASE WHEN reported IS NOT NULL AND reported<>cost THEN 'review' ELSE 'blocked' END) ON CONFLICT(reference_type,reference_id,product_slug) DO NOTHING;
 RETURN NEW;
END $$;

REVOKE ALL ON FUNCTION public.tv_partner_purchase_guard(),public.tv_partner_order_begin(uuid,uuid,uuid,uuid,text,text,text,integer,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.tv_partner_order_begin(uuid,uuid,uuid,uuid,text,text,text,integer,boolean) TO service_role;
NOTIFY pgrst,'reload schema';
COMMIT;
