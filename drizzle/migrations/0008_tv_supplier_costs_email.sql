BEGIN;
-- Supplier cost ledger is an accounting/replenishment estimate, NOT an external payment.
-- The provider debits its own prepaid balance. Never automatically pay the same cost twice.
CREATE TABLE public.supplier_cost_events(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), org_id uuid NOT NULL REFERENCES public.orgs(id),
 channel text NOT NULL CHECK(channel IN('partner','internal','retail')),
 reference_type text NOT NULL CHECK(reference_type IN('consultation','bundle_component','retail_component')),
 reference_id uuid NOT NULL, product_slug text NOT NULL, provider_protocol text,
 expected_cost_cents integer NOT NULL CHECK(expected_cost_cents>=0), reported_cost_cents integer CHECK(reported_cost_cents>=0),
 environment public.provider_env NOT NULL, settlement_status text NOT NULL DEFAULT 'blocked' CHECK(settlement_status IN('blocked','review')),
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(reference_type,reference_id,product_slug)
);
ALTER TABLE public.supplier_cost_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.supplier_cost_events FROM PUBLIC,anon,authenticated;
GRANT ALL ON public.supplier_cost_events TO service_role;
CREATE FUNCTION public.tv_capture_supplier_cost() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE o uuid;ch text;ref uuid;slug text;cost integer;reported integer;protocol text;env public.provider_env;typ text;
BEGIN
 IF NEW.status NOT IN ('success','no_records') OR OLD.status IN ('success','no_records') THEN RETURN NEW; END IF;
 IF TG_TABLE_NAME='consultation_requests' THEN
  IF NEW.product_slug='diagnostico-cinco-bases' THEN RETURN NEW; END IF;
  o:=NEW.org_id;ch:=CASE WHEN NEW.partner_account_id IS NULL THEN 'internal' ELSE 'partner' END;ref:=NEW.id;slug:=NEW.product_slug;cost:=NEW.cost_cents;protocol:=NEW.provider_protocol;env:=NEW.environment;typ:='consultation';
 ELSIF TG_TABLE_NAME='bundle_components' THEN
  SELECT org_id,CASE WHEN partner_account_id IS NULL THEN 'internal' ELSE 'partner' END,environment INTO o,ch,env FROM public.consultation_requests WHERE id=NEW.request_id;
  ref:=NEW.request_id;slug:=NEW.slug;cost:=NEW.cost_cents;protocol:=NEW.protocol;typ:='bundle_component';
  IF jsonb_typeof(NEW.result->'precoCentavos')='number' AND NEW.result->>'precoCentavos'~'^[0-9]{1,9}$' THEN reported:=(NEW.result->>'precoCentavos')::integer; END IF;
 ELSE
  SELECT org_id INTO o FROM public.retail_orders WHERE id=NEW.order_id;
  ch:='retail';env:='test';ref:=NEW.order_id;slug:=NEW.slug;cost:=NEW.cost_cents;protocol:=NEW.protocol;typ:='retail_component';
  IF jsonb_typeof(NEW.result->'precoCentavos')='number' AND NEW.result->>'precoCentavos'~'^[0-9]{1,9}$' THEN reported:=(NEW.result->>'precoCentavos')::integer; END IF;
 END IF;
 INSERT INTO public.supplier_cost_events(org_id,channel,reference_type,reference_id,product_slug,provider_protocol,expected_cost_cents,reported_cost_cents,environment,settlement_status)
 VALUES(o,ch,typ,ref,slug,protocol,cost,reported,env,CASE WHEN reported IS NOT NULL AND reported<>cost THEN 'review' ELSE 'blocked' END) ON CONFLICT(reference_type,reference_id,product_slug) DO NOTHING;
 RETURN NEW;
END $$;
CREATE TRIGGER supplier_cost_consultation AFTER UPDATE OF status ON public.consultation_requests FOR EACH ROW EXECUTE FUNCTION public.tv_capture_supplier_cost();
CREATE TRIGGER supplier_cost_bundle AFTER UPDATE OF status ON public.bundle_components FOR EACH ROW EXECUTE FUNCTION public.tv_capture_supplier_cost();
CREATE TRIGGER supplier_cost_retail AFTER UPDATE OF status ON public.retail_order_components FOR EACH ROW EXECUTE FUNCTION public.tv_capture_supplier_cost();
REVOKE ALL ON FUNCTION public.tv_capture_supplier_cost() FROM PUBLIC,anon,authenticated;
-- Email outbox: one delivery attempt at a time; uncertain external outcomes require review.
CREATE FUNCTION public.tv_retail_email_claim(_id uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE e public.retail_email_outbox%ROWTYPE;o public.retail_orders%ROWTYPE;
BEGIN
 SELECT * INTO o FROM public.retail_orders WHERE id=_id FOR UPDATE;
 IF NOT FOUND OR o.status<>'completed' OR o.retention_until<=now() THEN RETURN NULL; END IF;
 SELECT * INTO e FROM public.retail_email_outbox WHERE order_id=o.id FOR UPDATE;
 IF NOT FOUND THEN RETURN NULL; END IF;
 IF e.status='sending' AND e.updated_at<now()-interval '2 minutes' THEN UPDATE public.retail_email_outbox SET status='review',updated_at=now() WHERE order_id=o.id; RETURN NULL; END IF;
 IF e.status<>'pending' THEN RETURN NULL; END IF;
 UPDATE public.retail_email_outbox SET status='sending',attempts=attempts+1,updated_at=now() WHERE order_id=o.id;
 RETURN jsonb_build_object('email',o.email,'id',o.id);
END $$;
CREATE FUNCTION public.tv_retail_email_finish(_id uuid,_status text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF _status NOT IN('sent','review') THEN RAISE EXCEPTION 'status inválido'; END IF;
 UPDATE public.retail_email_outbox SET status=_status,updated_at=now() WHERE order_id=_id AND status='sending';
END $$;
REVOKE ALL ON FUNCTION public.tv_retail_email_claim(uuid),public.tv_retail_email_finish(uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.tv_retail_email_claim(uuid),public.tv_retail_email_finish(uuid,text) TO service_role;
CREATE FUNCTION public.tv_sales_channels_snapshot(_org uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT jsonb_build_object(
 'retail_paid_cents',coalesce((SELECT sum(price_cents) FROM public.retail_orders WHERE org_id=_org AND status IN('paid','processing','completed','review') AND paid_at IS NOT NULL),0),
 'retail_completed_cents',coalesce((SELECT sum(price_cents) FROM public.retail_orders WHERE org_id=_org AND status='completed'),0),
 'retail_review_count',(SELECT count(*) FROM public.retail_orders WHERE org_id=_org AND status IN('review','reversed')),
 'supplier_cost_cents',coalesce((SELECT sum(expected_cost_cents) FROM public.supplier_cost_events WHERE org_id=_org),0),
 'supplier_review_count',(SELECT count(*) FROM public.supplier_cost_events WHERE org_id=_org AND settlement_status='review'),
 'supplier_settlement_enabled',false,
 'by_channel',coalesce((SELECT jsonb_agg(to_jsonb(x)) FROM (SELECT channel,count(*) entries,sum(expected_cost_cents) cents FROM public.supplier_cost_events WHERE org_id=_org GROUP BY channel)x),'[]'::jsonb))
$$;
REVOKE ALL ON FUNCTION public.tv_sales_channels_snapshot(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.tv_sales_channels_snapshot(uuid) TO service_role;
NOTIFY pgrst,'reload schema';
COMMIT;
