BEGIN;
-- Keep the provider master as actor_id; separately preserve the authenticated CRM employee.
ALTER TABLE public.tv_real_pilot_orders ADD COLUMN crm_actor_id uuid;
CREATE INDEX tv_real_pilot_crm_actor_idx ON public.tv_real_pilot_orders(org_id,crm_actor_id,created_at DESC);
CREATE FUNCTION public.tv_office_begin_for_crm(_org uuid,_actor uuid,_crm_actor uuid,_attempt uuid,_slug text,_doc text,_mask text,_type text,_auth text,_cost integer,_items jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_id uuid; v_order public.tv_real_pilot_orders%ROWTYPE;
BEGIN
 IF _org IS DISTINCT FROM '507f0db1-74a3-4177-a64a-763fa695bc48'::uuid OR _actor IS DISTINCT FROM '3430b12d-19fb-4094-9d58-7611d7b384b4'::uuid OR _crm_actor IS NULL THEN
  RAISE EXCEPTION 'Conta mestre ou operador inválido';
 END IF;
 PERFORM pg_advisory_xact_lock(20261214,910);
 SELECT * INTO v_order FROM public.tv_real_pilot_orders WHERE actor_id=_actor AND attempt=_attempt FOR UPDATE;
 IF FOUND AND v_order.crm_actor_id IS DISTINCT FROM _crm_actor THEN RAISE EXCEPTION 'Pedido pertence a outro operador ou canal'; END IF;
 v_id:=public.tv_real_pilot_begin(_org,_actor,_attempt,_slug,_doc,_mask,_type,_auth,_cost,_items);
 SELECT * INTO STRICT v_order FROM public.tv_real_pilot_orders WHERE id=v_id FOR UPDATE;
 IF v_order.crm_actor_id IS NULL THEN
  UPDATE public.tv_real_pilot_orders SET crm_actor_id=_crm_actor WHERE id=v_id;
 ELSIF v_order.crm_actor_id IS DISTINCT FROM _crm_actor THEN
  RAISE EXCEPTION 'Pedido pertence a outro operador';
 END IF;
 RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION public.tv_office_begin_for_crm(uuid,uuid,uuid,uuid,text,text,text,text,text,integer,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.tv_office_begin_for_crm(uuid,uuid,uuid,uuid,text,text,text,text,text,integer,jsonb) TO service_role;
NOTIFY pgrst,'reload schema';
COMMIT;
