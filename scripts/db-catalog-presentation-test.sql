\set ON_ERROR_STOP on
-- Disposable database only: commercial catalog layer (visibility, archive, tombstone, order, guards, D6, idempotency).
BEGIN;
DO $test$
DECLARE o uuid;o2 uuid;p uuid;adm uuid:=gen_random_uuid();op uuid:=gen_random_uuid();w uuid;wi uuid;c uuid;ci uuid;quod uuid;d6 uuid;cadin uuid;r uuid;r2 uuid;j jsonb;ids uuid[];att uuid:=gen_random_uuid();buyer uuid:=gen_random_uuid();n int;ok boolean;
BEGIN
 SELECT id INTO o FROM public.orgs WHERE slug='tvbancario';
 INSERT INTO public.orgs(name,slug) VALUES('Outra org','outra-org-qa') RETURNING id INTO o2;
 INSERT INTO public.integration_settings(org_id) VALUES(o) ON CONFLICT DO NOTHING;
 INSERT INTO public.integration_settings(org_id) VALUES(o2) ON CONFLICT DO NOTHING;
 INSERT INTO public.provider_catalog(provider,environment,slug,nome,documentos,cost_cents) VALUES
 ('partnerhub','test','serasa','Serasa',ARRAY['cpf','cnpj'],550),('partnerhub','test','spc-brasil','SPC/Serasa',ARRAY['cpf','cnpj'],670),
 ('partnerhub','test','boa-vista','Boa Vista',ARRAY['cpf','cnpj'],375),('partnerhub','test','quod','QUOD',ARRAY['cpf','cnpj'],210),
 ('partnerhub','test','cenprot','CENPROT',ARRAY['cpf','cnpj'],198),('partnerhub','test','cadin','Cadin',ARRAY['cpf','cnpj'],190);
 PERFORM public.tv_sync_five_bases();
 SELECT id INTO quod FROM public.provider_catalog WHERE slug='quod';
 SELECT id INTO cadin FROM public.provider_catalog WHERE slug='cadin';
 SELECT id INTO d6 FROM public.provider_catalog WHERE slug='diagnostico-seis-bases';
 INSERT INTO public.memberships(org_id,user_id,role) VALUES(o,adm,'admin'),(o,op,'operador');
 INSERT INTO public.partner_accounts(org_id,name) VALUES(o,'Parceiro QA') RETURNING id INTO p;
 INSERT INTO public.wallet_accounts(org_id,partner_account_id,environment,is_fictitious) VALUES(o,p,'test',true) RETURNING id INTO w;
 PERFORM public.wallet_credit_test(w,100000,adm,'fixture');
 INSERT INTO public.customer_records(org_id,partner_account_id,document_type,document_canonical,document_masked,name,is_sandbox,created_by) VALUES(o,p,'cpf','52998224725','***.982.247-**','Fixture',true,adm) RETURNING id INTO c;
 INSERT INTO public.customer_records(org_id,partner_account_id,document_type,document_canonical,document_masked,name,is_sandbox,created_by) VALUES(o,NULL,'cpf','52998224725','***.982.247-**','Fixture',true,adm) RETURNING id INTO ci;
 SELECT id INTO wi FROM public.wallet_accounts WHERE org_id=o AND partner_account_id IS NULL AND environment='test';
 -- Defaults preserve the current catalog: no row means visible and orderable everywhere.
 IF EXISTS(SELECT 1 FROM public.catalog_presentations) THEN RAISE EXCEPTION 'migration created presentation rows'; END IF;
 -- Role: only admins of the org may change presentation.
 BEGIN PERFORM public.tv_catalog_presentation_apply(o,op,quod,'disable','{}'); ok:=false; EXCEPTION WHEN raise_exception THEN ok:=true; END;
 IF NOT ok THEN RAISE EXCEPTION 'operator changed catalog'; END IF;
 BEGIN PERFORM public.tv_catalog_presentation_apply(o2,adm,quod,'disable','{}'); ok:=false; EXCEPTION WHEN raise_exception THEN ok:=true; END;
 IF NOT ok THEN RAISE EXCEPTION 'cross-org admin changed catalog'; END IF;
 -- Commercial edit never touches canonical names.
 PERFORM public.tv_catalog_presentation_apply(o,adm,quod,'edit','{"display_name":"  Score QUOD  ","icon":"gauge","featured":true}');
 IF (SELECT display_name FROM public.catalog_presentations WHERE catalog_id=quod)<>'Score QUOD' OR (SELECT nome FROM public.provider_catalog WHERE id=quod)<>'QUOD' THEN RAISE EXCEPTION 'edit invalid'; END IF;
 BEGIN PERFORM public.tv_catalog_presentation_apply(o,adm,quod,'edit','{"icon":"<script>"}'); ok:=false; EXCEPTION WHEN raise_exception THEN ok:=true; END;
 IF NOT ok THEN RAISE EXCEPTION 'icon allowlist bypassed'; END IF;
 -- Hide in partner channel only.
 PERFORM public.tv_catalog_presentation_apply(o,adm,quod,'visibility','{"channel":"partner","visible":false}');
 BEGIN
  INSERT INTO public.consultation_requests(org_id,partner_account_id,customer_id,catalog_id,wallet_id,environment,product_slug,product_name,idempotency_key,finalidade,document_type,document_masked,price_cents,cost_cents,created_by)
  VALUES(o,p,c,quod,w,'test','quod','QUOD',gen_random_uuid(),'analise_credito','cpf','***.982.247-**',500,210,adm); ok:=false;
 EXCEPTION WHEN raise_exception THEN ok:=true; END;
 IF NOT ok THEN RAISE EXCEPTION 'hidden partner product accepted'; END IF;
 INSERT INTO public.consultation_requests(org_id,partner_account_id,customer_id,catalog_id,wallet_id,environment,product_slug,product_name,idempotency_key,finalidade,document_type,document_masked,price_cents,cost_cents,created_by)
 VALUES(o,NULL,ci,quod,wi,'test','quod','QUOD',gen_random_uuid(),'analise_credito','cpf','***.982.247-**',500,210,adm) RETURNING id INTO r;
 IF (SELECT product_name FROM public.consultation_requests WHERE id=r)<>'QUOD' THEN RAISE EXCEPTION 'canonical name lost'; END IF;
 -- Disabling sales blocks every channel but never in-flight processing.
 PERFORM public.tv_catalog_presentation_apply(o,adm,quod,'disable','{}');
 BEGIN
  INSERT INTO public.consultation_requests(org_id,partner_account_id,customer_id,catalog_id,wallet_id,environment,product_slug,product_name,idempotency_key,finalidade,document_type,document_masked,price_cents,cost_cents,created_by)
  VALUES(o,NULL,ci,quod,wi,'test','quod','QUOD',gen_random_uuid(),'analise_credito','cpf','***.982.247-**',500,210,adm); ok:=false;
 EXCEPTION WHEN raise_exception THEN ok:=true; END;
 IF NOT ok THEN RAISE EXCEPTION 'disabled product accepted'; END IF;
 UPDATE public.consultation_requests SET status='processing',updated_at=now() WHERE id=r;
 IF (SELECT status FROM public.consultation_requests WHERE id=r)<>'processing' THEN RAISE EXCEPTION 'in-flight request blocked'; END IF;
 PERFORM public.tv_catalog_presentation_apply(o,adm,quod,'enable','{}');
 -- Archive is reversible.
 PERFORM public.tv_catalog_presentation_apply(o,adm,quod,'archive','{}');
 IF (SELECT archived_at FROM public.catalog_presentations WHERE catalog_id=quod) IS NULL THEN RAISE EXCEPTION 'archive'; END IF;
 PERFORM public.tv_catalog_presentation_apply(o,adm,quod,'restore','{}');
 -- Hiding a single base never blocks D6 components.
 PERFORM public.tv_catalog_presentation_apply(o,adm,cadin,'visibility','{"channel":"internal","visible":false}');
 PERFORM public.tv_catalog_presentation_apply(o,adm,cadin,'disable','{}');
 INSERT INTO public.consultation_requests(org_id,partner_account_id,customer_id,catalog_id,wallet_id,environment,product_slug,product_name,idempotency_key,finalidade,document_type,document_masked,price_cents,cost_cents,created_by)
 VALUES(o,p,c,d6,w,'test','diagnostico-seis-bases','D6',gen_random_uuid(),'analise_credito','cpf','***.982.247-**',3000,1643,adm) RETURNING id INTO r2;
 PERFORM public.wallet_reserve(r2,adm);
 FOR n IN 1..5 LOOP
  j:=public.tv_bundle_claim(r2);
  IF j IS NULL THEN RAISE EXCEPTION 'D6 component blocked by hidden base'; END IF;
  PERFORM public.tv_bundle_save(r2,j->>'slug','success','qa-pres-'||n,jsonb_build_object('teste',true,'precoCentavos',(j->>'cost_cents')::integer));
 END LOOP;
 IF NOT EXISTS(SELECT 1 FROM public.bundle_components WHERE request_id=r2 AND slug='cadin' AND status='success') THEN RAISE EXCEPTION 'D6 cadin missing'; END IF;
 -- Retail: idempotent retry of an existing attempt survives later hiding; new orders are blocked.
 INSERT INTO public.retail_product_prices(org_id,catalog_id,price_cents,enabled) VALUES(o,d6,4900,true);
 j:=public.tv_retail_begin(buyer,'qa@example.invalid',att,'diagnostico-seis-bases','52998224725','***.982.247-**',4900);
 PERFORM public.tv_catalog_presentation_apply(o,adm,d6,'visibility','{"channel":"retail","visible":false}');
 IF (public.tv_retail_begin(buyer,'qa@example.invalid',att,'diagnostico-seis-bases','52998224725','***.982.247-**',4900)->>'id')<>(j->>'id') THEN RAISE EXCEPTION 'retail idempotency broken'; END IF;
 BEGIN PERFORM public.tv_retail_begin(buyer,'qa@example.invalid',gen_random_uuid(),'diagnostico-seis-bases','52998224725','***.982.247-**',4900); ok:=false; EXCEPTION WHEN raise_exception THEN ok:=true; END;
 IF NOT ok THEN RAISE EXCEPTION 'hidden retail product accepted via slug'; END IF;
 -- Sync never overwrites commercial layer nor resurrects tombstones.
 PERFORM public.tv_catalog_presentation_apply(o,adm,cadin,'delete','{"confirm":"EXCLUIR"}');
 INSERT INTO public.provider_catalog(provider,environment,slug,nome,documentos,cost_cents,active,synced_at) VALUES('partnerhub','test','cadin','Cadin v2',ARRAY['cpf','cnpj'],190,true,now())
 ON CONFLICT(provider,environment,slug) DO UPDATE SET nome=excluded.nome,active=true,synced_at=now();
 PERFORM public.tv_sync_five_bases();
 IF (SELECT deleted_at FROM public.catalog_presentations WHERE catalog_id=cadin) IS NULL OR (SELECT display_name FROM public.catalog_presentations WHERE catalog_id=quod)<>'Score QUOD' THEN RAISE EXCEPTION 'sync overwrote commercial layer'; END IF;
 BEGIN UPDATE public.catalog_presentations SET deleted_at=NULL WHERE catalog_id=cadin; ok:=false; EXCEPTION WHEN raise_exception THEN ok:=true; END;
 IF NOT ok THEN RAISE EXCEPTION 'tombstone reverted'; END IF;
 BEGIN DELETE FROM public.catalog_presentations WHERE catalog_id=cadin; ok:=false; EXCEPTION WHEN raise_exception THEN ok:=true; END;
 IF NOT ok THEN RAISE EXCEPTION 'presentation deleted'; END IF;
 BEGIN PERFORM public.tv_catalog_presentation_apply(o,adm,cadin,'restore','{}'); ok:=false; EXCEPTION WHEN raise_exception THEN ok:=true; END;
 IF NOT ok THEN RAISE EXCEPTION 'tombstone restored'; END IF;
 BEGIN PERFORM public.tv_catalog_presentation_apply(o,adm,quod,'delete','{}'); ok:=false; EXCEPTION WHEN raise_exception THEN ok:=true; END;
 IF NOT ok THEN RAISE EXCEPTION 'delete without confirmation'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.provider_catalog WHERE id=cadin) OR NOT EXISTS(SELECT 1 FROM public.bundle_components WHERE request_id=r2 AND slug='cadin') THEN RAISE EXCEPTION 'technical/history removed'; END IF;
 -- Reorder: full set required, deleted excluded, transactional.
 SELECT array_agg(c2.id ORDER BY c2.slug DESC) INTO ids FROM public.provider_catalog c2 LEFT JOIN public.catalog_presentations p2 ON p2.org_id=o AND p2.catalog_id=c2.id WHERE c2.environment='test' AND p2.deleted_at IS NULL;
 BEGIN PERFORM public.tv_catalog_reorder(o,adm,ids[2:]); ok:=false; EXCEPTION WHEN raise_exception THEN ok:=true; END;
 IF NOT ok THEN RAISE EXCEPTION 'partial reorder accepted'; END IF;
 BEGIN PERFORM public.tv_catalog_reorder(o,adm,ids||cadin); ok:=false; EXCEPTION WHEN raise_exception THEN ok:=true; END;
 IF NOT ok THEN RAISE EXCEPTION 'deleted item reordered'; END IF;
 BEGIN PERFORM public.tv_catalog_reorder(o,op,ids); ok:=false; EXCEPTION WHEN raise_exception THEN ok:=true; END;
 IF NOT ok THEN RAISE EXCEPTION 'operator reordered'; END IF;
 IF public.tv_catalog_reorder(o,adm,ids)<>cardinality(ids) OR (SELECT sort_order FROM public.catalog_presentations WHERE org_id=o AND catalog_id=ids[1])<>0 THEN RAISE EXCEPTION 'reorder invalid'; END IF;
 -- Org isolation: another org's catalog layer is independent.
 IF EXISTS(SELECT 1 FROM public.catalog_presentations WHERE org_id=o2) THEN RAISE EXCEPTION 'org leak'; END IF;
 IF (SELECT count(*) FROM public.audit_events WHERE action LIKE 'catalogo.comercial.%')<10 THEN RAISE EXCEPTION 'audit missing'; END IF;
 -- Privileges.
 IF has_table_privilege('anon','public.catalog_presentations','SELECT') OR has_table_privilege('authenticated','public.catalog_presentations','INSERT') OR has_table_privilege('authenticated','public.catalog_presentations','UPDATE')
  OR has_function_privilege('authenticated','public.tv_catalog_presentation_apply(uuid,uuid,uuid,text,jsonb)','EXECUTE') OR has_function_privilege('anon','public.tv_catalog_reorder(uuid,uuid,uuid[])','EXECUTE') THEN RAISE EXCEPTION 'privileges too broad'; END IF;
 RAISE NOTICE 'OK: catalog presentation roles, org isolation, channel guard, disable/archive/tombstone, sync, reorder, D6, retail idempotency, privileges';
END $test$;
ROLLBACK;
