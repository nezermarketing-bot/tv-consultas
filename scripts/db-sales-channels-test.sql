\set ON_ERROR_STOP on
BEGIN;
DO $test$
DECLARE o uuid;p uuid;u uuid:=gen_random_uuid();w uuid;c uuid;cat uuid;legacy_cat uuid;legacy_r uuid;r uuid;v_order uuid;nonce uuid:=gen_random_uuid();crm uuid:=gen_random_uuid();partner uuid:=gen_random_uuid();local_id uuid:=gen_random_uuid();j jsonb;item record;v record;n int;
BEGIN
 SELECT id INTO o FROM public.orgs WHERE slug='tvbancario';
 INSERT INTO public.provider_catalog(provider,environment,slug,nome,documentos,cost_cents) VALUES
 ('partnerhub','test','serasa','Serasa',ARRAY['cpf','cnpj'],550),
 ('partnerhub','test','spc-brasil','SPC/Serasa',ARRAY['cpf','cnpj'],670),
 ('partnerhub','test','boa-vista','Boa Vista',ARRAY['cpf','cnpj'],375),
 ('partnerhub','test','quod','QUOD',ARRAY['cpf','cnpj'],210),
 ('partnerhub','test','cenprot','CENPROT',ARRAY['cpf','cnpj'],198),
 ('partnerhub','test','cadin','Cadin',ARRAY['cpf','cnpj'],190);
 PERFORM public.tv_sync_five_bases();
 SELECT id INTO cat FROM public.provider_catalog WHERE provider='tv-composite' AND slug='diagnostico-seis-bases' AND active AND cost_cents=1643;
 IF cat IS NULL OR (SELECT count(*) FROM public.provider_catalog WHERE provider='partnerhub' AND active)<>6 THEN RAISE EXCEPTION 'catalog composition incorrect'; END IF;
 UPDATE public.provider_catalog SET active=false WHERE slug='cadin';
 PERFORM public.tv_sync_five_bases();
 IF (SELECT active FROM public.provider_catalog WHERE id=cat) THEN RAISE EXCEPTION 'bundle activated with missing base'; END IF;
 UPDATE public.provider_catalog SET active=true WHERE slug='cadin';
 PERFORM public.tv_sync_five_bases();
 INSERT INTO public.retail_product_prices(org_id,catalog_id,price_cents,enabled) VALUES(o,cat,4900,true);
 INSERT INTO public.partner_accounts(org_id,name) VALUES(o,'Fixture partner') RETURNING id INTO p;
 INSERT INTO public.memberships(org_id,user_id,role,partner_account_id) VALUES(o,u,'parceiro',p);
 INSERT INTO public.wallet_accounts(org_id,partner_account_id,environment,is_fictitious) VALUES(o,p,'test',true) RETURNING id INTO w;
 PERFORM public.wallet_credit_test(w,10000,u,'fixture');
 INSERT INTO public.customer_records(org_id,partner_account_id,document_type,document_canonical,document_masked,name,is_sandbox,created_by) VALUES(o,p,'cpf','52998224725','***.982.247-**','Fixture',true,u) RETURNING id INTO c;
 INSERT INTO public.consultation_requests(org_id,partner_account_id,customer_id,catalog_id,wallet_id,environment,product_slug,product_name,idempotency_key,finalidade,document_type,document_masked,price_cents,cost_cents,created_by)
 VALUES(o,p,c,cat,w,'test','diagnostico-seis-bases','D6',gen_random_uuid(),'analise_credito','cpf','***.982.247-**',3000,1643,u) RETURNING id INTO r;
 PERFORM public.wallet_reserve(r,u);
 FOR n IN 1..5 LOOP
  j:=public.tv_bundle_claim(r);
  IF j IS NULL OR public.tv_bundle_claim(r) IS NOT NULL THEN RAISE EXCEPTION 'duplicate component claim'; END IF;
  PERFORM public.tv_bundle_save(r,j->>'slug','success','qa-bundle-'||n,jsonb_build_object('teste',true,'precoCentavos',(j->>'cost_cents')::integer));
 END LOOP;
 PERFORM public.tv_consult_finalize(r,u,'success',jsonb_build_object('protocol','bundle-'||r::text),'{"teste":true,"indicadores":[],"tabelas":[],"retention_until":"2027-01-01T00:00:00Z"}');
 IF (SELECT balance_cents FROM public.wallet_accounts WHERE id=w)<>7000 OR (SELECT count(*) FROM public.supplier_cost_events WHERE reference_id=r)<>5 OR (SELECT sum(expected_cost_cents) FROM public.supplier_cost_events WHERE reference_id=r)<>1643 THEN RAISE EXCEPTION 'bundle single debit or supplier accounting invalid'; END IF;
 IF EXISTS(SELECT 1 FROM public.bundle_components WHERE request_id=r AND slug='serasa') OR NOT EXISTS(SELECT 1 FROM public.bundle_components WHERE request_id=r AND slug='cadin') THEN RAISE EXCEPTION 'D6 wrong membership'; END IF;
 j:=public.tv_retail_begin(gen_random_uuid(),'fixture@example.invalid',gen_random_uuid(),'diagnostico-seis-bases','52998224725','***.982.247-**',4900);
 v_order:=(j->>'id')::uuid;
 IF public.tv_retail_claim(v_order) IS NOT NULL THEN RAISE EXCEPTION 'unpaid order started'; END IF;
 PERFORM public.tv_retail_link(v_order,'cs_test_retailqa');
 PERFORM public.tv_retail_payment(v_order,'cs_test_retailqa','pi_retailqa',4900,'paid');
 PERFORM public.tv_retail_payment(v_order,'cs_test_retailqa','pi_retailqa',4900,'paid');
 FOR n IN 1..5 LOOP
  j:=public.tv_retail_claim(v_order);
  IF j IS NULL OR public.tv_retail_claim(v_order) IS NOT NULL THEN RAISE EXCEPTION 'duplicate retail claim'; END IF;
  PERFORM public.tv_retail_save(v_order,j->>'slug','success','qa-retail-'||n,jsonb_build_object('teste',true,'precoCentavos',(j->>'cost_cents')::integer));
 END LOOP;
 PERFORM public.tv_retail_finish(v_order,'{"teste":true}');
 PERFORM public.tv_retail_finish(v_order,'{"teste":true}');
 IF (SELECT status FROM public.retail_orders WHERE id=v_order)<>'completed' OR (SELECT count(*) FROM public.retail_email_outbox WHERE order_id=v_order)<>1 OR (SELECT count(*) FROM public.supplier_cost_events WHERE reference_id=v_order)<>5 THEN RAISE EXCEPTION 'retail completion invalid'; END IF;
 IF EXISTS(SELECT 1 FROM public.retail_order_components WHERE order_id=v_order AND slug='serasa') OR NOT EXISTS(SELECT 1 FROM public.retail_order_components WHERE order_id=v_order AND slug='cadin') OR (SELECT sum(expected_cost_cents) FROM public.supplier_cost_events WHERE reference_id=v_order)<>1643 THEN RAISE EXCEPTION 'D6 retail composition/cost invalid'; END IF;
 IF public.tv_retail_email_claim(v_order) IS NULL OR public.tv_retail_email_claim(v_order) IS NOT NULL THEN RAISE EXCEPTION 'email duplicate'; END IF;
 PERFORM public.tv_retail_email_finish(v_order,'sent');
 PERFORM public.tv_retail_reverse(v_order,'pi_retailqa');
 IF public.tv_retail_claim(v_order) IS NOT NULL OR (SELECT status FROM public.retail_orders WHERE id=v_order)<>'reversed' THEN RAISE EXCEPTION 'reversal invalid'; END IF;
 -- A pre-existing D5 retains its original cost and composition, even after retirement.
 SELECT id INTO legacy_cat FROM public.provider_catalog WHERE provider='tv-composite' AND environment='test' AND slug='diagnostico-cinco-bases';
 IF legacy_cat IS NULL OR (SELECT active FROM public.provider_catalog WHERE id=legacy_cat) THEN RAISE EXCEPTION 'legacy catalog not retired'; END IF;
 INSERT INTO public.consultation_requests(org_id,partner_account_id,customer_id,catalog_id,wallet_id,environment,product_slug,product_name,idempotency_key,finalidade,document_type,document_masked,price_cents,cost_cents,created_by)
 VALUES(o,p,c,legacy_cat,w,'test','diagnostico-cinco-bases','Diagnóstico Completo — 5 Bases',gen_random_uuid(),'analise_credito','cpf','***.982.247-**',3000,2003,u) RETURNING id INTO legacy_r;
 PERFORM public.wallet_reserve(legacy_r,u);
 FOR n IN 1..5 LOOP
  j:=public.tv_bundle_claim(legacy_r);
  IF j IS NULL THEN RAISE EXCEPTION 'legacy claim failed'; END IF;
  PERFORM public.tv_bundle_save(legacy_r,j->>'slug','success','qa-legacy-'||n,jsonb_build_object('teste',true,'precoCentavos',(j->>'cost_cents')::integer));
 END LOOP;
 PERFORM public.tv_consult_finalize(legacy_r,u,'success',jsonb_build_object('protocol','bundle-'||legacy_r::text),'{"teste":true,"indicadores":[],"tabelas":[],"retention_until":"2027-01-01T00:00:00Z"}');
 IF (SELECT cost_cents FROM public.consultation_requests WHERE id=legacy_r)<>2003 OR NOT EXISTS(SELECT 1 FROM public.bundle_components WHERE request_id=legacy_r AND slug='serasa') OR EXISTS(SELECT 1 FROM public.bundle_components WHERE request_id=legacy_r AND slug='cadin') OR (SELECT sum(expected_cost_cents) FROM public.supplier_cost_events WHERE reference_id=legacy_r)<>2003 THEN RAISE EXCEPTION 'legacy historical composition changed'; END IF;
 IF NOT public.tv_crm_sso_consume(nonce,now()+interval '40 seconds') OR public.tv_crm_sso_consume(nonce,now()+interval '40 seconds') THEN RAISE EXCEPTION 'SSO replay'; END IF;
 j:=public.tv_crm_sso_provision(crm,partner,local_id,'Fixture CRM');
 IF (j->>'crm_partner_id')::uuid<>partner OR (SELECT count(*) FROM public.memberships WHERE user_id=local_id AND role='parceiro')<>1 THEN RAISE EXCEPTION 'SSO mapping invalid'; END IF;
 IF has_table_privilege('authenticated','public.retail_orders','SELECT') OR has_table_privilege('authenticated','public.supplier_cost_events','SELECT') OR has_function_privilege('authenticated','public.tv_retail_payment(uuid,text,text,integer,text)','EXECUTE') THEN RAISE EXCEPTION 'excess grants'; END IF;
 RAISE NOTICE 'OK: D6 + legacy D5, single debit, retail payment, email, reversal, SSO replay, privileges';
END $test$;
ROLLBACK;
