-- TV Consultas only. Apply before deploying the application that uses the new RPCs.
BEGIN;
-- The application uses authenticated server functions, not direct client queries.
-- RLS stays enabled; remove excessive default table AND column grants.
DO $guard$
DECLARE t text; c record;
BEGIN
 FOREACH t IN ARRAY ARRAY['orgs','profiles','partner_accounts','memberships','org_invites','customer_records','customer_authorizations','provider_catalog','product_prices','wallet_accounts','consultation_requests','consultation_results','private_reports','wallet_reservations','wallet_ledger','reconciliation_cases','audit_events','integration_settings']
 LOOP
  EXECUTE format('REVOKE ALL PRIVILEGES ON TABLE public.%I FROM PUBLIC,anon,authenticated',t);
  FOR c IN SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name=t LOOP
   EXECUTE format('REVOKE SELECT (%I), INSERT (%I), UPDATE (%I), REFERENCES (%I) ON public.%I FROM PUBLIC,anon,authenticated',c.column_name,c.column_name,c.column_name,c.column_name,t);
  END LOOP;
  EXECUTE format('GRANT ALL ON TABLE public.%I TO service_role',t);
 END LOOP;
END $guard$;
-- Fail closed on an existing duplicate; never delete financial history automatically.
CREATE UNIQUE INDEX IF NOT EXISTS tv_consult_active_uq ON public.consultation_requests(org_id,customer_id,product_slug,environment)
 WHERE status IN ('draft','reserved','submitted','processing','ambiguous','reconciliation_required');
-- No arbitrary choice among organizations. Multi-org selection can be implemented separately.
CREATE OR REPLACE FUNCTION public.user_org_roles() RETURNS TABLE(org_id uuid, role public.app_role, partner_account_id uuid)
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT m.org_id,m.role,m.partner_account_id FROM public.memberships m
 WHERE m.user_id=auth.uid() AND m.active AND m.revoked_at IS NULL
 AND (m.role<>'parceiro' OR EXISTS(SELECT 1 FROM public.partner_accounts p WHERE p.id=m.partner_account_id AND p.org_id=m.org_id AND p.active))
 AND (SELECT count(*) FROM public.memberships x WHERE x.user_id=auth.uid() AND x.active AND x.revoked_at IS NULL)=1
$$;
ALTER TABLE public.wallet_accounts ADD COLUMN IF NOT EXISTS frozen_at timestamptz;
ALTER TABLE public.wallet_accounts ADD COLUMN IF NOT EXISTS frozen_reason text;
-- Atomic reserve rechecks the full financial scope and active partner.
CREATE OR REPLACE FUNCTION public.wallet_reserve(_request_id uuid,_actor uuid) RETURNS jsonb
 LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r public.consultation_requests%ROWTYPE; w public.wallet_accounts%ROWTYPE; existing public.wallet_reservations%ROWTYPE;
BEGIN
 SELECT * INTO r FROM public.consultation_requests WHERE id=_request_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'consulta inexistente'; END IF;
 IF r.created_by<>_actor THEN RAISE EXCEPTION 'ator incompatível'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.memberships m WHERE m.user_id=_actor AND m.org_id=r.org_id AND m.active AND m.revoked_at IS NULL AND (m.role IN ('admin','operador') OR (m.role='parceiro' AND m.partner_account_id=r.partner_account_id))) THEN RAISE EXCEPTION 'vínculo inválido'; END IF;
 IF r.partner_account_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.partner_accounts p WHERE p.id=r.partner_account_id AND p.org_id=r.org_id AND p.active) THEN RAISE EXCEPTION 'parceiro inativo'; END IF;
 SELECT * INTO existing FROM public.wallet_reservations WHERE request_id=r.id;
 IF FOUND THEN
  IF existing.status='reserved' AND r.status='reserved' THEN RETURN jsonb_build_object('ok',true,'already',true); END IF;
  RAISE EXCEPTION 'reserva já processada';
 END IF;
 IF r.status<>'draft' OR r.environment<>'test' THEN RAISE EXCEPTION 'estado/ambiente inválido'; END IF;
 SELECT * INTO w FROM public.wallet_accounts WHERE id=r.wallet_id FOR UPDATE;
 IF NOT FOUND OR w.org_id<>r.org_id OR w.partner_account_id IS DISTINCT FROM r.partner_account_id OR w.environment<>r.environment OR NOT w.is_fictitious THEN RAISE EXCEPTION 'carteira incompatível'; END IF;
 IF w.frozen_at IS NOT NULL THEN RETURN jsonb_build_object('ok',false,'erro','carteira_suspensa'); END IF;
 IF w.balance_cents-w.reserved_cents<r.price_cents THEN RETURN jsonb_build_object('ok',false,'erro','saldo_insuficiente'); END IF;
 UPDATE public.wallet_accounts SET reserved_cents=reserved_cents+r.price_cents WHERE id=w.id RETURNING * INTO w;
 INSERT INTO public.wallet_reservations(wallet_id,request_id,amount_cents) VALUES(w.id,r.id,r.price_cents);
 INSERT INTO public.wallet_ledger(wallet_id,org_id,request_id,entry_type,amount_cents,balance_after,reserved_after,actor_id) VALUES(w.id,r.org_id,r.id,'reserve',r.price_cents,w.balance_cents,w.reserved_cents,_actor);
 UPDATE public.consultation_requests SET status='reserved',updated_at=now() WHERE id=r.id;
 RETURN jsonb_build_object('ok',true);
