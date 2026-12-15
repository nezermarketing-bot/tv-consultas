\set ON_ERROR_STOP on
BEGIN;
DO $test$
DECLARE org uuid;actor uuid:=gen_random_uuid();partner uuid:=gen_random_uuid();attempt uuid:=gen_random_uuid();o uuid;c jsonb;i int;items jsonb:='[{"slug":"spc-brasil","cost":670},{"slug":"boa-vista","cost":375},{"slug":"quod","cost":210},{"slug":"cenprot","cost":198},{"slug":"cadin","cost":190}]';
BEGIN
 SELECT id INTO org FROM public.orgs WHERE slug='tvbancario';
 INSERT INTO public.memberships(org_id,user_id,role) VALUES(org,actor,'admin'),(org,partner,'operador');
 BEGIN PERFORM public.tv_real_pilot_begin(org,partner,attempt,'diagnostico-seis-bases','00000000001','***.000.000-**','cpf','QA reference only',1643,items);RAISE EXCEPTION 'unauthorized accepted' USING ERRCODE='XX000';EXCEPTION WHEN raise_exception THEN NULL;END;
 BEGIN PERFORM public.tv_real_pilot_begin(org,actor,attempt,'diagnostico-seis-bases','52998224725','***.982.247-**','cpf','QA reference only',1643,items);RAISE EXCEPTION 'sandbox accepted' USING ERRCODE='XX000';EXCEPTION WHEN raise_exception THEN NULL;END;
 BEGIN PERFORM public.tv_real_pilot_begin(org,actor,attempt,'diagnostico-seis-bases','00000000001','***.000.000-**','cpf','QA reference only',1644,items);RAISE EXCEPTION 'wrong total accepted' USING ERRCODE='XX000';EXCEPTION WHEN raise_exception THEN NULL;END;
 o:=public.tv_real_pilot_begin(org,actor,attempt,'diagnostico-seis-bases','00000000001','***.000.000-**','cpf','QA reference only',1643,items);
 IF public.tv_real_pilot_begin(org,actor,attempt,'diagnostico-seis-bases','00000000001','***.000.000-**','cpf','QA reference only',1643,items)<>o THEN RAISE EXCEPTION 'duplicate request';END IF;
 BEGIN PERFORM public.tv_real_pilot_begin(org,actor,gen_random_uuid(),'rating','00000000002','***.000.000-**','cpf','QA reference only',2200,'[{"slug":"rating","cost":2200}]');RAISE EXCEPTION 'second active accepted' USING ERRCODE='XX000';EXCEPTION WHEN unique_violation THEN NULL;END;
 FOR i IN 1..5 LOOP
  c:=public.tv_real_pilot_claim(org,actor,o);
  IF c IS NULL OR public.tv_real_pilot_claim(org,actor,o) IS NOT NULL THEN RAISE EXCEPTION 'duplicate claim'; END IF;
  BEGIN PERFORM public.tv_real_pilot_save(org,actor,o,c->>'slug','success','qa-'||i,jsonb_build_object('id','qa-'||i,'teste',true,'precoCentavos',(c->>'cost_cents')::integer,'produto',jsonb_build_object('slug',c->>'slug'),'situacao','concluida'));RAISE EXCEPTION 'test response accepted' USING ERRCODE='XX000';EXCEPTION WHEN raise_exception THEN NULL;END;
  PERFORM public.tv_real_pilot_save(org,actor,o,c->>'slug','success','qa-'||i,jsonb_build_object('id','qa-'||i,'teste',false,'precoCentavos',(c->>'cost_cents')::integer,'produto',jsonb_build_object('slug',c->>'slug'),'situacao','concluida'));
 END LOOP;
 IF NOT EXISTS(SELECT 1 FROM public.tv_real_pilot_orders WHERE id=o AND status='completed' AND document_canonical IS NULL) OR (SELECT count(*) FROM public.tv_real_pilot_components WHERE order_id=o AND status='success')<>5 THEN RAISE EXCEPTION 'completion failed';END IF;
 o:=public.tv_real_pilot_begin(org,actor,gen_random_uuid(),'rating','00000000002','***.000.000-**','cpf','QA reference only',2200,'[{"slug":"rating","cost":2200}]');
 c:=public.tv_real_pilot_claim(org,actor,o);
 PERFORM public.tv_real_pilot_save(org,actor,o,'rating','ambiguous',null,null);
 IF public.tv_real_pilot_claim(org,actor,o) IS NOT NULL OR (SELECT status FROM public.tv_real_pilot_orders WHERE id=o)<>'review' THEN RAISE EXCEPTION 'ambiguous retry';END IF;
 IF public.tv_office_review_exposure()<>2200 THEN RAISE EXCEPTION 'Unresolved amount not reserved'; END IF;
 BEGIN PERFORM public.tv_real_pilot_begin(org,actor,gen_random_uuid(),'quod','00000000002','***.000.000-**','cpf','QA reference only',210,'[{"slug":"quod","cost":210}]');RAISE EXCEPTION 'Review document accepted' USING ERRCODE='XX000';EXCEPTION WHEN raise_exception THEN NULL;END;
 o:=public.tv_real_pilot_begin(org,actor,gen_random_uuid(),'quod','00000000003','***.000.000-**','cpf','QA reference only',210,'[{"slug":"quod","cost":210}]');
 c:=public.tv_real_pilot_claim(org,actor,o);
 IF c->>'slug' IS DISTINCT FROM 'quod' THEN RAISE EXCEPTION 'Individual product not claimed';END IF;
 PERFORM public.tv_real_pilot_save(org,actor,o,'quod','success','qa-individual',jsonb_build_object('id','qa-individual','teste',false,'precoCentavos',210,'produto',jsonb_build_object('slug','quod'),'situacao','concluida'));
 IF (SELECT status FROM public.tv_real_pilot_orders WHERE id=o)<>'completed' OR public.tv_office_review_exposure()<>2200 THEN RAISE EXCEPTION 'Individual completion or review reserve changed';END IF;
 IF has_function_privilege('authenticated','public.tv_office_review_exposure()','EXECUTE') THEN RAISE EXCEPTION 'Exposure privilege leak';END IF;
 IF has_table_privilege('authenticated','public.tv_real_pilot_orders','SELECT') OR has_function_privilege('authenticated','public.tv_real_pilot_claim(uuid,uuid,uuid)','EXECUTE') THEN RAISE EXCEPTION 'privilege leak';END IF;
 IF EXISTS(SELECT 1 FROM public.integration_settings WHERE production_enabled OR active_environment<>'test') THEN RAISE EXCEPTION 'global production unlocked';END IF;
 RAISE NOTICE 'Real supplier pilot DB guards passed; no provider calls.';
END $test$;
ROLLBACK;
