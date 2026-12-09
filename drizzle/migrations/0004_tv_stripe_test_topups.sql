-- Recargas PIX exclusivamente de TESTE. Não migra saldo do CRM, não aceita dinheiro real.
BEGIN;
CREATE TABLE public.wallet_topups(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), org_id uuid NOT NULL REFERENCES public.orgs(id),
 partner_account_id uuid NOT NULL REFERENCES public.partner_accounts(id), wallet_id uuid NOT NULL REFERENCES public.wallet_accounts(id),
 actor_id uuid NOT NULL, attempt_key uuid NOT NULL, amount_cents bigint NOT NULL CHECK(amount_cents BETWEEN 1000 AND 1000000),
 status text NOT NULL DEFAULT 'pending' CHECK(status IN('pending','paid','expired','disputed','review')),
 stripe_session text UNIQUE, stripe_payment text UNIQUE, created_at timestamptz NOT NULL DEFAULT now(), paid_at timestamptz,
 UNIQUE(org_id,partner_account_id,attempt_key)
);
CREATE TABLE public.wallet_stripe_reversals(
 event_id text PRIMARY KEY, topup_id uuid NOT NULL REFERENCES public.wallet_topups(id), payment_id text NOT NULL, kind text NOT NULL CHECK(kind IN('charge.refunded','charge.dispute.created')),created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.wallet_topups ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.wallet_stripe_reversals ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.wallet_topups,public.wallet_stripe_reversals FROM PUBLIC,anon,authenticated;
GRANT ALL ON public.wallet_topups,public.wallet_stripe_reversals TO service_role;
ALTER TABLE public.wallet_ledger ADD COLUMN topup_id uuid REFERENCES public.wallet_topups(id);
ALTER TABLE public.wallet_ledger DROP CONSTRAINT wallet_ledger_entry_type_check;
ALTER TABLE public.wallet_ledger ADD CONSTRAINT wallet_ledger_entry_type_check CHECK(entry_type IN('credit_test','reserve','settle','release','stripe_credit_test'));
CREATE UNIQUE INDEX wallet_topup_credit_once ON public.wallet_ledger(topup_id) WHERE topup_id IS NOT NULL;
CREATE INDEX wallet_topup_scope_idx ON public.wallet_topups(org_id,partner_account_id,created_at DESC);
CREATE FUNCTION public.tv_topup_begin(_actor uuid,_org uuid,_partner uuid,_attempt uuid,_amount bigint) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE w public.wallet_accounts%ROWTYPE;t public.wallet_topups%ROWTYPE;
BEGIN
 IF _amount NOT BETWEEN 1000 AND 1000000 OR _attempt IS NULL THEN RAISE EXCEPTION 'valor inválido'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.memberships m JOIN public.partner_accounts p ON p.id=m.partner_account_id AND p.org_id=m.org_id WHERE m.org_id=_org AND m.user_id=_actor AND m.partner_account_id=_partner AND m.role='parceiro' AND m.active AND m.revoked_at IS NULL AND p.active) THEN RAISE EXCEPTION 'acesso inválido'; END IF;
 SELECT * INTO w FROM public.wallet_accounts WHERE org_id=_org AND partner_account_id=_partner AND environment='test' AND is_fictitious FOR UPDATE;
 IF NOT FOUND OR w.frozen_at IS NOT NULL THEN RAISE EXCEPTION 'carteira indisponível'; END IF;
 SELECT * INTO t FROM public.wallet_topups WHERE org_id=_org AND partner_account_id=_partner AND attempt_key=_attempt;
 IF FOUND THEN
  IF t.amount_cents<>_amount OR t.actor_id<>_actor THEN RAISE EXCEPTION 'solicitação divergente'; END IF;
  RETURN to_jsonb(t);
 END IF;
 IF (SELECT count(*) FROM public.wallet_topups WHERE wallet_id=w.id AND status='pending' AND created_at>now()-interval '24 hours')>=5 THEN RAISE EXCEPTION 'há recargas pendentes'; END IF;
 INSERT INTO public.wallet_topups(org_id,partner_account_id,wallet_id,actor_id,attempt_key,amount_cents) VALUES(_org,_partner,w.id,_actor,_attempt,_amount) RETURNING * INTO t;
 RETURN to_jsonb(t);