END $$;
-- Finalize status + normalized result + ledger in ONE transaction. No independent terminal write.
CREATE OR REPLACE FUNCTION public.tv_consult_finalize(_id uuid,_actor uuid,_next public.consultation_status,_patch jsonb,_result jsonb)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r public.consultation_requests%ROWTYPE; res public.wallet_reservations%ROWTYPE; w public.wallet_accounts%ROWTYPE; target text; action text; closed jsonb;
BEGIN
 SELECT * INTO r FROM public.consultation_requests WHERE id=_id FOR UPDATE;
 IF NOT FOUND OR _next NOT IN ('success','no_records','failed') THEN RAISE EXCEPTION 'finalização inválida'; END IF;
 target:=CASE WHEN _next='failed' THEN 'released' ELSE 'settled' END;
 action:=CASE WHEN _next='failed' THEN 'release' ELSE 'settle' END;
 SELECT * INTO res FROM public.wallet_reservations WHERE request_id=r.id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'reserva ausente'; END IF;
 IF r.status IN ('success','no_records','failed') THEN
  IF r.status=_next AND res.status=target AND (_next='failed' OR EXISTS(SELECT 1 FROM public.consultation_results WHERE request_id=r.id)) THEN RETURN jsonb_build_object('ok',true,'already',true); END IF;
  RAISE EXCEPTION 'resultado terminal divergente';
 END IF;
 IF r.status NOT IN ('submitted','processing','ambiguous','reconciliation_required') OR res.status<>'reserved' THEN RAISE EXCEPTION 'estado incompatível'; END IF;
 IF r.provider_protocol IS NOT NULL AND _patch->>'protocol' IS NOT NULL AND r.provider_protocol<>_patch->>'protocol' THEN RAISE EXCEPTION 'protocolo divergente'; END IF;
 SELECT * INTO w FROM public.wallet_accounts WHERE id=res.wallet_id FOR UPDATE;
 IF NOT FOUND OR w.id<>r.wallet_id OR w.org_id<>r.org_id OR w.partner_account_id IS DISTINCT FROM r.partner_account_id OR w.environment<>r.environment OR res.amount_cents<>r.price_cents THEN RAISE EXCEPTION 'reserva incompatível'; END IF;
 IF _next<>'failed' THEN
  IF jsonb_typeof(_result) IS DISTINCT FROM 'object' OR _result->>'teste' IS DISTINCT FROM 'true' OR coalesce(_patch->>'protocol',r.provider_protocol) IS NULL THEN RAISE EXCEPTION 'resultado de teste inválido'; END IF;
  INSERT INTO public.consultation_results(request_id,org_id,partner_account_id,titular,veredito,score,indicadores,tabelas,diagnostico,teste,retention_until)
   VALUES(r.id,r.org_id,r.partner_account_id,_result->>'titular',_result->'veredito',_result->'score',coalesce(_result->'indicadores','[]'::jsonb),coalesce(_result->'tabelas','[]'::jsonb),_result->'diagnostico',true,(_result->>'retention_until')::timestamptz)
   ON CONFLICT(request_id) DO NOTHING;
 END IF;
 closed:=public.wallet_close(r.id,action,_actor);
 IF closed->>'ok' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'baixa financeira não confirmada'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.wallet_reservations WHERE request_id=r.id AND status=target) THEN RAISE EXCEPTION 'reserva não finalizada'; END IF;
 UPDATE public.consultation_requests SET status=_next,provider_protocol=coalesce(_patch->>'protocol',provider_protocol),provider_situacao=coalesce(_patch->>'situacao',provider_situacao),provider_message=_patch->>'message',http_status=coalesce((_patch->>'httpStatus')::integer,http_status),completed_at=now(),updated_at=now() WHERE id=r.id;
 INSERT INTO public.audit_events(org_id,actor_id,action,entity_type,entity_id,metadata) VALUES(r.org_id,_actor,'consulta.finalizada','consultation_request',r.id::text,jsonb_build_object('status',_next));
 RETURN jsonb_build_object('ok',true);
END $$;
REVOKE ALL ON FUNCTION public.tv_consult_finalize(uuid,uuid,public.consultation_status,jsonb,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.tv_consult_finalize(uuid,uuid,public.consultation_status,jsonb,jsonb) TO service_role;
REVOKE ALL ON FUNCTION public.wallet_reserve(uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.wallet_reserve(uuid,uuid) TO service_role;
NOTIFY pgrst,'reload schema';
COMMIT;
