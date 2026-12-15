#!/usr/bin/env bash
# Disposable database only: commits synthetic rows. Run LAST, with psql connection flags as arguments.
# Proves that concurrent webhooks credit once and concurrent reservations never overspend.
set -euo pipefail
PSQL=(psql "$@" -X -q -t -A -v ON_ERROR_STOP=1)
"${PSQL[@]}" <<'SQL' >/dev/null
DO $$
DECLARE org uuid;adm uuid:='00000000-0000-4000-8000-0000000000a1';u uuid:='00000000-0000-4000-8000-0000000000a2';p uuid;g text;pay jsonb;
BEGIN
 SELECT id INTO org FROM public.orgs WHERE slug='tvbancario';
 INSERT INTO public.partner_accounts(org_id,name) VALUES(org,'Parceiro de corrida fictício') RETURNING id INTO p;
 INSERT INTO public.memberships(org_id,user_id,role,partner_account_id) VALUES(org,adm,'admin',NULL),(org,u,'parceiro',p);
 INSERT INTO public.tv_real_pilot_orders(org_id,actor_id,attempt,slug,document_canonical,document_masked,document_type,authorization_ref,cost_cents,status,completed_at) VALUES(org,adm,gen_random_uuid(),'diagnostico-seis-bases',NULL,'***.000.000-**','cpf','QA reference only',1643,'completed',now());
 ALTER TABLE public.tv_live_gates DROP CONSTRAINT tv_live_fulfilment_not_deployed;
 UPDATE public.tv_live_gates SET confirmed=true,evidence_ref='Simulação de QA em banco descartável',confirmed_by=adm,confirmed_at=now() WHERE org_id=org;
 PERFORM public.tv_live_control_set(org,adm,false,true,true,NULL);
 PERFORM public.tv_live_product_set(org,adm,'diagnostico-seis-bases',true,true,true,4990,3990,1643);
 pay:=public.tv_live_topup_begin(u,org,p,'00000000-0000-4000-8000-0000000000b1',10000);
 PERFORM public.tv_live_pay_link((pay->>'id')::uuid,'cs_live_race');
END $$;
SQL
PAY=$("${PSQL[@]}" -c "SELECT id FROM public.tv_live_payments WHERE stripe_session='cs_live_race'")
PARTNER=$("${PSQL[@]}" -c "SELECT partner_account_id FROM public.tv_live_payments WHERE id='$PAY'")
ORG=$("${PSQL[@]}" -c "SELECT org_id FROM public.tv_live_payments WHERE id='$PAY'")
for i in $(seq 1 8); do "${PSQL[@]}" -c "SELECT public.tv_live_pay_confirm('$PAY','cs_live_race','pi_race',10000,'evt_race_$i')" >/dev/null & done; wait
CREDITS=$("${PSQL[@]}" -c "SELECT count(*)||':'||(SELECT balance_cents FROM public.tv_live_wallets WHERE partner_account_id='$PARTNER') FROM public.tv_live_ledger WHERE payment_id='$PAY' AND entry_type='stripe_credit'")
[ "$CREDITS" = "1:10000" ] || { echo "corrida de webhooks creditou errado: $CREDITS"; exit 1; }
for i in $(seq 1 12); do "${PSQL[@]}" -c "SELECT public.tv_live_reserve('$ORG','00000000-0000-4000-8000-0000000000a2','$PARTNER',gen_random_uuid(),'diagnostico-seis-bases')" >/dev/null & done; wait
STATE=$("${PSQL[@]}" -c "SELECT (SELECT count(*) FROM public.tv_live_usages WHERE partner_account_id='$PARTNER')||':'||balance_cents||':'||reserved_cents FROM public.tv_live_wallets WHERE partner_account_id='$PARTNER'")
[ "$STATE" = "2:10000:7980" ] || { echo "corrida de saldo reservou errado: $STATE"; exit 1; }
echo "Live race guards passed: 8 concurrent webhooks -> 1 credit; 12 concurrent reservations -> 2 within balance."
