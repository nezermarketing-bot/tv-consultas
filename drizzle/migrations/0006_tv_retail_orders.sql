BEGIN;
-- Retail purchases do not create staff/partner memberships or spend a partner wallet.
CREATE TABLE public.retail_orders(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), org_id uuid NOT NULL REFERENCES public.orgs(id),
 user_id uuid NOT NULL, email text NOT NULL, attempt uuid NOT NULL, catalog_id uuid NOT NULL REFERENCES public.provider_catalog(id),
 product_slug text NOT NULL, product_name text NOT NULL, document_canonical text NOT NULL, document_masked text NOT NULL,
 price_cents integer NOT NULL CHECK(price_cents>=100), cost_cents integer NOT NULL CHECK(cost_cents>=0),
 status text NOT NULL DEFAULT 'awaiting_payment' CHECK(status IN ('awaiting_payment','paid','processing','completed','review','expired','reversed')),
 stripe_session text UNIQUE, stripe_payment text UNIQUE, result jsonb, created_at timestamptz NOT NULL DEFAULT now(),
 paid_at timestamptz, completed_at timestamptz, retention_until timestamptz,
 UNIQUE(user_id,attempt), CHECK(price_cents>=cost_cents)
);
CREATE TABLE public.retail_order_components(
 order_id uuid NOT NULL REFERENCES public.retail_orders(id) ON DELETE CASCADE, slug text NOT NULL, label text NOT NULL,
 cost_cents integer NOT NULL CHECK(cost_cents>=0), status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','submitted','processing','success','no_records','failed','ambiguous')),
 protocol text UNIQUE, result jsonb, updated_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(order_id,slug)
);
CREATE TABLE public.retail_email_outbox(
 order_id uuid PRIMARY KEY REFERENCES public.retail_orders(id), status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','sending','sent','review')),
 attempts integer NOT NULL DEFAULT 0, updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.retail_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.retail_order_components ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.retail_email_outbox ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.retail_orders,public.retail_order_components,public.retail_email_outbox FROM PUBLIC,anon,authenticated;
GRANT ALL ON public.retail_orders,public.retail_order_components,public.retail_email_outbox TO service_role;
CREATE INDEX retail_orders_owner_idx ON public.retail_orders(user_id,created_at DESC);
CREATE UNIQUE INDEX retail_open_order_uq ON public.retail_orders(user_id,product_slug,document_canonical) WHERE status IN ('awaiting_payment','paid','processing','review');
CREATE FUNCTION public.tv_retail_begin(_user uuid,_email text,_attempt uuid,_slug text,_document text,_masked text,_price integer) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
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
 SELECT * INTO p FROM public.provider_catalog WHERE provider=CASE WHEN _slug='diagnostico-cinco-bases' THEN 'tv-composite' ELSE 'partnerhub' END AND environment='test' AND slug=_slug AND active AND 'cpf'=ANY(documentos) AND NOT pede_autorizacao;
 IF NOT FOUND THEN RAISE EXCEPTION 'produto indisponível'; END IF;
 SELECT * INTO pr FROM public.retail_product_prices WHERE org_id=o AND catalog_id=p.id AND enabled;
 IF NOT FOUND OR pr.price_cents<>_price OR _price<p.cost_cents THEN RAISE EXCEPTION 'preço divergente'; END IF;
 INSERT INTO public.retail_orders(org_id,user_id,email,attempt,catalog_id,product_slug,product_name,document_canonical,document_masked,price_cents,cost_cents)
 VALUES(o,_user,_email,_attempt,p.id,p.slug,p.nome,_document,_masked,_price,p.cost_cents) RETURNING * INTO r;
 IF p.provider='tv-composite' THEN
  INSERT INTO public.retail_order_components(order_id,slug,label,cost_cents) SELECT r.id,slug,nome,cost_cents FROM public.provider_catalog WHERE provider='partnerhub' AND environment='test' AND active AND 'cpf'=ANY(documentos) AND NOT pede_autorizacao AND slug IN ('serasa','spc-brasil','boa-vista','quod','cenprot');
  GET DIAGNOSTICS n=ROW_COUNT;
  IF n<>5 OR (SELECT sum(cost_cents) FROM public.retail_order_components WHERE order_id=r.id)<>r.cost_cents THEN RAISE EXCEPTION 'composição alterada'; END IF;
 ELSE INSERT INTO public.retail_order_components(order_id,slug,label,cost_cents) VALUES(r.id,p.slug,p.nome,p.cost_cents); END IF;
 RETURN to_jsonb(r);
END $$;
CREATE FUNCTION public.tv_retail_link(_id uuid,_session text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF _session !~ '^cs_test_[A-Za-z0-9_]+$' THEN RAISE EXCEPTION 'sessão inválida'; END IF;
 UPDATE public.retail_orders SET stripe_session=_session WHERE id=_id AND (stripe_session IS NULL OR stripe_session=_session);
 IF NOT FOUND THEN RAISE EXCEPTION 'sessão divergente'; END IF;
END $$;
CREATE FUNCTION public.tv_retail_payment(_id uuid,_session text,_payment text,_amount integer,_action text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r public.retail_orders%ROWTYPE;
BEGIN
 SELECT * INTO r FROM public.retail_orders WHERE id=_id FOR UPDATE;
 IF NOT FOUND OR r.price_cents<>_amount OR (r.stripe_session IS NOT NULL AND r.stripe_session<>_session) OR (r.stripe_payment IS NOT NULL AND r.stripe_payment IS DISTINCT FROM _payment AND _action='paid') OR _session !~ '^cs_test_[A-Za-z0-9_]+$' THEN RAISE EXCEPTION 'pagamento divergente'; END IF;
 IF _action='paid' THEN
  IF _payment IS NULL OR _payment !~ '^pi_[A-Za-z0-9_]+$' THEN RAISE EXCEPTION 'pagamento inválido'; END IF;
  IF r.status='awaiting_payment' THEN UPDATE public.retail_orders SET status='paid',stripe_session=_session,stripe_payment=_payment,paid_at=now() WHERE id=r.id; END IF;
 ELSIF _action='expired' THEN
  IF r.status='awaiting_payment' THEN UPDATE public.retail_orders SET status='expired',stripe_session=_session WHERE id=r.id; END IF;
 ELSE RAISE EXCEPTION 'ação inválida'; END IF;
END $$;
CREATE FUNCTION public.tv_retail_reverse(_id uuid,_payment text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF _payment !~ '^pi_[A-Za-z0-9_]+$' THEN RAISE EXCEPTION 'pagamento inválido'; END IF;
 UPDATE public.retail_orders SET status='reversed',stripe_payment=_payment WHERE id=_id AND (stripe_payment IS NULL OR stripe_payment=_payment);
 IF NOT FOUND THEN RAISE EXCEPTION 'pagamento divergente'; END IF;
END $$;
CREATE FUNCTION public.tv_retail_claim(_id uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r public.retail_orders%ROWTYPE;c public.retail_order_components%ROWTYPE;
BEGIN
 SELECT * INTO r FROM public.retail_orders WHERE id=_id FOR UPDATE;
 IF NOT FOUND OR r.status NOT IN('paid','processing') THEN RETURN NULL; END IF;
 UPDATE public.retail_order_components SET status='ambiguous',updated_at=now() WHERE order_id=r.id AND status='submitted' AND updated_at<now()-interval '2 minutes';
 IF EXISTS(SELECT 1 FROM public.retail_order_components WHERE order_id=r.id AND status IN('failed','ambiguous')) THEN UPDATE public.retail_orders SET status='review' WHERE id=r.id; RETURN NULL; END IF;
 IF EXISTS(SELECT 1 FROM public.retail_order_components WHERE order_id=r.id AND status='submitted') THEN RETURN NULL; END IF;
 SELECT * INTO c FROM public.retail_order_components WHERE order_id=r.id AND status='pending' ORDER BY slug LIMIT 1 FOR UPDATE;
 IF NOT FOUND THEN RETURN NULL; END IF;
 UPDATE public.retail_order_components SET status='submitted',updated_at=now() WHERE order_id=r.id AND slug=c.slug RETURNING * INTO c;
 UPDATE public.retail_orders SET status='processing' WHERE id=r.id;
 RETURN to_jsonb(c);
END $$;
CREATE FUNCTION public.tv_retail_save(_id uuid,_slug text,_status text,_protocol text,_result jsonb) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE c public.retail_order_components%ROWTYPE;
BEGIN
 IF _status NOT IN ('processing','success','no_records','failed','ambiguous') THEN RAISE EXCEPTION 'estado inválido'; END IF;
 SELECT * INTO c FROM public.retail_order_components WHERE order_id=_id AND slug=_slug FOR UPDATE;
 IF NOT FOUND OR c.status NOT IN ('submitted','processing') THEN RETURN; END IF;
 IF c.protocol IS NOT NULL AND c.protocol IS DISTINCT FROM _protocol THEN RAISE EXCEPTION 'protocolo divergente'; END IF;
 IF _status IN ('success','no_records','processing') AND (_protocol IS NULL OR _result->>'teste' IS DISTINCT FROM 'true') THEN RAISE EXCEPTION 'retorno inválido'; END IF;
 UPDATE public.retail_order_components SET status=_status,protocol=coalesce(_protocol,c.protocol),result=_result,updated_at=now() WHERE order_id=_id AND slug=_slug;
 IF _status IN('failed','ambiguous') THEN UPDATE public.retail_orders SET status='review' WHERE id=_id AND status IN('paid','processing'); END IF;
END $$;
CREATE FUNCTION public.tv_retail_finish(_id uuid,_report jsonb) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r public.retail_orders%ROWTYPE;n int;complete int;
BEGIN
 SELECT * INTO r FROM public.retail_orders WHERE id=_id FOR UPDATE;
 IF NOT FOUND OR r.status NOT IN('paid','processing') THEN RETURN; END IF;
 SELECT count(*),count(*) FILTER(WHERE status IN('success','no_records')) INTO n,complete FROM public.retail_order_components WHERE order_id=r.id;
 IF n<>(CASE WHEN r.product_slug='diagnostico-cinco-bases' THEN 5 ELSE 1 END) OR n<>complete OR _report->>'teste' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'resultado incompleto'; END IF;
 UPDATE public.retail_orders SET status='completed',result=_report,completed_at=now(),retention_until=now()+interval '90 days' WHERE id=r.id;
 INSERT INTO public.retail_email_outbox(order_id) VALUES(r.id) ON CONFLICT DO NOTHING;
END $$;
REVOKE ALL ON FUNCTION public.tv_retail_begin(uuid,text,uuid,text,text,text,integer),public.tv_retail_link(uuid,text),public.tv_retail_payment(uuid,text,text,integer,text),public.tv_retail_reverse(uuid,text),public.tv_retail_claim(uuid),public.tv_retail_save(uuid,text,text,text,jsonb),public.tv_retail_finish(uuid,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.tv_retail_begin(uuid,text,uuid,text,text,text,integer),public.tv_retail_link(uuid,text),public.tv_retail_payment(uuid,text,text,integer,text),public.tv_retail_reverse(uuid,text),public.tv_retail_claim(uuid),public.tv_retail_save(uuid,text,text,text,jsonb),public.tv_retail_finish(uuid,jsonb) TO service_role;
NOTIFY pgrst,'reload schema';
COMMIT;
