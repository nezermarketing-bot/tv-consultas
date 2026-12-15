-- TV Consultas — modo live (produção) persistido em tabelas próprias, segregado do sandbox.
-- Não altera tabelas, funções, saldos ou pedidos de teste e não converte crédito fictício.
-- Vendas live nascem FECHADAS: seis gates não confirmados, kill switch ligado, canais e produtos desligados.

-- 1. Prontidão ---------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.tv_live_gates(
 org_id uuid NOT NULL REFERENCES public.orgs(id),
 gate text NOT NULL CHECK(gate IN('stripe_eligibility','partnerhub_resale','lgpd_review','credentials','controlled_homologation','live_fulfilment')),
 confirmed boolean NOT NULL DEFAULT false, evidence_ref text CHECK(evidence_ref IS NULL OR length(evidence_ref) BETWEEN 10 AND 300),
 confirmed_by uuid, confirmed_at timestamptz, updated_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(org_id,gate),
 CONSTRAINT tv_live_gate_evidence CHECK(NOT confirmed OR (evidence_ref IS NOT NULL AND confirmed_by IS NOT NULL AND confirmed_at IS NOT NULL)),
 -- A execução live do fornecedor (worker/consumo) ainda não foi implantada: este gate não pode ser confirmado nesta versão.
 CONSTRAINT tv_live_fulfilment_not_deployed CHECK(gate<>'live_fulfilment' OR NOT confirmed)
);
CREATE TABLE IF NOT EXISTS public.tv_live_controls(
 org_id uuid PRIMARY KEY REFERENCES public.orgs(id), kill_switch boolean NOT NULL DEFAULT true, kill_reason text CHECK(kill_reason IS NULL OR length(kill_reason)<=300),
 retail_enabled boolean NOT NULL DEFAULT false, partner_enabled boolean NOT NULL DEFAULT false, updated_by uuid, updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.tv_live_products(
 org_id uuid NOT NULL REFERENCES public.orgs(id), slug text NOT NULL CHECK(slug ~ '^[a-z0-9-]{1,64}$'), product_name text NOT NULL,
 homologated boolean NOT NULL DEFAULT false, homologation_ref text, blocked_reason text,
 retail_enabled boolean NOT NULL DEFAULT false, partner_enabled boolean NOT NULL DEFAULT false,
 retail_price_cents integer CHECK(retail_price_cents BETWEEN 100 AND 10000000), partner_price_cents integer CHECK(partner_price_cents BETWEEN 100 AND 10000000),
 cost_cents integer CHECK(cost_cents BETWEEN 1 AND 100000), updated_by uuid, updated_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(org_id,slug),
 CONSTRAINT tv_live_product_needs_homologation CHECK(NOT(retail_enabled OR partner_enabled) OR (homologated AND blocked_reason IS NULL AND cost_cents IS NOT NULL)),
 CONSTRAINT tv_live_product_retail_price CHECK(NOT retail_enabled OR (retail_price_cents IS NOT NULL AND retail_price_cents>=cost_cents)),
 CONSTRAINT tv_live_product_partner_price CHECK(NOT partner_enabled OR (partner_price_cents IS NOT NULL AND partner_price_cents>=cost_cents))
);

-- 2. Dinheiro live -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.tv_live_wallets(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), org_id uuid NOT NULL REFERENCES public.orgs(id), partner_account_id uuid NOT NULL REFERENCES public.partner_accounts(id),
 environment public.provider_env NOT NULL DEFAULT 'production' CHECK(environment='production'),
 balance_cents bigint NOT NULL DEFAULT 0 CHECK(balance_cents>=0), reserved_cents bigint NOT NULL DEFAULT 0, deficit_cents bigint NOT NULL DEFAULT 0 CHECK(deficit_cents>=0),
 frozen_at timestamptz, frozen_reason text, created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(org_id,partner_account_id),
 CONSTRAINT tv_live_wallet_reserved CHECK(reserved_cents>=0 AND reserved_cents<=balance_cents),
 CONSTRAINT tv_live_wallet_deficit_frozen CHECK(deficit_cents=0 OR frozen_at IS NOT NULL)
);
CREATE TABLE IF NOT EXISTS public.tv_live_payments(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), org_id uuid NOT NULL REFERENCES public.orgs(id),
 kind text NOT NULL CHECK(kind IN('partner_topup','retail_order')),
 environment public.provider_env NOT NULL DEFAULT 'production' CHECK(environment='production'),
 partner_account_id uuid REFERENCES public.partner_accounts(id), wallet_id uuid REFERENCES public.tv_live_wallets(id),
 actor_id uuid NOT NULL, attempt_key uuid NOT NULL, amount_cents bigint NOT NULL CHECK(amount_cents BETWEEN 100 AND 10000000),
 status text NOT NULL DEFAULT 'pending' CHECK(status IN('pending','paid','expired','refunded','disputed','review')),
 stripe_session text UNIQUE CHECK(stripe_session ~ '^cs_live_[A-Za-z0-9_]+$'), stripe_payment text UNIQUE CHECK(stripe_payment ~ '^pi_[A-Za-z0-9_]+$'),
 reversed_cents bigint NOT NULL DEFAULT 0, created_at timestamptz NOT NULL DEFAULT now(), paid_at timestamptz,
 UNIQUE(actor_id,kind,attempt_key),
 CONSTRAINT tv_live_payment_reversed CHECK(reversed_cents BETWEEN 0 AND amount_cents),
 CONSTRAINT tv_live_payment_scope CHECK((kind='partner_topup')=(wallet_id IS NOT NULL AND partner_account_id IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS tv_live_payments_scope_idx ON public.tv_live_payments(org_id,partner_account_id,created_at DESC);
CREATE INDEX IF NOT EXISTS tv_live_payments_wallet_idx ON public.tv_live_payments(wallet_id);
CREATE TABLE IF NOT EXISTS public.tv_live_usages(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), org_id uuid NOT NULL REFERENCES public.orgs(id), partner_account_id uuid NOT NULL REFERENCES public.partner_accounts(id),
 wallet_id uuid NOT NULL REFERENCES public.tv_live_wallets(id), actor_id uuid NOT NULL, attempt_key uuid NOT NULL, slug text NOT NULL,
 price_cents integer NOT NULL CHECK(price_cents>0), cost_cents integer NOT NULL CHECK(cost_cents>0),
 status text NOT NULL DEFAULT 'reserved' CHECK(status IN('reserved','settled','released')), created_at timestamptz NOT NULL DEFAULT now(), closed_at timestamptz,
 UNIQUE(wallet_id,attempt_key), CONSTRAINT tv_live_usage_margin CHECK(price_cents>=cost_cents)
);
CREATE TABLE IF NOT EXISTS public.tv_live_ledger(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), wallet_id uuid NOT NULL REFERENCES public.tv_live_wallets(id), org_id uuid NOT NULL REFERENCES public.orgs(id),
 entry_type text NOT NULL CHECK(entry_type IN('stripe_credit','reserve','settle','release','refund_debit','dispute_debit')),
 amount_cents bigint NOT NULL CHECK(amount_cents>0), balance_after bigint NOT NULL, reserved_after bigint NOT NULL, deficit_after bigint NOT NULL,
 payment_id uuid REFERENCES public.tv_live_payments(id), usage_id uuid REFERENCES public.tv_live_usages(id), stripe_event text, actor_id uuid,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS tv_live_ledger_credit_once ON public.tv_live_ledger(payment_id) WHERE entry_type='stripe_credit';
CREATE UNIQUE INDEX IF NOT EXISTS tv_live_ledger_event_once ON public.tv_live_ledger(stripe_event) WHERE stripe_event IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS tv_live_ledger_usage_once ON public.tv_live_ledger(usage_id,entry_type) WHERE usage_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS tv_live_ledger_wallet_idx ON public.tv_live_ledger(wallet_id,created_at DESC);
CREATE INDEX IF NOT EXISTS tv_live_ledger_payment_idx ON public.tv_live_ledger(payment_id);
-- Só eventos de pagamentos TV Consultas live chegam aqui; eventos do CRM nunca são gravados.
CREATE TABLE IF NOT EXISTS public.tv_live_stripe_events(
 event_id text PRIMARY KEY CHECK(event_id ~ '^evt_[A-Za-z0-9_]+$'), event_type text NOT NULL, payment_id uuid NOT NULL REFERENCES public.tv_live_payments(id),
 outcome text NOT NULL, received_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS tv_live_stripe_events_payment_idx ON public.tv_live_stripe_events(payment_id);
CREATE TABLE IF NOT EXISTS public.tv_live_retail_orders(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), org_id uuid NOT NULL REFERENCES public.orgs(id), payment_id uuid NOT NULL UNIQUE REFERENCES public.tv_live_payments(id),
 environment public.provider_env NOT NULL DEFAULT 'production' CHECK(environment='production'),
 user_id uuid NOT NULL, email text NOT NULL CHECK(length(email)<=254), product_slug text NOT NULL, product_name text NOT NULL,
 document_canonical text CHECK(document_canonical IS NULL OR (document_canonical ~ '^[0-9]{11}$' AND document_canonical NOT IN('52998224725','11144477735','39053344705','12345678909'))),
 document_masked text NOT NULL, price_cents integer NOT NULL, cost_cents integer NOT NULL CHECK(cost_cents>0),
 legal_basis text NOT NULL CHECK(legal_basis IN('titular','representante_autorizado')), terms_version text NOT NULL CHECK(length(terms_version) BETWEEN 3 AND 40),
 consent_at timestamptz NOT NULL DEFAULT now(), holder_verified_at timestamptz, holder_verified_by uuid, holder_verification_ref text,
 status text NOT NULL DEFAULT 'awaiting_payment' CHECK(status IN('awaiting_payment','paid','review','expired','refunded','disputed','completed')),
 result jsonb, created_at timestamptz NOT NULL DEFAULT now(), completed_at timestamptz, retention_until timestamptz,
 CONSTRAINT tv_live_retail_margin CHECK(price_cents>=cost_cents),
 -- Nenhum relatório é anexado ou concluído sem verificação do titular/representante.
 CONSTRAINT tv_live_retail_holder_first CHECK((result IS NULL AND status<>'completed') OR holder_verified_at IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS tv_live_retail_owner_idx ON public.tv_live_retail_orders(user_id,created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS tv_live_retail_open_uq ON public.tv_live_retail_orders(user_id,product_slug,document_canonical) WHERE status IN('awaiting_payment','paid','review');

-- Escopo de ambiente/dono/valor imutável e histórico não apagável.
CREATE OR REPLACE FUNCTION public.tv_live_scope_guard() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
DECLARE k text;
BEGIN
 FOREACH k IN ARRAY TG_ARGV LOOP
  IF to_jsonb(OLD)->k IS DISTINCT FROM to_jsonb(NEW)->k THEN RAISE EXCEPTION 'escopo live imutável: %',k; END IF;
 END LOOP;
 RETURN NEW;
END $$;
CREATE OR REPLACE FUNCTION public.tv_live_no_delete() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN RAISE EXCEPTION 'registro financeiro live não pode ser removido'; END $$;
CREATE OR REPLACE TRIGGER tv_live_wallets_scope BEFORE UPDATE ON public.tv_live_wallets FOR EACH ROW EXECUTE FUNCTION public.tv_live_scope_guard('id','org_id','partner_account_id','environment');
CREATE OR REPLACE TRIGGER tv_live_payments_scope BEFORE UPDATE ON public.tv_live_payments FOR EACH ROW EXECUTE FUNCTION public.tv_live_scope_guard('id','org_id','kind','environment','partner_account_id','wallet_id','actor_id','attempt_key','amount_cents');
CREATE OR REPLACE TRIGGER tv_live_usages_scope BEFORE UPDATE ON public.tv_live_usages FOR EACH ROW EXECUTE FUNCTION public.tv_live_scope_guard('id','org_id','partner_account_id','wallet_id','actor_id','attempt_key','slug','price_cents','cost_cents');
CREATE OR REPLACE TRIGGER tv_live_retail_scope BEFORE UPDATE ON public.tv_live_retail_orders FOR EACH ROW EXECUTE FUNCTION public.tv_live_scope_guard('id','org_id','payment_id','environment','user_id','email','product_slug','product_name','document_masked','price_cents','cost_cents','legal_basis','terms_version','consent_at');
CREATE OR REPLACE TRIGGER tv_live_ledger_immutable BEFORE UPDATE OR DELETE ON public.tv_live_ledger FOR EACH ROW EXECUTE FUNCTION public.tv_live_no_delete();
CREATE OR REPLACE TRIGGER tv_live_events_immutable BEFORE UPDATE OR DELETE ON public.tv_live_stripe_events FOR EACH ROW EXECUTE FUNCTION public.tv_live_no_delete();
CREATE OR REPLACE TRIGGER tv_live_wallets_keep BEFORE DELETE ON public.tv_live_wallets FOR EACH ROW EXECUTE FUNCTION public.tv_live_no_delete();
CREATE OR REPLACE TRIGGER tv_live_payments_keep BEFORE DELETE ON public.tv_live_payments FOR EACH ROW EXECUTE FUNCTION public.tv_live_no_delete();
CREATE OR REPLACE TRIGGER tv_live_usages_keep BEFORE DELETE ON public.tv_live_usages FOR EACH ROW EXECUTE FUNCTION public.tv_live_no_delete();
CREATE OR REPLACE TRIGGER tv_live_retail_keep BEFORE DELETE ON public.tv_live_retail_orders FOR EACH ROW EXECUTE FUNCTION public.tv_live_no_delete();

ALTER TABLE public.tv_live_gates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tv_live_controls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tv_live_products ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tv_live_wallets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tv_live_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tv_live_usages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tv_live_ledger ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tv_live_stripe_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tv_live_retail_orders ENABLE ROW LEVEL SECURITY;
-- Sem políticas: o navegador não lê nem escreve; todo acesso passa pelas funções de servidor após checagem de papel.
REVOKE ALL ON public.tv_live_gates,public.tv_live_controls,public.tv_live_products,public.tv_live_wallets,public.tv_live_payments,public.tv_live_usages,public.tv_live_ledger,public.tv_live_stripe_events,public.tv_live_retail_orders FROM PUBLIC,anon,authenticated;
GRANT ALL ON public.tv_live_gates,public.tv_live_controls,public.tv_live_products,public.tv_live_wallets,public.tv_live_payments,public.tv_live_usages,public.tv_live_ledger,public.tv_live_stripe_events,public.tv_live_retail_orders TO service_role;

-- Estado inicial fechado. Homologação só é herdada de piloto real concluído; piloto em aberto bloqueia o produto.
INSERT INTO public.tv_live_gates(org_id,gate) SELECT o.id,g FROM public.orgs o,unnest(ARRAY['stripe_eligibility','partnerhub_resale','lgpd_review','credentials','controlled_homologation','live_fulfilment']) g WHERE o.slug='tvbancario' ON CONFLICT DO NOTHING;
INSERT INTO public.tv_live_controls(org_id,kill_reason) SELECT id,'Estado inicial: vendas live fechadas até o go-live formal' FROM public.orgs WHERE slug='tvbancario' ON CONFLICT DO NOTHING;
INSERT INTO public.tv_live_products(org_id,slug,product_name,homologated,homologation_ref,blocked_reason)
 SELECT o.id,s.slug,coalesce((SELECT max(c.nome) FROM public.provider_catalog c WHERE c.slug=s.slug),s.slug),
  coalesce(d.done AND NOT d.open,false),CASE WHEN d.done AND NOT d.open THEN 'Piloto real concluído em '||to_char(d.last_done AT TIME ZONE 'America/Sao_Paulo','DD/MM/YYYY') END,
  CASE WHEN d.open THEN 'Piloto real em revisão — não repetir nem vender até a conciliação' END
 FROM public.orgs o CROSS JOIN (VALUES('diagnostico-seis-bases'),('rating')) s(slug)
 CROSS JOIN LATERAL (SELECT coalesce(bool_or(r.status='completed'),false) done,coalesce(bool_or(r.status IN('queued','processing','review')),false) open,max(r.completed_at) last_done FROM public.tv_real_pilot_orders r WHERE r.slug=s.slug AND r.org_id=o.id) d
 WHERE o.slug='tvbancario' ON CONFLICT DO NOTHING;

-- 3. Regras --------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.tv_live_gates_ok(_org uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT coalesce((SELECT count(*)=6 AND bool_and(confirmed) FROM public.tv_live_gates WHERE org_id=_org),false)
$$;
CREATE OR REPLACE FUNCTION public.tv_live_can_sell(_org uuid,_channel text,_slug text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT coalesce(_channel IN('retail','partner') AND public.tv_live_gates_ok(_org)
  AND EXISTS(SELECT 1 FROM public.tv_live_controls c WHERE c.org_id=_org AND NOT c.kill_switch AND CASE _channel WHEN 'retail' THEN c.retail_enabled ELSE c.partner_enabled END)
  AND (_slug IS NULL OR (EXISTS(SELECT 1 FROM public.tv_live_products p WHERE p.org_id=_org AND p.slug=_slug AND p.homologated AND p.blocked_reason IS NULL AND p.cost_cents IS NOT NULL
        AND CASE _channel WHEN 'retail' THEN p.retail_enabled AND p.retail_price_cents>=p.cost_cents ELSE p.partner_enabled AND p.partner_price_cents>=p.cost_cents END)
       AND NOT EXISTS(SELECT 1 FROM public.tv_real_pilot_orders r WHERE r.slug=_slug AND r.status IN('queued','processing','review')))),false)
$$;
CREATE OR REPLACE FUNCTION public.tv_live_readiness(_org uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT jsonb_build_object(
  'gates',(SELECT coalesce(jsonb_agg(jsonb_build_object('gate',gate,'confirmed',confirmed,'evidence',evidence_ref,'confirmed_at',confirmed_at) ORDER BY gate),'[]'::jsonb) FROM public.tv_live_gates WHERE org_id=_org),
  'controls',(SELECT jsonb_build_object('kill_switch',kill_switch,'kill_reason',kill_reason,'retail_enabled',retail_enabled,'partner_enabled',partner_enabled,'updated_at',updated_at) FROM public.tv_live_controls WHERE org_id=_org),
  'products',(SELECT coalesce(jsonb_agg(jsonb_build_object('slug',slug,'name',product_name,'homologated',homologated,'homologation_ref',homologation_ref,'blocked_reason',blocked_reason,'retail_enabled',retail_enabled,'partner_enabled',partner_enabled,'retail_price_cents',retail_price_cents,'partner_price_cents',partner_price_cents,'cost_cents',cost_cents,
    'retail_open',public.tv_live_can_sell(_org,'retail',slug),'partner_open',public.tv_live_can_sell(_org,'partner',slug)) ORDER BY slug),'[]'::jsonb) FROM public.tv_live_products WHERE org_id=_org),
  'retail_open',public.tv_live_can_sell(_org,'retail',NULL),'partner_open',public.tv_live_can_sell(_org,'partner',NULL),
  'attention',jsonb_build_object(
   'payments_review',(SELECT count(*) FROM public.tv_live_payments WHERE org_id=_org AND status IN('review','disputed')),
   'wallets_frozen',(SELECT count(*) FROM public.tv_live_wallets WHERE org_id=_org AND frozen_at IS NOT NULL),
   'deficit_cents',(SELECT coalesce(sum(deficit_cents),0) FROM public.tv_live_wallets WHERE org_id=_org),
   'holder_pending',(SELECT count(*) FROM public.tv_live_retail_orders WHERE org_id=_org AND status='paid' AND holder_verified_at IS NULL)))
$$;
CREATE OR REPLACE FUNCTION public.tv_live_gate_set(_org uuid,_actor uuid,_gate text,_confirmed boolean,_evidence text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 PERFORM public.tv_real_pilot_assert_admin(_org,_actor);
 IF _confirmed IS NULL OR NOT EXISTS(SELECT 1 FROM public.tv_live_gates WHERE org_id=_org AND gate=_gate) THEN RAISE EXCEPTION 'gate inválido'; END IF;
 IF _confirmed AND _gate='live_fulfilment' THEN RAISE EXCEPTION 'execução live do fornecedor ainda não implantada'; END IF;
 IF _confirmed AND (_evidence IS NULL OR length(btrim(_evidence)) NOT BETWEEN 10 AND 300) THEN RAISE EXCEPTION 'informe a evidência (10 a 300 caracteres)'; END IF;
 IF _confirmed THEN
  UPDATE public.tv_live_gates SET confirmed=true,evidence_ref=btrim(_evidence),confirmed_by=_actor,confirmed_at=now(),updated_at=now() WHERE org_id=_org AND gate=_gate;
 ELSE
  UPDATE public.tv_live_gates SET confirmed=false,evidence_ref=NULL,confirmed_by=NULL,confirmed_at=NULL,updated_at=now() WHERE org_id=_org AND gate=_gate;
  -- Retirar um gate fecha as vendas imediatamente.
  UPDATE public.tv_live_controls SET kill_switch=true,kill_reason='Gate retirado: '||_gate,retail_enabled=false,partner_enabled=false,updated_by=_actor,updated_at=now() WHERE org_id=_org;
 END IF;
 INSERT INTO public.audit_events(org_id,actor_id,action,entity_type,entity_id,metadata) VALUES(_org,_actor,'live.gate','tv_live_gate',_gate,jsonb_build_object('confirmado',_confirmed));
 RETURN public.tv_live_readiness(_org);
END $$;
CREATE OR REPLACE FUNCTION public.tv_live_control_set(_org uuid,_actor uuid,_kill boolean,_retail boolean,_partner boolean,_reason text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 PERFORM public.tv_real_pilot_assert_admin(_org,_actor);
 IF _kill IS NULL OR _retail IS NULL OR _partner IS NULL OR length(coalesce(_reason,''))>300 THEN RAISE EXCEPTION 'controle inválido'; END IF;
 -- Fechar é sempre permitido; abrir qualquer coisa exige todos os gates.
 IF (NOT _kill OR _retail OR _partner) AND NOT public.tv_live_gates_ok(_org) THEN RAISE EXCEPTION 'gates de go-live pendentes'; END IF;
 UPDATE public.tv_live_controls SET kill_switch=_kill,kill_reason=CASE WHEN _kill THEN nullif(btrim(coalesce(_reason,'')),'') END,retail_enabled=_retail,partner_enabled=_partner,updated_by=_actor,updated_at=now() WHERE org_id=_org;
 IF NOT FOUND THEN RAISE EXCEPTION 'controle ausente'; END IF;
 INSERT INTO public.audit_events(org_id,actor_id,action,entity_type,entity_id,metadata) VALUES(_org,_actor,'live.controle','tv_live_controls',_org::text,jsonb_build_object('kill',_kill,'varejo',_retail,'parceiro',_partner));
 RETURN public.tv_live_readiness(_org);
END $$;
CREATE OR REPLACE FUNCTION public.tv_live_product_set(_org uuid,_actor uuid,_slug text,_homologated boolean,_retail boolean,_partner boolean,_retail_price integer,_partner_price integer,_cost integer) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE done boolean;open boolean;last_done timestamptz;
BEGIN
 PERFORM public.tv_real_pilot_assert_admin(_org,_actor);
 IF _homologated IS NULL OR _retail IS NULL OR _partner IS NULL OR NOT EXISTS(SELECT 1 FROM public.tv_live_products WHERE org_id=_org AND slug=_slug) THEN RAISE EXCEPTION 'produto inválido'; END IF;
 SELECT coalesce(bool_or(status='completed'),false),coalesce(bool_or(status IN('queued','processing','review')),false),max(completed_at) INTO done,open,last_done FROM public.tv_real_pilot_orders WHERE slug=_slug AND org_id=_org;
 IF _homologated AND (NOT done OR open) THEN RAISE EXCEPTION 'homologação exige piloto real concluído e nenhum piloto em revisão'; END IF;
 IF (_retail OR _partner) AND NOT (_homologated AND public.tv_live_gates_ok(_org)) THEN RAISE EXCEPTION 'produto não homologado ou gates pendentes'; END IF;
 UPDATE public.tv_live_products SET homologated=_homologated,
  homologation_ref=CASE WHEN _homologated THEN 'Piloto real concluído em '||to_char(last_done AT TIME ZONE 'America/Sao_Paulo','DD/MM/YYYY') END,
  blocked_reason=CASE WHEN open THEN 'Piloto real em revisão — não repetir nem vender até a conciliação' END,
  retail_enabled=_retail,partner_enabled=_partner,retail_price_cents=_retail_price,partner_price_cents=_partner_price,cost_cents=_cost,updated_by=_actor,updated_at=now()
  WHERE org_id=_org AND slug=_slug;
 INSERT INTO public.audit_events(org_id,actor_id,action,entity_type,entity_id,metadata) VALUES(_org,_actor,'live.produto','tv_live_product',_slug,jsonb_build_object('homologado',_homologated,'varejo',_retail,'parceiro',_partner,'preco_varejo',_retail_price,'preco_parceiro',_partner_price,'custo',_cost));
 RETURN public.tv_live_readiness(_org);
END $$;

-- 4. Pagamentos Stripe live ----------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.tv_live_topup_begin(_actor uuid,_org uuid,_partner uuid,_attempt uuid,_amount bigint) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE w public.tv_live_wallets%ROWTYPE;p public.tv_live_payments%ROWTYPE;
BEGIN
 IF _amount IS NULL OR _amount NOT BETWEEN 1000 AND 1000000 OR _attempt IS NULL THEN RAISE EXCEPTION 'valor inválido'; END IF;
 SELECT * INTO p FROM public.tv_live_payments WHERE actor_id=_actor AND kind='partner_topup' AND attempt_key=_attempt;
 IF FOUND THEN
  IF p.amount_cents<>_amount OR p.org_id<>_org OR p.partner_account_id<>_partner THEN RAISE EXCEPTION 'solicitação divergente'; END IF;
  RETURN to_jsonb(p);
 END IF;
 IF NOT public.tv_live_can_sell(_org,'partner',NULL) THEN RAISE EXCEPTION 'vendas live fechadas'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.memberships m JOIN public.partner_accounts a ON a.id=m.partner_account_id AND a.org_id=m.org_id WHERE m.org_id=_org AND m.user_id=_actor AND m.partner_account_id=_partner AND m.role='parceiro' AND m.active AND m.revoked_at IS NULL AND a.active) THEN RAISE EXCEPTION 'acesso inválido'; END IF;
 -- Fase 1: parceiros que entram pelo CRM continuam bloqueados no modo live.
 IF EXISTS(SELECT 1 FROM public.crm_partner_links l WHERE l.partner_account_id=_partner OR l.local_user_id=_actor) THEN RAISE EXCEPTION 'acesso CRM bloqueado nesta fase'; END IF;
 INSERT INTO public.tv_live_wallets(org_id,partner_account_id) VALUES(_org,_partner) ON CONFLICT DO NOTHING;
 SELECT * INTO w FROM public.tv_live_wallets WHERE org_id=_org AND partner_account_id=_partner FOR UPDATE;
 IF w.frozen_at IS NOT NULL THEN RAISE EXCEPTION 'carteira suspensa'; END IF;
 IF (SELECT count(*) FROM public.tv_live_payments WHERE wallet_id=w.id AND status='pending' AND created_at>now()-interval '24 hours')>=5 THEN RAISE EXCEPTION 'há recargas pendentes'; END IF;
 INSERT INTO public.tv_live_payments(org_id,kind,partner_account_id,wallet_id,actor_id,attempt_key,amount_cents) VALUES(_org,'partner_topup',_partner,w.id,_actor,_attempt,_amount) RETURNING * INTO p;
 RETURN to_jsonb(p);
END $$;
CREATE OR REPLACE FUNCTION public.tv_live_retail_begin(_user uuid,_email text,_attempt uuid,_slug text,_document text,_masked text,_price integer,_legal text,_terms text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE o uuid;pr public.tv_live_products%ROWTYPE;p public.tv_live_payments%ROWTYPE;r public.tv_live_retail_orders%ROWTYPE;
BEGIN
 IF _attempt IS NULL OR _document IS NULL OR _document !~ '^[0-9]{11}$' OR _document IN('52998224725','11144477735','39053344705','12345678909') OR _email IS NULL OR length(_email)>254 OR _masked IS NULL OR _masked ~ '[0-9]{6,}' THEN RAISE EXCEPTION 'dados inválidos'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(_user::text,20261215));
 SELECT * INTO p FROM public.tv_live_payments WHERE actor_id=_user AND kind='retail_order' AND attempt_key=_attempt;
 IF FOUND THEN
  SELECT * INTO STRICT r FROM public.tv_live_retail_orders WHERE payment_id=p.id;
  IF r.product_slug<>_slug OR r.document_canonical IS DISTINCT FROM _document OR r.price_cents<>_price OR r.email<>_email THEN RAISE EXCEPTION 'intenção divergente'; END IF;
  RETURN to_jsonb(p)||jsonb_build_object('order_id',r.id,'product_name',r.product_name,'email',r.email);
 END IF;
 SELECT id INTO o FROM public.orgs WHERE slug='tvbancario';
 IF NOT public.tv_live_can_sell(o,'retail',_slug) THEN RAISE EXCEPTION 'vendas live fechadas'; END IF;
 IF (SELECT count(*) FROM public.tv_live_retail_orders WHERE user_id=_user AND status IN('awaiting_payment','paid','review'))>=3 THEN RAISE EXCEPTION 'pedidos pendentes'; END IF;
 SELECT * INTO STRICT pr FROM public.tv_live_products WHERE org_id=o AND slug=_slug;
 IF pr.retail_price_cents IS DISTINCT FROM _price THEN RAISE EXCEPTION 'preço divergente'; END IF;
 INSERT INTO public.tv_live_payments(org_id,kind,actor_id,attempt_key,amount_cents) VALUES(o,'retail_order',_user,_attempt,_price) RETURNING * INTO p;
 INSERT INTO public.tv_live_retail_orders(org_id,payment_id,user_id,email,product_slug,product_name,document_canonical,document_masked,price_cents,cost_cents,legal_basis,terms_version)
  VALUES(o,p.id,_user,_email,pr.slug,pr.product_name,_document,_masked,_price,pr.cost_cents,_legal,_terms) RETURNING * INTO r;
 RETURN to_jsonb(p)||jsonb_build_object('order_id',r.id,'product_name',r.product_name,'email',r.email);
END $$;
CREATE OR REPLACE FUNCTION public.tv_live_pay_load(_id uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT to_jsonb(p)||coalesce((SELECT jsonb_build_object('order_id',r.id,'product_name',r.product_name,'email',r.email) FROM public.tv_live_retail_orders r WHERE r.payment_id=p.id),'{}'::jsonb) FROM public.tv_live_payments p WHERE p.id=_id
$$;
CREATE OR REPLACE FUNCTION public.tv_live_pay_link(_id uuid,_session text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF _session IS NULL OR _session !~ '^cs_live_[A-Za-z0-9_]+$' THEN RAISE EXCEPTION 'sessão inválida'; END IF;
 UPDATE public.tv_live_payments SET stripe_session=_session WHERE id=_id AND (stripe_session IS NULL OR stripe_session=_session);
 IF NOT FOUND THEN RAISE EXCEPTION 'sessão divergente'; END IF;
END $$;
-- Confirma uma única vez. Evento repetido, fora de ordem ou após estorno nunca credita de novo.
CREATE OR REPLACE FUNCTION public.tv_live_pay_confirm(_id uuid,_session text,_payment text,_amount bigint,_event text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE p public.tv_live_payments%ROWTYPE;w public.tv_live_wallets%ROWTYPE;outcome text;credited boolean:=false;
BEGIN
 IF _session IS NULL OR _session !~ '^cs_live_[A-Za-z0-9_]+$' OR _payment IS NULL OR _payment !~ '^pi_[A-Za-z0-9_]+$' OR (_event IS NOT NULL AND _event !~ '^evt_[A-Za-z0-9_]+$') THEN RAISE EXCEPTION 'pagamento inválido'; END IF;
 SELECT * INTO p FROM public.tv_live_payments WHERE id=_id FOR UPDATE;
 IF NOT FOUND OR p.amount_cents IS DISTINCT FROM _amount OR (p.stripe_session IS NOT NULL AND p.stripe_session<>_session) OR (p.stripe_payment IS NOT NULL AND p.stripe_payment<>_payment) THEN RAISE EXCEPTION 'pagamento divergente'; END IF;
 IF _event IS NOT NULL AND EXISTS(SELECT 1 FROM public.tv_live_stripe_events WHERE event_id=_event) THEN RETURN jsonb_build_object('status',p.status,'credited',false,'duplicate',true); END IF;
 IF p.status='pending' THEN
  IF p.kind='partner_topup' THEN
   SELECT * INTO STRICT w FROM public.tv_live_wallets WHERE id=p.wallet_id FOR UPDATE;
   IF w.frozen_at IS NOT NULL THEN outcome:='review';
   ELSE
    UPDATE public.tv_live_wallets SET balance_cents=balance_cents+p.amount_cents WHERE id=w.id RETURNING * INTO w;
    INSERT INTO public.tv_live_ledger(wallet_id,org_id,entry_type,amount_cents,balance_after,reserved_after,deficit_after,payment_id,stripe_event,actor_id) VALUES(w.id,p.org_id,'stripe_credit',p.amount_cents,w.balance_cents,w.reserved_cents,w.deficit_cents,p.id,_event,p.actor_id);
    outcome:='paid';credited:=true;
   END IF;
  ELSE
   UPDATE public.tv_live_retail_orders SET status='paid' WHERE payment_id=p.id AND status='awaiting_payment';
   IF NOT FOUND THEN outcome:='review'; ELSE outcome:='paid'; END IF;
  END IF;
  UPDATE public.tv_live_payments SET status=outcome,stripe_session=_session,stripe_payment=_payment,paid_at=CASE WHEN outcome='paid' THEN now() END WHERE id=p.id;
  INSERT INTO public.audit_events(org_id,actor_id,action,entity_type,entity_id,metadata) VALUES(p.org_id,p.actor_id,'live.pagamento.'||outcome,'tv_live_payment',p.id::text,jsonb_build_object('tipo',p.kind,'centavos',p.amount_cents));
 ELSIF p.status='expired' THEN
  -- Pagamento confirmado depois de expirar: nunca credita sozinho.
  outcome:='review';
  UPDATE public.tv_live_payments SET status='review',stripe_payment=_payment WHERE id=p.id;
  UPDATE public.tv_live_retail_orders SET status='review' WHERE payment_id=p.id AND status='expired';
 ELSE outcome:=p.status; END IF;
 IF _event IS NOT NULL THEN INSERT INTO public.tv_live_stripe_events(event_id,event_type,payment_id,outcome) VALUES(_event,'confirm',p.id,outcome); END IF;
 RETURN jsonb_build_object('status',outcome,'credited',credited,'duplicate',false);
END $$;
CREATE OR REPLACE FUNCTION public.tv_live_pay_expire(_id uuid,_session text,_event text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE p public.tv_live_payments%ROWTYPE;outcome text;
BEGIN
 SELECT * INTO p FROM public.tv_live_payments WHERE id=_id FOR UPDATE;
 IF NOT FOUND OR _session IS NULL OR _session !~ '^cs_live_[A-Za-z0-9_]+$' OR (p.stripe_session IS NOT NULL AND p.stripe_session<>_session) OR (_event IS NOT NULL AND _event !~ '^evt_[A-Za-z0-9_]+$') THEN RAISE EXCEPTION 'sessão divergente'; END IF;
 IF _event IS NOT NULL AND EXISTS(SELECT 1 FROM public.tv_live_stripe_events WHERE event_id=_event) THEN RETURN jsonb_build_object('status',p.status,'duplicate',true); END IF;
 outcome:=p.status;
 IF p.status='pending' THEN
  outcome:='expired';
  UPDATE public.tv_live_payments SET status='expired',stripe_session=_session WHERE id=p.id;
  UPDATE public.tv_live_retail_orders SET status='expired',document_canonical=NULL WHERE payment_id=p.id AND status='awaiting_payment';
 END IF;
 IF _event IS NOT NULL THEN INSERT INTO public.tv_live_stripe_events(event_id,event_type,payment_id,outcome) VALUES(_event,'expire',p.id,outcome); END IF;
 RETURN jsonb_build_object('status',outcome,'duplicate',false);
END $$;
-- Estorno/disputa: _refunded_total é o acumulado informado pela Stripe (não o delta do evento).
-- O que o saldo disponível não cobre vira déficit e congela a carteira até revisão financeira.
CREATE OR REPLACE FUNCTION public.tv_live_pay_reverse(_id uuid,_payment text,_event text,_kind text,_refunded_total bigint,_disputed boolean) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE p public.tv_live_payments%ROWTYPE;w public.tv_live_wallets%ROWTYPE;target bigint;delta bigint;debit bigint:=0;short bigint:=0;outcome text;
BEGIN
 IF _payment IS NULL OR _payment !~ '^pi_[A-Za-z0-9_]+$' OR _event IS NULL OR _event !~ '^evt_[A-Za-z0-9_]+$' OR _kind NOT IN('refund','dispute') OR _disputed IS NULL OR _refunded_total IS NULL THEN RAISE EXCEPTION 'evento inválido'; END IF;
 SELECT * INTO p FROM public.tv_live_payments WHERE id=_id FOR UPDATE;
 IF NOT FOUND OR (p.stripe_payment IS NOT NULL AND p.stripe_payment<>_payment) OR _refunded_total NOT BETWEEN 0 AND p.amount_cents THEN RAISE EXCEPTION 'pagamento divergente'; END IF;
 IF EXISTS(SELECT 1 FROM public.tv_live_stripe_events WHERE event_id=_event) THEN RETURN jsonb_build_object('status',p.status,'debited',0,'uncovered',0,'duplicate',true); END IF;
 target:=CASE WHEN _disputed OR _kind='dispute' THEN p.amount_cents ELSE _refunded_total END;
 delta:=greatest(target-p.reversed_cents,0);
 IF p.status IN('pending','expired') THEN
  -- Reversão chegou antes da confirmação: nada foi creditado; a confirmação tardia não creditará.
  outcome:='review';
 ELSE
  outcome:=CASE WHEN _disputed OR _kind='dispute' THEN 'disputed' WHEN target>=p.amount_cents THEN 'refunded' WHEN p.status='paid' AND delta=0 THEN 'paid' ELSE 'review' END;
  IF p.kind='partner_topup' AND delta>0 AND EXISTS(SELECT 1 FROM public.tv_live_ledger WHERE payment_id=p.id AND entry_type='stripe_credit') THEN
   SELECT * INTO STRICT w FROM public.tv_live_wallets WHERE id=p.wallet_id FOR UPDATE;
   debit:=least(greatest(w.balance_cents-w.reserved_cents,0),delta);short:=delta-debit;
   UPDATE public.tv_live_wallets SET balance_cents=balance_cents-debit,deficit_cents=deficit_cents+short,
    frozen_at=CASE WHEN short>0 OR outcome='disputed' THEN coalesce(frozen_at,now()) ELSE frozen_at END,
    frozen_reason=CASE WHEN short>0 THEN 'Estorno não coberto pelo saldo — revisão financeira' WHEN outcome='disputed' THEN coalesce(frozen_reason,'Disputa Stripe — revisão financeira') ELSE frozen_reason END
    WHERE id=w.id RETURNING * INTO w;
   INSERT INTO public.tv_live_ledger(wallet_id,org_id,entry_type,amount_cents,balance_after,reserved_after,deficit_after,payment_id,stripe_event) VALUES(w.id,p.org_id,CASE WHEN outcome='disputed' THEN 'dispute_debit' ELSE 'refund_debit' END,delta,w.balance_cents,w.reserved_cents,w.deficit_cents,p.id,_event);
  ELSIF p.kind='partner_topup' AND outcome='disputed' THEN
   UPDATE public.tv_live_wallets SET frozen_at=coalesce(frozen_at,now()),frozen_reason=coalesce(frozen_reason,'Disputa Stripe — revisão financeira') WHERE id=p.wallet_id;
  END IF;
 END IF;
 UPDATE public.tv_live_payments SET status=outcome,stripe_payment=_payment,reversed_cents=greatest(reversed_cents,target) WHERE id=p.id;
 -- Varejo: qualquer reversão bloqueia o relatório e a execução.
 UPDATE public.tv_live_retail_orders SET status=CASE WHEN outcome IN('refunded','disputed') THEN outcome ELSE 'review' END WHERE payment_id=p.id AND status NOT IN('refunded','disputed') AND outcome<>'paid';
 INSERT INTO public.tv_live_stripe_events(event_id,event_type,payment_id,outcome) VALUES(_event,_kind,p.id,outcome);
 INSERT INTO public.audit_events(org_id,actor_id,action,entity_type,entity_id,metadata) VALUES(p.org_id,NULL,'live.pagamento.reversao','tv_live_payment',p.id::text,jsonb_build_object('tipo',_kind,'debitado',debit,'descoberto',short,'situacao',outcome));
 RETURN jsonb_build_object('status',outcome,'debited',debit,'uncovered',short,'duplicate',false);
END $$;

-- 5. Consumo pré-pago do parceiro (somente serviços próprios; não há função de saque ou transferência) ------------
CREATE OR REPLACE FUNCTION public.tv_live_reserve(_org uuid,_actor uuid,_partner uuid,_attempt uuid,_slug text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE w public.tv_live_wallets%ROWTYPE;u public.tv_live_usages%ROWTYPE;pr public.tv_live_products%ROWTYPE;
BEGIN
 IF _attempt IS NULL THEN RAISE EXCEPTION 'tentativa inválida'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.memberships m JOIN public.partner_accounts a ON a.id=m.partner_account_id AND a.org_id=m.org_id WHERE m.org_id=_org AND m.user_id=_actor AND m.partner_account_id=_partner AND m.role='parceiro' AND m.active AND m.revoked_at IS NULL AND a.active) THEN RAISE EXCEPTION 'acesso inválido'; END IF;
 SELECT * INTO w FROM public.tv_live_wallets WHERE org_id=_org AND partner_account_id=_partner FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'erro','sem_carteira'); END IF;
 SELECT * INTO u FROM public.tv_live_usages WHERE wallet_id=w.id AND attempt_key=_attempt;
 IF FOUND THEN
  IF u.slug<>_slug OR u.actor_id<>_actor THEN RAISE EXCEPTION 'intenção divergente'; END IF;
  RETURN jsonb_build_object('ok',true,'already',true,'id',u.id,'price_cents',u.price_cents);
 END IF;
 IF NOT public.tv_live_can_sell(_org,'partner',_slug) THEN RETURN jsonb_build_object('ok',false,'erro','vendas_fechadas'); END IF;
 IF w.frozen_at IS NOT NULL OR w.deficit_cents>0 THEN RETURN jsonb_build_object('ok',false,'erro','carteira_suspensa'); END IF;
 -- Preço e custo vêm do servidor (snapshot), nunca do cliente; sem custo ou sem saldo não há consulta.
 SELECT * INTO STRICT pr FROM public.tv_live_products WHERE org_id=_org AND slug=_slug;
 IF w.balance_cents-w.reserved_cents<pr.partner_price_cents THEN RETURN jsonb_build_object('ok',false,'erro','saldo_insuficiente'); END IF;
 UPDATE public.tv_live_wallets SET reserved_cents=reserved_cents+pr.partner_price_cents WHERE id=w.id RETURNING * INTO w;
 INSERT INTO public.tv_live_usages(org_id,partner_account_id,wallet_id,actor_id,attempt_key,slug,price_cents,cost_cents) VALUES(_org,_partner,w.id,_actor,_attempt,_slug,pr.partner_price_cents,pr.cost_cents) RETURNING * INTO u;
 INSERT INTO public.tv_live_ledger(wallet_id,org_id,entry_type,amount_cents,balance_after,reserved_after,deficit_after,usage_id,actor_id) VALUES(w.id,_org,'reserve',u.price_cents,w.balance_cents,w.reserved_cents,w.deficit_cents,u.id,_actor);
 RETURN jsonb_build_object('ok',true,'already',false,'id',u.id,'price_cents',u.price_cents);
END $$;
CREATE OR REPLACE FUNCTION public.tv_live_usage_close(_id uuid,_action text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE u public.tv_live_usages%ROWTYPE;w public.tv_live_wallets%ROWTYPE;target text;
BEGIN
 IF _action NOT IN('settle','release') THEN RAISE EXCEPTION 'ação inválida'; END IF;
 target:=CASE _action WHEN 'settle' THEN 'settled' ELSE 'released' END;
 SELECT * INTO u FROM public.tv_live_usages WHERE id=_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'reserva inexistente'; END IF;
 IF u.status<>'reserved' THEN
  IF u.status=target THEN RETURN jsonb_build_object('ok',true,'already',true); END IF;
  RAISE EXCEPTION 'reserva já encerrada de outra forma';
 END IF;
 SELECT * INTO STRICT w FROM public.tv_live_wallets WHERE id=u.wallet_id FOR UPDATE;
 UPDATE public.tv_live_wallets SET balance_cents=balance_cents-CASE _action WHEN 'settle' THEN u.price_cents ELSE 0 END,reserved_cents=reserved_cents-u.price_cents WHERE id=w.id RETURNING * INTO w;
 UPDATE public.tv_live_usages SET status=target,closed_at=now() WHERE id=u.id;
 INSERT INTO public.tv_live_ledger(wallet_id,org_id,entry_type,amount_cents,balance_after,reserved_after,deficit_after,usage_id,actor_id) VALUES(w.id,u.org_id,_action,u.price_cents,w.balance_cents,w.reserved_cents,w.deficit_cents,u.id,u.actor_id);
 RETURN jsonb_build_object('ok',true,'already',false);
END $$;
-- 6. Varejo: verificação humana do titular/representante antes de qualquer relatório ------------------------------
CREATE OR REPLACE FUNCTION public.tv_live_retail_verify_holder(_org uuid,_actor uuid,_id uuid,_ref text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 PERFORM public.tv_real_pilot_assert_admin(_org,_actor);
 IF _ref IS NULL OR length(btrim(_ref)) NOT BETWEEN 10 AND 200 OR _ref ~ '[0-9]{11}' THEN RAISE EXCEPTION 'referência de verificação inválida (não informe o CPF)'; END IF;
 UPDATE public.tv_live_retail_orders SET holder_verified_at=now(),holder_verified_by=_actor,holder_verification_ref=btrim(_ref) WHERE id=_id AND org_id=_org AND status='paid' AND holder_verified_at IS NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'pedido não está pago ou já foi verificado'; END IF;
 INSERT INTO public.audit_events(org_id,actor_id,action,entity_type,entity_id,metadata) VALUES(_org,_actor,'live.varejo.titular_verificado','tv_live_retail_order',_id::text,'{}'::jsonb);
END $$;

REVOKE ALL ON FUNCTION public.tv_live_scope_guard(),public.tv_live_no_delete(),public.tv_live_gates_ok(uuid),public.tv_live_can_sell(uuid,text,text),public.tv_live_readiness(uuid),public.tv_live_gate_set(uuid,uuid,text,boolean,text),public.tv_live_control_set(uuid,uuid,boolean,boolean,boolean,text),public.tv_live_product_set(uuid,uuid,text,boolean,boolean,boolean,integer,integer,integer),public.tv_live_topup_begin(uuid,uuid,uuid,uuid,bigint),public.tv_live_retail_begin(uuid,text,uuid,text,text,text,integer,text,text),public.tv_live_pay_load(uuid),public.tv_live_pay_link(uuid,text),public.tv_live_pay_confirm(uuid,text,text,bigint,text),public.tv_live_pay_expire(uuid,text,text),public.tv_live_pay_reverse(uuid,text,text,text,bigint,boolean),public.tv_live_reserve(uuid,uuid,uuid,uuid,text),public.tv_live_usage_close(uuid,text),public.tv_live_retail_verify_holder(uuid,uuid,uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.tv_live_gates_ok(uuid),public.tv_live_can_sell(uuid,text,text),public.tv_live_readiness(uuid),public.tv_live_gate_set(uuid,uuid,text,boolean,text),public.tv_live_control_set(uuid,uuid,boolean,boolean,boolean,text),public.tv_live_product_set(uuid,uuid,text,boolean,boolean,boolean,integer,integer,integer),public.tv_live_topup_begin(uuid,uuid,uuid,uuid,bigint),public.tv_live_retail_begin(uuid,text,uuid,text,text,text,integer,text,text),public.tv_live_pay_load(uuid),public.tv_live_pay_link(uuid,text),public.tv_live_pay_confirm(uuid,text,text,bigint,text),public.tv_live_pay_expire(uuid,text,text),public.tv_live_pay_reverse(uuid,text,text,text,bigint,boolean),public.tv_live_reserve(uuid,uuid,uuid,uuid,text),public.tv_live_usage_close(uuid,text),public.tv_live_retail_verify_holder(uuid,uuid,uuid,text) TO service_role;
NOTIFY pgrst,'reload schema';
