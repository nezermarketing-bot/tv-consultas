\set ON_ERROR_STOP on
-- Disposable database only. Synthetic ids; no Stripe, supplier or customer data.
BEGIN;
DO $test$
DECLARE org uuid;adm uuid:=gen_random_uuid();op uuid:=gen_random_uuid();u1 uuid:=gen_random_uuid();u2 uuid:=gen_random_uuid();u3 uuid:=gen_random_uuid();buyer uuid:=gen_random_uuid();
 p1 uuid;p2 uuid;p3 uuid;a1 uuid:=gen_random_uuid();pay jsonb;pay2 jsonb;r jsonb;id1 uuid;id2 uuid;id3 uuid;w1 uuid;us1 uuid;us2 uuid;ord uuid;test_wallets jsonb;g text;quote jsonb:='[{"slug":"spc-brasil","cost":443},{"slug":"boa-vista","cost":300},{"slug":"quod","cost":300},{"slug":"cenprot","cost":300},{"slug":"cadin","cost":300}]'::jsonb;claim jsonb;poll jsonb;
BEGIN
 SELECT id INTO org FROM public.orgs WHERE slug='tvbancario';
 SELECT coalesce(jsonb_agg(to_jsonb(w) ORDER BY w.id),'[]') INTO test_wallets FROM public.wallet_accounts w;
 INSERT INTO public.partner_accounts(org_id,name) VALUES(org,'Parceiro live fictício 1') RETURNING id INTO p1;
 INSERT INTO public.partner_accounts(org_id,name) VALUES(org,'Parceiro live fictício 2') RETURNING id INTO p2;
 INSERT INTO public.partner_accounts(org_id,name) VALUES(org,'Parceiro live fictício 3') RETURNING id INTO p3;
 INSERT INTO public.memberships(org_id,user_id,role,partner_account_id) VALUES(org,adm,'admin',NULL),(org,op,'operador',NULL),(org,u1,'parceiro',p1),(org,u2,'parceiro',p2),(org,u3,'parceiro',p3);
 -- Evidence used by homologation: one finished D6 pilot, one Rating pilot still under review.
 INSERT INTO public.tv_real_pilot_orders(org_id,actor_id,attempt,slug,document_canonical,document_masked,document_type,authorization_ref,cost_cents,status,completed_at) VALUES
  (org,adm,gen_random_uuid(),'diagnostico-seis-bases',NULL,'***.000.000-**','cpf','QA reference only',1643,'completed',now()),
  (org,adm,gen_random_uuid(),'rating','00000000002','***.000.000-**','cpf','QA reference only',2200,'review',NULL);

 -- 1. Initial state is closed and cannot be opened.
 IF public.tv_live_can_sell(org,'retail',NULL) OR public.tv_live_can_sell(org,'partner','diagnostico-seis-bases') OR public.tv_live_can_sell(org,'crm',NULL) OR public.tv_live_can_sell(NULL,'retail',NULL) IS NOT FALSE THEN RAISE EXCEPTION 'open by default'; END IF;
 BEGIN PERFORM public.tv_live_topup_begin(u1,org,p1,a1,10000);RAISE EXCEPTION 'topup while closed' USING ERRCODE='XX000';EXCEPTION WHEN raise_exception THEN NULL;END;
 BEGIN PERFORM public.tv_live_retail_begin(buyer,'qa@example.invalid',gen_random_uuid(),'diagnostico-seis-bases','00000000191','***.000.001-**',4990,'titular','rascunho-0');RAISE EXCEPTION 'retail while closed' USING ERRCODE='XX000';EXCEPTION WHEN raise_exception THEN NULL;END;
 BEGIN PERFORM public.tv_live_gate_set(org,op,'lgpd_review',true,'Parecer fictício de QA');RAISE EXCEPTION 'non admin gate' USING ERRCODE='XX000';EXCEPTION WHEN raise_exception THEN NULL;END;
 BEGIN PERFORM public.tv_live_gate_set(org,adm,'lgpd_review',true,'curto');RAISE EXCEPTION 'gate without evidence' USING ERRCODE='XX000';EXCEPTION WHEN raise_exception THEN NULL;END;
 BEGIN PERFORM public.tv_live_gate_set(org,adm,'live_fulfilment',true,'Tentativa indevida de QA');RAISE EXCEPTION 'fulfilment gate confirmed' USING ERRCODE='XX000';EXCEPTION WHEN raise_exception THEN NULL;END;
 BEGIN UPDATE public.tv_live_gates SET confirmed=true,evidence_ref='Tentativa direta de QA',confirmed_by=adm,confirmed_at=now() WHERE org_id=org AND gate='live_fulfilment';RAISE EXCEPTION 'fulfilment gate by direct write' USING ERRCODE='XX000';EXCEPTION WHEN check_violation THEN NULL;END;
 FOREACH g IN ARRAY ARRAY['stripe_eligibility','partnerhub_resale','lgpd_review','credentials','controlled_homologation'] LOOP PERFORM public.tv_live_gate_set(org,adm,g,true,'Evidência fictícia de QA '||g); END LOOP;
 IF public.tv_live_gates_ok(org) THEN RAISE EXCEPTION 'five gates opened six'; END IF;
 BEGIN PERFORM public.tv_live_control_set(org,adm,false,true,true,NULL);RAISE EXCEPTION 'opened with pending gate' USING ERRCODE='XX000';EXCEPTION WHEN raise_exception THEN NULL;END;
 BEGIN PERFORM public.tv_live_product_set(org,adm,'diagnostico-seis-bases',true,true,true,4990,3990,1643);RAISE EXCEPTION 'product enabled with pending gate' USING ERRCODE='XX000';EXCEPTION WHEN raise_exception THEN NULL;END;

 -- 2. Simulates the FUTURE deployment that lifts the fulfilment gate (rolled back with this test).
 ALTER TABLE public.tv_live_gates DROP CONSTRAINT tv_live_fulfilment_not_deployed;
 UPDATE public.tv_live_gates SET confirmed=true,evidence_ref='Simulação de QA em banco descartável',confirmed_by=adm,confirmed_at=now() WHERE org_id=org AND gate='live_fulfilment';
 IF public.tv_live_can_sell(org,'partner',NULL) THEN RAISE EXCEPTION 'gates alone opened sales'; END IF;
 PERFORM public.tv_live_control_set(org,adm,false,true,true,NULL);
 BEGIN PERFORM public.tv_live_product_set(org,adm,'rating',true,false,false,NULL,NULL,2200);RAISE EXCEPTION 'rating under review homologated' USING ERRCODE='XX000';EXCEPTION WHEN raise_exception THEN NULL;END;
 BEGIN PERFORM public.tv_live_product_set(org,adm,'diagnostico-seis-bases',true,true,true,1000,3990,1643);RAISE EXCEPTION 'price below cost' USING ERRCODE='XX000';EXCEPTION WHEN check_violation THEN NULL;END;
 BEGIN PERFORM public.tv_live_product_set(org,adm,'diagnostico-seis-bases',true,true,true,4990,3990,NULL);RAISE EXCEPTION 'sale without cost' USING ERRCODE='XX000';EXCEPTION WHEN check_violation THEN NULL;END;
 PERFORM public.tv_live_product_set(org,adm,'diagnostico-seis-bases',true,true,true,4990,3990,1643);
 IF NOT public.tv_live_can_sell(org,'retail','diagnostico-seis-bases') OR NOT public.tv_live_can_sell(org,'partner','diagnostico-seis-bases') OR public.tv_live_can_sell(org,'partner','rating') OR public.tv_live_can_sell(org,'retail','quod') THEN RAISE EXCEPTION 'product flags'; END IF;

 -- 3. Top-up: one credit, whatever the number or order of events.
 pay:=public.tv_live_topup_begin(u1,org,p1,a1,10000);id1:=(pay->>'id')::uuid;w1:=(pay->>'wallet_id')::uuid;
 IF (public.tv_live_topup_begin(u1,org,p1,a1,10000)->>'id')::uuid<>id1 THEN RAISE EXCEPTION 'attempt not idempotent'; END IF;
 BEGIN PERFORM public.tv_live_topup_begin(u1,org,p1,a1,20000);RAISE EXCEPTION 'divergent amount' USING ERRCODE='XX000';EXCEPTION WHEN raise_exception THEN NULL;END;
 BEGIN PERFORM public.tv_live_topup_begin(u2,org,p1,gen_random_uuid(),10000);RAISE EXCEPTION 'other partner wallet' USING ERRCODE='XX000';EXCEPTION WHEN raise_exception THEN NULL;END;
 BEGIN PERFORM public.tv_live_pay_link(id1,'cs_test_sandbox');RAISE EXCEPTION 'sandbox session linked' USING ERRCODE='XX000';EXCEPTION WHEN raise_exception THEN NULL;END;
 PERFORM public.tv_live_pay_link(id1,'cs_live_qa1');
 BEGIN PERFORM public.tv_live_pay_confirm(id1,'cs_test_qa1','pi_qa1',10000,'evt_c1');RAISE EXCEPTION 'sandbox session confirmed' USING ERRCODE='XX000';EXCEPTION WHEN raise_exception THEN NULL;END;
 BEGIN PERFORM public.tv_live_pay_confirm(id1,'cs_live_qa1','pi_qa1',9999,'evt_c1');RAISE EXCEPTION 'wrong amount confirmed' USING ERRCODE='XX000';EXCEPTION WHEN raise_exception THEN NULL;END;
 BEGIN PERFORM public.tv_live_pay_confirm(id1,'cs_live_other','pi_qa1',10000,'evt_c1');RAISE EXCEPTION 'wrong session confirmed' USING ERRCODE='XX000';EXCEPTION WHEN raise_exception THEN NULL;END;
 -- The sandbox RPC cannot see or credit a live payment, and the live row can never become test.
 BEGIN PERFORM public.tv_topup_confirm(id1,org,p1,'cs_test_qa1','pi_qa1',10000);RAISE EXCEPTION 'sandbox rpc touched live' USING ERRCODE='XX000';EXCEPTION WHEN raise_exception THEN NULL;END;
 BEGIN UPDATE public.tv_live_payments SET environment='test' WHERE id=id1;RAISE EXCEPTION 'environment changed' USING ERRCODE='XX000';EXCEPTION WHEN raise_exception OR check_violation THEN NULL;END;
 BEGIN UPDATE public.tv_live_payments SET amount_cents=1 WHERE id=id1;RAISE EXCEPTION 'amount changed' USING ERRCODE='XX000';EXCEPTION WHEN raise_exception OR check_violation THEN NULL;END;
 r:=public.tv_live_pay_confirm(id1,'cs_live_qa1','pi_qa1',10000,'evt_c1');
 IF r->>'credited'<>'true' OR r->>'status'<>'paid' THEN RAISE EXCEPTION 'first confirm %',r; END IF;
 r:=public.tv_live_pay_confirm(id1,'cs_live_qa1','pi_qa1',10000,'evt_c1');
 IF r->>'credited'<>'false' OR r->>'duplicate'<>'true' THEN RAISE EXCEPTION 'duplicate webhook %',r; END IF;
 r:=public.tv_live_pay_confirm(id1,'cs_live_qa1','pi_qa1',10000,'evt_c2');
 IF r->>'credited'<>'false' THEN RAISE EXCEPTION 'second event credited'; END IF;
 r:=public.tv_live_pay_confirm(id1,'cs_live_qa1','pi_qa1',10000,NULL);
 IF r->>'credited'<>'false' OR (SELECT balance_cents FROM public.tv_live_wallets WHERE id=w1)<>10000 OR (SELECT count(*) FROM public.tv_live_ledger WHERE payment_id=id1 AND entry_type='stripe_credit')<>1 THEN RAISE EXCEPTION 'double credit'; END IF;

 -- 4. Prepaid consumption: atomic reserve, once-only close, never below zero.
 r:=public.tv_live_reserve(org,u1,p1,a1,'diagnostico-seis-bases');us1:=(r->>'id')::uuid;
 IF r->>'ok'<>'true' OR r->>'price_cents'<>'3990' OR public.tv_live_reserve(org,u1,p1,a1,'diagnostico-seis-bases')->>'already'<>'true' THEN RAISE EXCEPTION 'reserve'; END IF;
 BEGIN PERFORM public.tv_live_reserve(org,u2,p1,gen_random_uuid(),'diagnostico-seis-bases');RAISE EXCEPTION 'other partner spent wallet' USING ERRCODE='XX000';EXCEPTION WHEN raise_exception THEN NULL;END;
 IF public.tv_live_reserve(org,u1,p1,gen_random_uuid(),'rating')->>'erro'<>'vendas_fechadas' THEN RAISE EXCEPTION 'blocked product reserved'; END IF;
 r:=public.tv_live_reserve(org,u1,p1,gen_random_uuid(),'diagnostico-seis-bases');us2:=(r->>'id')::uuid;
 IF public.tv_live_reserve(org,u1,p1,gen_random_uuid(),'diagnostico-seis-bases')->>'erro'<>'saldo_insuficiente' THEN RAISE EXCEPTION 'overspend'; END IF;
 IF public.tv_live_reserve(org,u2,p2,gen_random_uuid(),'diagnostico-seis-bases')->>'erro'<>'sem_carteira' THEN RAISE EXCEPTION 'reserve without wallet'; END IF;
 PERFORM public.tv_live_usage_close(us1,'settle');
 IF public.tv_live_usage_close(us1,'settle')->>'already'<>'true' THEN RAISE EXCEPTION 'double settle'; END IF;
 BEGIN PERFORM public.tv_live_usage_close(us1,'release');RAISE EXCEPTION 'release after settle' USING ERRCODE='XX000';EXCEPTION WHEN raise_exception THEN NULL;END;
 PERFORM public.tv_live_usage_close(us2,'release');
 IF (SELECT (balance_cents,reserved_cents) FROM public.tv_live_wallets WHERE id=w1)<>(6010::bigint,0::bigint) THEN RAISE EXCEPTION 'balance after usage'; END IF;

 -- 5. Refunds: cumulative, deduplicated, out of order; uncovered part freezes the wallet.
 r:=public.tv_live_pay_reverse(id1,'pi_qa1','evt_r1','refund',2000,false);
 IF r->>'debited'<>'2000' OR r->>'uncovered'<>'0' THEN RAISE EXCEPTION 'partial refund %',r; END IF;
 IF public.tv_live_pay_reverse(id1,'pi_qa1','evt_r1','refund',2000,false)->>'duplicate'<>'true' THEN RAISE EXCEPTION 'duplicate refund'; END IF;
 IF public.tv_live_pay_reverse(id1,'pi_qa1','evt_r0','refund',1000,false)->>'debited'<>'0' OR (SELECT balance_cents FROM public.tv_live_wallets WHERE id=w1)<>4010 THEN RAISE EXCEPTION 'stale refund debited'; END IF;
 BEGIN PERFORM public.tv_live_pay_reverse(id1,'pi_other','evt_rx','refund',2000,false);RAISE EXCEPTION 'foreign payment reversed' USING ERRCODE='XX000';EXCEPTION WHEN raise_exception THEN NULL;END;
 BEGIN PERFORM public.tv_live_pay_reverse(id1,'pi_qa1','evt_ry','refund',10001,false);RAISE EXCEPTION 'refund above amount' USING ERRCODE='XX000';EXCEPTION WHEN raise_exception THEN NULL;END;
 r:=public.tv_live_pay_reverse(id1,'pi_qa1','evt_r2','refund',10000,false);
 IF r->>'debited'<>'4010' OR r->>'uncovered'<>'3990' OR r->>'status'<>'refunded' THEN RAISE EXCEPTION 'uncovered refund %',r; END IF;
 IF (SELECT (balance_cents,deficit_cents,frozen_at IS NOT NULL) FROM public.tv_live_wallets WHERE id=w1)<>(0::bigint,3990::bigint,true) THEN RAISE EXCEPTION 'wallet not blocked'; END IF;
 IF public.tv_live_reserve(org,u1,p1,gen_random_uuid(),'diagnostico-seis-bases')->>'erro'<>'carteira_suspensa' THEN RAISE EXCEPTION 'frozen wallet spent'; END IF;
 BEGIN PERFORM public.tv_live_topup_begin(u1,org,p1,gen_random_uuid(),10000);RAISE EXCEPTION 'frozen wallet topup' USING ERRCODE='XX000';EXCEPTION WHEN raise_exception THEN NULL;END;

 -- 6. Reversal before confirmation and payment after expiry never credit.
 pay:=public.tv_live_topup_begin(u2,org,p2,gen_random_uuid(),5000);id2:=(pay->>'id')::uuid;PERFORM public.tv_live_pay_link(id2,'cs_live_qa2');
 PERFORM public.tv_live_pay_reverse(id2,'pi_qa2','evt_r3','refund',5000,false);
 r:=public.tv_live_pay_confirm(id2,'cs_live_qa2','pi_qa2',5000,'evt_c3');
 IF r->>'credited'<>'false' OR r->>'status'<>'review' OR (SELECT balance_cents FROM public.tv_live_wallets WHERE partner_account_id=p2)<>0 THEN RAISE EXCEPTION 'credited after reversal %',r; END IF;
 pay:=public.tv_live_topup_begin(u2,org,p2,gen_random_uuid(),5000);id2:=(pay->>'id')::uuid;PERFORM public.tv_live_pay_link(id2,'cs_live_qa3');
 PERFORM public.tv_live_pay_expire(id2,'cs_live_qa3','evt_e1');
 r:=public.tv_live_pay_confirm(id2,'cs_live_qa3','pi_qa3',5000,'evt_c4');
 IF r->>'credited'<>'false' OR r->>'status'<>'review' OR (SELECT balance_cents FROM public.tv_live_wallets WHERE partner_account_id=p2)<>0 THEN RAISE EXCEPTION 'credited after expiry'; END IF;
 -- Dispute takes the whole amount and freezes even when covered.
 pay:=public.tv_live_topup_begin(u3,org,p3,gen_random_uuid(),5000);id3:=(pay->>'id')::uuid;
 PERFORM public.tv_live_pay_confirm(id3,'cs_live_qa4','pi_qa4',5000,'evt_c5');
 r:=public.tv_live_pay_reverse(id3,'pi_qa4','evt_d1','dispute',0,true);
 IF r->>'debited'<>'5000' OR r->>'status'<>'disputed' OR (SELECT (balance_cents,deficit_cents,frozen_at IS NOT NULL) FROM public.tv_live_wallets WHERE partner_account_id=p3)<>(0::bigint,0::bigint,true) THEN RAISE EXCEPTION 'dispute %',r; END IF;
 IF public.tv_live_pay_reverse(id3,'pi_qa4','evt_d2','refund',5000,true)->>'debited'<>'0' THEN RAISE EXCEPTION 'dispute debited twice'; END IF;

 -- 7. Retail: fixtures refused, price from the server, no report before holder verification.
 BEGIN PERFORM public.tv_live_retail_begin(buyer,'qa@example.invalid',gen_random_uuid(),'diagnostico-seis-bases','52998224725','***.982.247-**',4990,'titular','rascunho-0');RAISE EXCEPTION 'sandbox fixture sold live' USING ERRCODE='XX000';EXCEPTION WHEN raise_exception THEN NULL;END;
 BEGIN PERFORM public.tv_live_retail_begin(buyer,'qa@example.invalid',gen_random_uuid(),'diagnostico-seis-bases','00000000191','***.000.001-**',100,'titular','rascunho-0');RAISE EXCEPTION 'client price accepted' USING ERRCODE='XX000';EXCEPTION WHEN raise_exception THEN NULL;END;
 BEGIN PERFORM public.tv_live_retail_begin(buyer,'qa@example.invalid',gen_random_uuid(),'rating','00000000191','***.000.001-**',4990,'titular','rascunho-0');RAISE EXCEPTION 'blocked product sold' USING ERRCODE='XX000';EXCEPTION WHEN raise_exception THEN NULL;END;
 pay:=public.tv_live_retail_begin(buyer,'qa@example.invalid',a1,'diagnostico-seis-bases','00000000191','***.000.001-**',4990,'titular','rascunho-0');ord:=(pay->>'order_id')::uuid;
 IF public.tv_live_retail_begin(buyer,'qa@example.invalid',a1,'diagnostico-seis-bases','00000000191','***.000.001-**',4990,'titular','rascunho-0')->>'id'<>pay->>'id' OR pay->>'wallet_id' IS NOT NULL THEN RAISE EXCEPTION 'retail idempotency'; END IF;
 pay2:=public.tv_live_retail_begin(buyer,'qa@example.invalid',gen_random_uuid(),'diagnostico-seis-bases','00000000272','***.000.002-**',4990,'representante_autorizado','rascunho-0');
 IF (SELECT cost_cents FROM public.tv_live_retail_orders WHERE id=ord)<>1643 THEN RAISE EXCEPTION 'cost snapshot'; END IF;
 BEGIN PERFORM public.tv_live_retail_verify_holder(org,adm,ord,'Verificação fictícia de QA');RAISE EXCEPTION 'verified before payment' USING ERRCODE='XX000';EXCEPTION WHEN raise_exception THEN NULL;END;
 IF public.tv_live_supplier_init(ord,quote) THEN RAISE EXCEPTION 'queue before payment'; END IF;
 PERFORM public.tv_live_pay_confirm((pay->>'id')::uuid,'cs_live_qa5','pi_qa5',4990,'evt_c6');
 IF (SELECT status FROM public.tv_live_retail_orders WHERE id=ord)<>'paid' OR EXISTS(SELECT 1 FROM public.tv_live_ledger WHERE payment_id=(pay->>'id')::uuid) THEN RAISE EXCEPTION 'retail paid state'; END IF;
 BEGIN UPDATE public.tv_live_retail_orders SET result='{"teste":false}' WHERE id=ord;RAISE EXCEPTION 'report before holder verification' USING ERRCODE='XX000';EXCEPTION WHEN check_violation THEN NULL;END;
 BEGIN PERFORM public.tv_live_retail_verify_holder(org,op,ord,'Verificação fictícia de QA');RAISE EXCEPTION 'non admin verified' USING ERRCODE='XX000';EXCEPTION WHEN raise_exception THEN NULL;END;
 BEGIN PERFORM public.tv_live_retail_verify_holder(org,adm,ord,'Documento 00000000191 conferido');RAISE EXCEPTION 'cpf in verification note' USING ERRCODE='XX000';EXCEPTION WHEN raise_exception THEN NULL;END;
 IF public.tv_live_supplier_init(ord,quote) THEN RAISE EXCEPTION 'queue before holder verification'; END IF;
 PERFORM public.tv_live_retail_verify_holder(org,adm,ord,'Verificação fictícia de QA');
 BEGIN PERFORM public.tv_live_supplier_init(ord,quote - 0); RAISE EXCEPTION 'incomplete quote accepted' USING ERRCODE='XX000'; EXCEPTION WHEN raise_exception THEN NULL; END;
 -- Execute the volatile RPC in a separate statement before reading its writes.
 IF public.tv_live_supplier_init(ord,quote) IS DISTINCT FROM true THEN RAISE EXCEPTION 'supplier queue init returned false'; END IF;
 IF (SELECT count(*) FROM public.tv_live_supplier_components WHERE order_id=ord)<>5 THEN RAISE EXCEPTION 'supplier queue component count'; END IF;
 IF public.tv_live_supplier_init(ord,quote) THEN RAISE EXCEPTION 'duplicate quote'; END IF;
 claim:=public.tv_live_supplier_claim();
 IF claim IS NULL OR claim->>'action'<>'submit' OR claim->>'orderId'<>ord::text THEN RAISE EXCEPTION 'supplier claim'; END IF;
 IF public.tv_live_supplier_claim() IS NOT NULL THEN RAISE EXCEPTION 'duplicate active supplier claim'; END IF;
 -- A new pilot cannot begin while a live submission is unresolved, regardless of the pilot unique index.
 BEGIN
  INSERT INTO public.tv_real_pilot_orders(org_id,actor_id,attempt,slug,document_canonical,document_masked,document_type,authorization_ref,cost_cents,status)
  VALUES(org,adm,gen_random_uuid(),'diagnostico-seis-bases','00000000001','***.000.000-**','cpf','Referência sintética QA',1643,'queued');
  RAISE EXCEPTION 'pilot raced live claim' USING ERRCODE='XX000';
 EXCEPTION WHEN raise_exception THEN
  IF SQLERRM NOT LIKE 'fila comercial exige conciliação%' THEN RAISE; END IF;
 END;
 IF public.tv_live_supplier_finish(ord,claim->>'slug',gen_random_uuid(),'review',NULL,NULL,'stale') THEN RAISE EXCEPTION 'stale token accepted'; END IF;
 IF NOT public.tv_live_supplier_finish(ord,claim->>'slug',(claim->>'token')::uuid,'processing','qa-supplier-protocol',NULL,NULL) THEN RAISE EXCEPTION 'supplier processing'; END IF;
 UPDATE public.tv_live_supplier_components SET updated_at=now()-interval '10 seconds' WHERE order_id=ord AND slug=claim->>'slug';
 poll:=public.tv_live_supplier_claim();
 IF poll IS NULL OR poll->>'action'<>'poll' OR poll->>'protocol'<>'qa-supplier-protocol' OR poll->>'token'=claim->>'token' THEN RAISE EXCEPTION 'poll not durable'; END IF;
 IF public.tv_live_supplier_finish(ord,claim->>'slug',(claim->>'token')::uuid,'review','qa-supplier-protocol',NULL,'stale') THEN RAISE EXCEPTION 'old claim finished'; END IF;
 IF NOT public.tv_live_supplier_finish(ord,poll->>'slug',(poll->>'token')::uuid,'review','qa-supplier-protocol',NULL,'synthetic_ambiguity') THEN RAISE EXCEPTION 'review not saved'; END IF;
 IF public.tv_live_supplier_claim() IS NOT NULL OR (SELECT status FROM public.tv_live_retail_orders WHERE id=ord)<>'review' THEN RAISE EXCEPTION 'ambiguous submission not blocked'; END IF;
 -- Simulate an interrupted worker only in this rolled-back fixture. It must not be reclaimed.
 UPDATE public.tv_live_retail_orders SET status='paid' WHERE id=ord;
 UPDATE public.tv_live_supplier_components SET status='submitted',claim_token=gen_random_uuid(),claimed_at=now()-interval '4 minutes',submitted_at=now()-interval '4 minutes',review_reason=NULL WHERE order_id=ord AND slug=poll->>'slug';
 IF public.tv_live_supplier_claim() IS NOT NULL THEN RAISE EXCEPTION 'expired submission reclaimed'; END IF;
 IF (SELECT status FROM public.tv_live_retail_orders WHERE id=ord)<>'review' OR
    (SELECT review_reason FROM public.tv_live_supplier_components WHERE order_id=ord AND slug=poll->>'slug')<>'submission_timeout'
 THEN RAISE EXCEPTION 'expired submission did not mark parent review'; END IF;
 UPDATE public.tv_live_retail_orders SET result='{"teste":false}' WHERE id=ord;
 PERFORM public.tv_live_pay_reverse((pay->>'id')::uuid,'pi_qa5','evt_r4','refund',4990,false);
 IF (SELECT status FROM public.tv_live_retail_orders WHERE id=ord)<>'refunded' THEN RAISE EXCEPTION 'retail refund'; END IF;
 IF EXISTS(SELECT 1 FROM public.audit_events WHERE action LIKE 'live.%' AND metadata::text ~ '[0-9]{11}') OR EXISTS(SELECT 1 FROM public.tv_live_stripe_events WHERE outcome ~ '[0-9]{11}') THEN RAISE EXCEPTION 'document leaked to audit'; END IF;

 -- 8. Kill switch stops new sales but still settles what was already charged.
 PERFORM public.tv_live_control_set(org,adm,true,true,true,'Teste de parada de emergência');
 IF public.tv_live_can_sell(org,'retail','diagnostico-seis-bases') OR public.tv_live_can_sell(org,'partner',NULL) THEN RAISE EXCEPTION 'kill switch ignored'; END IF;
 BEGIN PERFORM public.tv_live_retail_begin(buyer,'qa@example.invalid',gen_random_uuid(),'diagnostico-seis-bases','00000000353','***.000.003-**',4990,'titular','rascunho-0');RAISE EXCEPTION 'sold under kill switch' USING ERRCODE='XX000';EXCEPTION WHEN raise_exception THEN NULL;END;
 IF public.tv_live_pay_confirm((pay2->>'id')::uuid,'cs_live_qa6','pi_qa6',4990,'evt_c7')->>'status'<>'paid' THEN RAISE EXCEPTION 'charged payment lost under kill switch'; END IF;
 PERFORM public.tv_live_control_set(org,adm,false,true,true,NULL);
 PERFORM public.tv_live_gate_set(org,adm,'lgpd_review',false,NULL);
 IF NOT (SELECT kill_switch AND NOT retail_enabled AND NOT partner_enabled FROM public.tv_live_controls WHERE org_id=org) THEN RAISE EXCEPTION 'gate withdrawal did not close sales'; END IF;

 -- Aggregate operations view has no personal data, does not mix organisations or sandbox money.
 r:=public.tv_live_operations_summary(org);
 IF (r#>>'{wallets,count}')::bigint IS DISTINCT FROM (SELECT count(*) FROM public.tv_live_wallets WHERE org_id=org)
 OR (r#>>'{wallets,balance_cents}')::bigint IS DISTINCT FROM (SELECT coalesce(sum(balance_cents),0) FROM public.tv_live_wallets WHERE org_id=org)
 OR (r#>>'{payments,paid_cents}')::bigint IS DISTINCT FROM (SELECT coalesce(sum(amount_cents),0) FROM public.tv_live_payments WHERE org_id=org AND status='paid')
 OR r#>>'{components,review}' IS DISTINCT FROM '1' OR r#>>'{components,pending}' IS DISTINCT FROM '4'
 OR r::text LIKE '%qa@example.invalid%' OR r::text LIKE '%qa-supplier-protocol%' THEN RAISE EXCEPTION 'operational summary mismatch'; END IF;
 r:=public.tv_live_operations_summary(gen_random_uuid());
 IF r#>>'{wallets,count}' IS DISTINCT FROM '0' OR r#>>'{payments,paid_cents}' IS DISTINCT FROM '0' OR r#>>'{components,pending}' IS DISTINCT FROM '0'
 THEN RAISE EXCEPTION 'operational summary organization scope'; END IF;

 -- 9. History is immutable; nothing reachable from the browser roles; sandbox untouched.
 BEGIN DELETE FROM public.tv_live_ledger WHERE wallet_id=w1;RAISE EXCEPTION 'ledger deleted' USING ERRCODE='XX000';EXCEPTION WHEN raise_exception THEN NULL;END;
 BEGIN UPDATE public.tv_live_ledger SET amount_cents=1 WHERE wallet_id=w1;RAISE EXCEPTION 'ledger edited' USING ERRCODE='XX000';EXCEPTION WHEN raise_exception THEN NULL;END;
 BEGIN DELETE FROM public.tv_live_payments WHERE id=id1;RAISE EXCEPTION 'payment deleted' USING ERRCODE='XX000';EXCEPTION WHEN raise_exception THEN NULL;END;
 BEGIN DELETE FROM public.tv_live_stripe_events WHERE event_id='evt_c1';RAISE EXCEPTION 'event deleted' USING ERRCODE='XX000';EXCEPTION WHEN raise_exception THEN NULL;END;
 FOREACH g IN ARRAY ARRAY['tv_live_gates','tv_live_controls','tv_live_products','tv_live_wallets','tv_live_payments','tv_live_usages','tv_live_ledger','tv_live_stripe_events','tv_live_retail_orders','tv_live_supplier_components'] LOOP
  IF has_table_privilege('authenticated','public.'||g,'SELECT') OR has_table_privilege('anon','public.'||g,'SELECT') OR has_table_privilege('authenticated','public.'||g,'INSERT') OR NOT (SELECT relrowsecurity FROM pg_class WHERE oid=('public.'||g)::regclass) THEN RAISE EXCEPTION 'privilege leak %',g; END IF;
 END LOOP;
 IF EXISTS(SELECT 1 FROM pg_proc f JOIN pg_namespace n ON n.oid=f.pronamespace WHERE n.nspname='public' AND f.proname LIKE 'tv\_live\_%' AND (has_function_privilege('authenticated',f.oid,'EXECUTE') OR has_function_privilege('anon',f.oid,'EXECUTE'))) THEN RAISE EXCEPTION 'function privilege leak'; END IF;
 IF (SELECT coalesce(jsonb_agg(to_jsonb(w) ORDER BY w.id),'[]') FROM public.wallet_accounts w)<>test_wallets OR EXISTS(SELECT 1 FROM public.wallet_accounts WHERE environment<>'test') OR EXISTS(SELECT 1 FROM public.integration_settings WHERE production_enabled OR active_environment<>'test') THEN RAISE EXCEPTION 'sandbox changed'; END IF;
 RAISE NOTICE 'Live mode DB guards passed; no Stripe or provider calls.';
END $test$;
ROLLBACK;
