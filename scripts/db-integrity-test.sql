\set ON_ERROR_STOP on
BEGIN;
DO $test$
DECLARE
 o uuid; p uuid; p2 uuid; a uuid:=gen_random_uuid(); w uuid; c uuid; cat uuid; r uuid; r2 uuid; r3 uuid; t uuid; t2 uuid;
 j jsonb; before_balance bigint; before_reserved bigint;
BEGIN
 SELECT id INTO o FROM public.orgs WHERE slug='tvbancario';
 INSERT INTO public.partner_accounts(org_id,name) VALUES(o,'Parceiro fictício') RETURNING id INTO p;
 INSERT INTO public.partner_accounts(org_id,name) VALUES(o,'Outro parceiro fictício') RETURNING id INTO p2;
 INSERT INTO public.memberships(org_id,user_id,role,partner_account_id) VALUES(o,a,'parceiro',p);
 INSERT INTO public.wallet_accounts(org_id,partner_account_id,environment,is_fictitious) VALUES(o,p,'test',true) RETURNING id INTO w;
 PERFORM public.wallet_credit_test(w,10000,a,'fixture');
 INSERT INTO public.customer_records(org_id,partner_account_id,document_type,document_canonical,document_masked,name,is_sandbox,created_by) VALUES(o,p,'cpf','52998224725','***.982.247-**','Fictício',true,a) RETURNING id INTO c;
 INSERT INTO public.provider_catalog(provider,environment,slug,nome,documentos,cost_cents) VALUES('partnerhub','test','fixture','Fixture',ARRAY['cpf'],200) RETURNING id INTO cat;
 INSERT INTO public.consultation_requests(org_id,partner_account_id,customer_id,catalog_id,wallet_id,environment,product_slug,product_name,idempotency_key,finalidade,document_type,document_masked,price_cents,created_by)
 VALUES(o,p,c,cat,w,'test','fixture','Fixture',gen_random_uuid(),'analise_credito','cpf','***.982.247-**',500,a) RETURNING id INTO r;
 BEGIN
  INSERT INTO public.consultation_requests(org_id,partner_account_id,customer_id,catalog_id,wallet_id,environment,product_slug,product_name,idempotency_key,finalidade,document_type,document_masked,price_cents,created_by)
  VALUES(o,p,c,cat,w,'test','fixture','Fixture',gen_random_uuid(),'analise_credito','cpf','***.982.247-**',500,a);
  RAISE EXCEPTION 'duplicate not rejected';
 EXCEPTION WHEN unique_violation THEN NULL; END;
 j:=public.wallet_reserve(r,a); IF j->>'ok'<>'true' THEN RAISE EXCEPTION 'reserve failed'; END IF;
 UPDATE public.consultation_requests SET status='submitted' WHERE id=r;
 -- Invalid result must roll back every mutation.
 BEGIN
  PERFORM public.tv_consult_finalize(r,a,'success','{"protocol":"qa1"}','{"teste":false}');
  RAISE EXCEPTION 'invalid result accepted';
 EXCEPTION WHEN raise_exception THEN
  IF SQLERRM='invalid result accepted' THEN RAISE; END IF;
 END;
 IF (SELECT status FROM public.consultation_requests WHERE id=r)<>'submitted' OR (SELECT reserved_cents FROM public.wallet_accounts WHERE id=w)<>500 THEN RAISE EXCEPTION 'rollback failed'; END IF;
 PERFORM public.tv_consult_finalize(r,a,'success','{"protocol":"qa1"}','{"teste":true,"titular":"Fictício","indicadores":[],"tabelas":[],"retention_until":"2027-01-01T00:00:00Z"}');
 PERFORM public.tv_consult_finalize(r,a,'success','{"protocol":"qa1"}','{"teste":true}');
 IF (SELECT balance_cents FROM public.wallet_accounts WHERE id=w)<>9500 OR (SELECT reserved_cents FROM public.wallet_accounts WHERE id=w)<>0 OR (SELECT count(*) FROM public.wallet_ledger WHERE request_id=r AND entry_type='settle')<>1 OR NOT EXISTS(SELECT 1 FROM public.consultation_results WHERE request_id=r) THEN RAISE EXCEPTION 'atomic settle/replay failed'; END IF;
 INSERT INTO public.consultation_requests(org_id,partner_account_id,customer_id,catalog_id,wallet_id,environment,product_slug,product_name,idempotency_key,finalidade,document_type,document_masked,price_cents,created_by)
 VALUES(o,p,c,cat,w,'test','fixture','Fixture',gen_random_uuid(),'analise_credito','cpf','***.982.247-**',600,a) RETURNING id INTO r2;
 PERFORM public.wallet_reserve(r2,a);
 UPDATE public.consultation_requests SET status='submitted' WHERE id=r2;
 PERFORM public.tv_consult_finalize(r2,a,'failed','{}',NULL);
 IF (SELECT balance_cents FROM public.wallet_accounts WHERE id=w)<>9500 OR (SELECT reserved_cents FROM public.wallet_accounts WHERE id=w)<>0 THEN RAISE EXCEPTION 'release failed'; END IF;
 j:=public.tv_topup_begin(a,o,p,gen_random_uuid(),2500);t:=(j->>'id')::uuid;
 PERFORM public.tv_topup_link(t,'cs_test_qa1');
 j:=public.tv_topup_confirm(t,o,p,'cs_test_qa1','pi_qa1',2500);
 IF j->>'credited'<>'true' THEN RAISE EXCEPTION 'topup not credited'; END IF;
 j:=public.tv_topup_confirm(t,o,p,'cs_test_qa1','pi_qa1',2500);
 IF j->>'credited'<>'false' OR (SELECT balance_cents FROM public.wallet_accounts WHERE id=w)<>12000 OR (SELECT count(*) FROM public.wallet_ledger WHERE topup_id=t)<>1 THEN RAISE EXCEPTION 'double topup'; END IF;
 j:=public.tv_topup_begin(a,o,p,gen_random_uuid(),1000);t2:=(j->>'id')::uuid;
 PERFORM public.tv_topup_reverse(t2,'pi_qa2','evt_qa2','charge.dispute.created');
 j:=public.tv_topup_confirm(t2,o,p,'cs_test_qa2','pi_qa2',1000);
 IF j->>'credited'<>'false' OR (SELECT balance_cents FROM public.wallet_accounts WHERE id=w)<>12000 OR (SELECT frozen_at FROM public.wallet_accounts WHERE id=w) IS NULL THEN RAISE EXCEPTION 'reversal before payment'; END IF;
 INSERT INTO public.consultation_requests(org_id,partner_account_id,customer_id,catalog_id,wallet_id,environment,product_slug,product_name,idempotency_key,finalidade,document_type,document_masked,price_cents,created_by)
 VALUES(o,p,c,cat,w,'test','fixture','Fixture',gen_random_uuid(),'analise_credito','cpf','***.982.247-**',600,a) RETURNING id INTO r3;
 j:=public.wallet_reserve(r3,a);
 IF j->>'erro'<>'carteira_suspensa' THEN RAISE EXCEPTION 'frozen wallet used'; END IF;
 IF has_column_privilege('authenticated','public.provider_catalog','cost_cents','SELECT') OR has_table_privilege('authenticated','public.consultation_requests','SELECT') OR has_table_privilege('authenticated','public.wallet_accounts','TRUNCATE') OR has_function_privilege('authenticated','public.tv_topup_confirm(uuid,uuid,uuid,text,text,bigint)','EXECUTE') THEN RAISE EXCEPTION 'excess privileges'; END IF;
 RAISE NOTICE 'OK: uniqueness, rollback, reserve/settle/release, idempotent topup, reversal, frozen wallet and grants';
END $test$;
ROLLBACK;