END $$;
CREATE FUNCTION public.tv_topup_link(_id uuid,_session text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE t public.wallet_topups%ROWTYPE;
BEGIN
 IF _session !~ '^cs_test_[A-Za-z0-9_]+$' THEN RAISE EXCEPTION 'sessão inválida'; END IF;
 SELECT * INTO t FROM public.wallet_topups WHERE id=_id FOR UPDATE;
 IF NOT FOUND OR (t.stripe_session IS NOT NULL AND t.stripe_session<>_session) THEN RAISE EXCEPTION 'recarga divergente'; END IF;
 UPDATE public.wallet_topups SET stripe_session=_session WHERE id=t.id RETURNING * INTO t;
 RETURN to_jsonb(t);
END $$;
CREATE FUNCTION public.tv_topup_confirm(_id uuid,_org uuid,_partner uuid,_session text,_payment text,_amount bigint) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE t public.wallet_topups%ROWTYPE;w public.wallet_accounts%ROWTYPE;
BEGIN
 IF _session !~ '^cs_test_[A-Za-z0-9_]+$' OR _payment !~ '^pi_[A-Za-z0-9_]+$' THEN RAISE EXCEPTION 'pagamento inválido'; END IF;
 SELECT * INTO t FROM public.wallet_topups WHERE id=_id FOR UPDATE;
 IF NOT FOUND OR t.org_id<>_org OR t.partner_account_id<>_partner OR t.amount_cents<>_amount OR (t.stripe_session IS NOT NULL AND t.stripe_session<>_session) OR (t.stripe_payment IS NOT NULL AND t.stripe_payment<>_payment) THEN RAISE EXCEPTION 'recarga divergente'; END IF;
 IF t.status IN('paid','disputed','review') THEN RETURN jsonb_build_object('status',t.status,'credited',false); END IF;
 IF t.status<>'pending' THEN RAISE EXCEPTION 'pagamento em estado inesperado'; END IF;
 SELECT * INTO w FROM public.wallet_accounts WHERE id=t.wallet_id FOR UPDATE;
 IF NOT FOUND OR w.org_id<>t.org_id OR w.partner_account_id IS DISTINCT FROM t.partner_account_id OR w.environment<>'test' OR NOT w.is_fictitious THEN RAISE EXCEPTION 'carteira inválida'; END IF;
 IF EXISTS(SELECT 1 FROM public.wallet_stripe_reversals WHERE topup_id=t.id OR payment_id=_payment) OR w.frozen_at IS NOT NULL THEN
  UPDATE public.wallet_topups SET status='review',stripe_session=_session,stripe_payment=_payment WHERE id=t.id;
  RETURN jsonb_build_object('status','review','credited',false);
 END IF;
 UPDATE public.wallet_accounts SET balance_cents=balance_cents+t.amount_cents WHERE id=w.id RETURNING * INTO w;
 INSERT INTO public.wallet_ledger(wallet_id,org_id,entry_type,amount_cents,balance_after,reserved_after,actor_id,note,topup_id) VALUES(w.id,t.org_id,'stripe_credit_test',t.amount_cents,w.balance_cents,w.reserved_cents,t.actor_id,'PIX Stripe de teste',t.id);
 UPDATE public.wallet_topups SET status='paid',stripe_session=_session,stripe_payment=_payment,paid_at=now() WHERE id=t.id;
 INSERT INTO public.audit_events(org_id,actor_id,action,entity_type,entity_id,metadata) VALUES(t.org_id,t.actor_id,'recarga.teste.confirmada','wallet_topup',t.id::text,jsonb_build_object('centavos',t.amount_cents));
 RETURN jsonb_build_object('status','paid','credited',true);
END $$;
CREATE FUNCTION public.tv_topup_expire(_id uuid,_session text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE t public.wallet_topups%ROWTYPE;
BEGIN
 SELECT * INTO t FROM public.wallet_topups WHERE id=_id FOR UPDATE;
 IF NOT FOUND OR _session !~ '^cs_test_[A-Za-z0-9_]+$' OR (t.stripe_session IS NOT NULL AND t.stripe_session<>_session) THEN RAISE EXCEPTION 'sessão divergente'; END IF;
 IF t.status='pending' THEN UPDATE public.wallet_topups SET status='expired',stripe_session=_session WHERE id=t.id RETURNING * INTO t; END IF;
 RETURN jsonb_build_object('status',t.status);
END $$;
CREATE FUNCTION public.tv_topup_reverse(_id uuid,_payment text,_event text,_kind text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE t public.wallet_topups%ROWTYPE;
BEGIN
 IF _payment !~ '^pi_[A-Za-z0-9_]+$' OR _event !~ '^evt_[A-Za-z0-9_]+$' OR _kind NOT IN('charge.refunded','charge.dispute.created') THEN RAISE EXCEPTION 'evento inválido'; END IF;
 SELECT * INTO t FROM public.wallet_topups WHERE id=_id FOR UPDATE;
 IF NOT FOUND OR (t.stripe_payment IS NOT NULL AND t.stripe_payment<>_payment) THEN RAISE EXCEPTION 'recarga divergente'; END IF;
 INSERT INTO public.wallet_stripe_reversals(event_id,topup_id,payment_id,kind) VALUES(_event,t.id,_payment,_kind) ON CONFLICT(event_id) DO NOTHING;
 IF NOT EXISTS(SELECT 1 FROM public.wallet_stripe_reversals WHERE event_id=_event AND topup_id=t.id AND payment_id=_payment AND kind=_kind) THEN RAISE EXCEPTION 'evento divergente'; END IF;
 UPDATE public.wallet_topups SET status='disputed',stripe_payment=_payment WHERE id=t.id;
 UPDATE public.wallet_accounts SET frozen_at=coalesce(frozen_at,now()),frozen_reason='Reversão Stripe teste — revisão necessária' WHERE id=t.wallet_id;
 RETURN jsonb_build_object('status','disputed');
END $$;
CREATE FUNCTION public.tv_topup_load(_id uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$ SELECT to_jsonb(t) FROM public.wallet_topups t WHERE id=_id $$;
CREATE FUNCTION public.tv_topup_list(_org uuid,_partner uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) FROM (SELECT id,partner_account_id,amount_cents,status,created_at,paid_at FROM public.wallet_topups WHERE org_id=_org AND (_partner IS NULL OR partner_account_id=_partner) ORDER BY created_at DESC LIMIT 100)x
$$;
REVOKE ALL ON FUNCTION public.tv_topup_begin(uuid,uuid,uuid,uuid,bigint),public.tv_topup_link(uuid,text),public.tv_topup_confirm(uuid,uuid,uuid,text,text,bigint),public.tv_topup_expire(uuid,text),public.tv_topup_reverse(uuid,text,text,text),public.tv_topup_load(uuid),public.tv_topup_list(uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.tv_topup_begin(uuid,uuid,uuid,uuid,bigint),public.tv_topup_link(uuid,text),public.tv_topup_confirm(uuid,uuid,uuid,text,text,bigint),public.tv_topup_expire(uuid,text),public.tv_topup_reverse(uuid,text,text,text),public.tv_topup_load(uuid),public.tv_topup_list(uuid,uuid) TO service_role;
NOTIFY pgrst,'reload schema';
COMMIT;
