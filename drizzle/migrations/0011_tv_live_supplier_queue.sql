-- Durable commercial D6 queue. No deployment gate is opened by this migration.
BEGIN;
CREATE TABLE public.tv_live_supplier_components(
 order_id uuid NOT NULL REFERENCES public.tv_live_retail_orders(id),
 slug text NOT NULL CHECK(slug IN('spc-brasil','boa-vista','quod','cenprot','cadin')),
 cost_cents integer NOT NULL CHECK(cost_cents BETWEEN 1 AND 100000),
 status text NOT NULL DEFAULT 'pending' CHECK(status IN('pending','submitted','processing','success','no_records','review')),
 protocol text UNIQUE CHECK(protocol ~ '^[A-Za-z0-9_-]{1,64}$'),
 claim_token uuid UNIQUE, claimed_at timestamptz, submitted_at timestamptz,
 result jsonb, review_reason text, updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(order_id,slug),
 CHECK(status NOT IN('processing','success','no_records') OR protocol IS NOT NULL),
 CHECK((status IN('success','no_records'))=(result IS NOT NULL)),
 CHECK(result IS NULL OR (result->>'teste'='false' AND result->>'id'=protocol AND result#>>'{produto,slug}'=slug))
);
ALTER TABLE public.tv_live_supplier_components ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.tv_live_supplier_components FROM PUBLIC,anon,authenticated;
GRANT ALL ON public.tv_live_supplier_components TO service_role;
CREATE TRIGGER tv_live_supplier_scope BEFORE UPDATE ON public.tv_live_supplier_components
 FOR EACH ROW EXECUTE FUNCTION public.tv_live_scope_guard('order_id','slug','cost_cents');
CREATE TRIGGER tv_live_supplier_keep BEFORE DELETE ON public.tv_live_supplier_components
 FOR EACH ROW EXECUTE FUNCTION public.tv_live_no_delete();

-- A paid and verified D6 order can have one immutable quote, exactly five distinct components.
CREATE FUNCTION public.tv_live_supplier_init(_id uuid,_items jsonb) RETURNS boolean
 LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r public.tv_live_retail_orders%ROWTYPE;p public.tv_live_payments%ROWTYPE;pid uuid;n int;total bigint;
BEGIN
 SELECT payment_id INTO STRICT pid FROM public.tv_live_retail_orders WHERE id=_id;
 SELECT * INTO STRICT p FROM public.tv_live_payments WHERE id=pid FOR UPDATE;
 SELECT * INTO STRICT r FROM public.tv_live_retail_orders WHERE id=_id FOR UPDATE;
 IF p.status<>'paid' OR p.reversed_cents<>0 OR p.kind<>'retail_order' OR p.org_id<>r.org_id OR p.amount_cents<>r.price_cents
 OR r.status<>'paid' OR r.holder_verified_at IS NULL OR r.document_canonical IS NULL OR r.product_slug<>'diagnostico-seis-bases'
 OR NOT public.tv_live_can_sell(r.org_id,'retail',r.product_slug) THEN RETURN false; END IF;
 IF EXISTS(SELECT 1 FROM public.tv_live_supplier_components WHERE order_id=_id) THEN RETURN false; END IF;
 IF jsonb_typeof(_items) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'invalid quote'; END IF;
 SELECT count(*),sum(cost) INTO n,total FROM jsonb_to_recordset(_items) AS t(slug text,cost int);
 IF n<>5 OR total IS DISTINCT FROM r.cost_cents::bigint OR
 EXISTS(SELECT 1 FROM jsonb_to_recordset(_items) AS t(slug text,cost int)
 WHERE slug IS NULL OR slug NOT IN('spc-brasil','boa-vista','quod','cenprot','cadin') OR cost IS NULL OR cost NOT BETWEEN 1 AND 100000)
 OR (SELECT count(DISTINCT slug) FROM jsonb_to_recordset(_items) AS t(slug text,cost int))<>5
 THEN RAISE EXCEPTION 'invalid quote'; END IF;
 INSERT INTO public.tv_live_supplier_components(order_id,slug,cost_cents)
 SELECT _id,slug,cost FROM jsonb_to_recordset(_items) AS t(slug text,cost int);
 RETURN true;
END $$;

-- Serialize supplier submissions across commercial orders; an uncertain POST is never reclaimed.
CREATE FUNCTION public.tv_live_supplier_claim() RETURNS jsonb
 LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE c public.tv_live_supplier_components%ROWTYPE;r public.tv_live_retail_orders%ROWTYPE;p public.tv_live_payments%ROWTYPE;pid uuid;action text;
BEGIN
 -- Share the lock used by pilot creation so a new pilot cannot race a live claim.
 PERFORM pg_advisory_xact_lock(20261214,910);
 PERFORM pg_advisory_xact_lock(71741206);
 WITH expired AS (
  UPDATE public.tv_live_supplier_components SET status='review',review_reason=CASE WHEN status='submitted' THEN 'submission_timeout' ELSE 'poll_timeout' END,claim_token=NULL,updated_at=now()
  WHERE (status='submitted' AND claimed_at<now()-interval '3 minutes')
     OR (status='processing' AND submitted_at<now()-interval '20 minutes')
  RETURNING order_id
 )
 UPDATE public.tv_live_retail_orders SET status='review' WHERE status='paid' AND id IN(SELECT order_id FROM expired);
 IF EXISTS(SELECT 1 FROM public.tv_live_supplier_components WHERE status IN('submitted','review')) THEN RETURN NULL; END IF;
 IF EXISTS(SELECT 1 FROM public.tv_real_pilot_orders WHERE status IN('queued','processing')) THEN RETURN NULL; END IF;
 SELECT * INTO c FROM public.tv_live_supplier_components WHERE status='processing' ORDER BY updated_at LIMIT 1;
 IF FOUND THEN
  IF c.claimed_at>now()-interval '3 minutes' AND c.claim_token IS NOT NULL THEN RETURN NULL; END IF;
  IF c.updated_at>now()-interval '5 seconds' THEN RETURN NULL; END IF;
  action:='poll';
 ELSE
  SELECT q.* INTO c FROM public.tv_live_supplier_components q JOIN public.tv_live_retail_orders o ON o.id=q.order_id
  WHERE q.status='pending' AND o.status='paid' AND o.holder_verified_at IS NOT NULL
  AND public.tv_live_can_sell(o.org_id,'retail',o.product_slug)
  ORDER BY o.created_at,q.slug LIMIT 1;
  IF NOT FOUND THEN RETURN NULL; END IF;
  action:='submit';
 END IF;
 SELECT payment_id INTO STRICT pid FROM public.tv_live_retail_orders WHERE id=c.order_id;
 SELECT * INTO STRICT p FROM public.tv_live_payments WHERE id=pid FOR UPDATE;
 SELECT * INTO STRICT r FROM public.tv_live_retail_orders WHERE id=c.order_id FOR UPDATE;
 IF r.status<>'paid' OR r.holder_verified_at IS NULL OR r.document_canonical IS NULL OR p.status<>'paid' OR p.reversed_cents<>0
 OR p.org_id<>r.org_id OR p.kind<>'retail_order' OR p.amount_cents<>r.price_cents
 OR NOT public.tv_live_can_sell(r.org_id,'retail',r.product_slug) THEN
  IF action='poll' THEN
   UPDATE public.tv_live_supplier_components SET status='review',review_reason='order_no_longer_eligible',claim_token=NULL,updated_at=now()
   WHERE order_id=c.order_id AND slug=c.slug;
  END IF;
  RETURN NULL;
 END IF;
 UPDATE public.tv_live_supplier_components SET claim_token=gen_random_uuid(),claimed_at=now(),
 status=CASE WHEN action='submit' THEN 'submitted' ELSE 'processing' END,
 submitted_at=coalesce(submitted_at,now()),updated_at=now()
 WHERE order_id=c.order_id AND slug=c.slug AND status=c.status RETURNING * INTO c;
 IF NOT FOUND THEN RETURN NULL; END IF;
 RETURN jsonb_build_object('orderId',c.order_id,'slug',c.slug,'cost',c.cost_cents,'token',c.claim_token,
 'document',r.document_canonical,'protocol',c.protocol,'action',action);
END $$;

CREATE FUNCTION public.tv_live_supplier_finish(_id uuid,_slug text,_token uuid,_status text,_protocol text,_result jsonb,_reason text) RETURNS boolean
 LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE c public.tv_live_supplier_components%ROWTYPE;r public.tv_live_retail_orders%ROWTYPE;p public.tv_live_payments%ROWTYPE;pid uuid;
BEGIN
 PERFORM pg_advisory_xact_lock(71741206);
 SELECT payment_id INTO STRICT pid FROM public.tv_live_retail_orders WHERE id=_id;
 SELECT * INTO STRICT p FROM public.tv_live_payments WHERE id=pid FOR UPDATE;
 SELECT * INTO STRICT r FROM public.tv_live_retail_orders WHERE id=_id FOR UPDATE;
 SELECT * INTO c FROM public.tv_live_supplier_components WHERE order_id=_id AND slug=_slug FOR UPDATE;
 IF NOT FOUND OR c.claim_token IS DISTINCT FROM _token OR _token IS NULL OR c.status NOT IN('submitted','processing') THEN RETURN false; END IF;
 IF _status IS NULL OR _status NOT IN('processing','success','no_records','review') THEN RAISE EXCEPTION 'invalid outcome'; END IF;
 IF c.protocol IS NOT NULL AND _protocol IS DISTINCT FROM c.protocol THEN RAISE EXCEPTION 'protocol mismatch'; END IF;
 IF p.status<>'paid' OR p.reversed_cents<>0 OR r.status<>'paid' OR r.holder_verified_at IS NULL THEN
  _status:='review';_result:=NULL;_reason:='payment_or_holder_changed';
 END IF;
 IF _status IN('success','no_records') AND (_result IS NULL OR _result->>'teste' IS DISTINCT FROM 'false'
 OR _result->>'id' IS DISTINCT FROM _protocol OR _result#>>'{produto,slug}' IS DISTINCT FROM c.slug
 OR _result->>'precoCentavos' IS DISTINCT FROM c.cost_cents::text OR _result->>'finalidade' IS DISTINCT FROM 'analise_credito'
 OR _result->>'situacao' IS DISTINCT FROM CASE WHEN _status='success' THEN 'concluida' ELSE 'nada_consta' END) THEN
  RAISE EXCEPTION 'invalid supplier result';
 END IF;
 UPDATE public.tv_live_supplier_components SET status=_status,protocol=_protocol,result=_result,review_reason=_reason,
 claim_token=NULL,updated_at=now() WHERE order_id=_id AND slug=_slug;
 IF _status='review' THEN UPDATE public.tv_live_retail_orders SET status='review' WHERE id=_id AND status='paid'; END IF;
 -- No customer report publication or email until the separate delivery implementation.
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.tv_live_supplier_init(uuid,jsonb),public.tv_live_supplier_claim(),public.tv_live_supplier_finish(uuid,text,uuid,text,text,jsonb,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.tv_live_supplier_init(uuid,jsonb),public.tv_live_supplier_claim(),public.tv_live_supplier_finish(uuid,text,uuid,text,text,jsonb,text) TO service_role;
-- Prevent the pilot from racing with the commercial supplier queue.
-- The existing pilot RPC already acquires this transaction lock before INSERT.
CREATE FUNCTION public.tv_live_supplier_pilot_guard() RETURNS trigger
 LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NEW.status IN('queued','processing') THEN
  PERFORM pg_advisory_xact_lock(20261214,910);
  IF EXISTS(SELECT 1 FROM public.tv_live_supplier_components WHERE status IN('submitted','processing','review')) THEN
   RAISE EXCEPTION 'fila comercial exige conciliação antes de novo piloto';
  END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER tv_live_supplier_pilot_guard BEFORE INSERT ON public.tv_real_pilot_orders
 FOR EACH ROW EXECUTE FUNCTION public.tv_live_supplier_pilot_guard();
REVOKE ALL ON FUNCTION public.tv_live_supplier_pilot_guard() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.tv_live_supplier_pilot_guard() TO service_role;
-- Read-only operational overview: scoped by org, no document, report, email or protocol returned.
CREATE FUNCTION public.tv_live_operations_summary(_org uuid) RETURNS jsonb
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $summary$
 SELECT jsonb_build_object(
 'payments',jsonb_build_object(
  'pending',count(*) FILTER(WHERE status='pending'),
  'paid',count(*) FILTER(WHERE status='paid'),
  'review',count(*) FILTER(WHERE status IN('review','disputed')),
  'refunded',count(*) FILTER(WHERE status='refunded'),
  'expired',count(*) FILTER(WHERE status='expired'),
  'paid_cents',coalesce(sum(amount_cents) FILTER(WHERE status='paid'),0),
  'reversed_cents',coalesce(sum(reversed_cents),0)
 ),
 'wallets',(SELECT jsonb_build_object(
  'count',count(*),'balance_cents',coalesce(sum(balance_cents),0),
  'reserved_cents',coalesce(sum(reserved_cents),0),'deficit_cents',coalesce(sum(deficit_cents),0),
  'frozen',count(*) FILTER(WHERE frozen_at IS NOT NULL)
 ) FROM public.tv_live_wallets WHERE org_id=_org),
 'retail',(SELECT jsonb_build_object(
  'awaiting_payment',count(*) FILTER(WHERE status='awaiting_payment'),
  'holder_pending',count(*) FILTER(WHERE status='paid' AND holder_verified_at IS NULL),
  'verified_pending',count(*) FILTER(WHERE status='paid' AND holder_verified_at IS NOT NULL),
  'review',count(*) FILTER(WHERE status IN('review','disputed')),
  'completed',count(*) FILTER(WHERE status='completed')
 ) FROM public.tv_live_retail_orders WHERE org_id=_org),
 'components',(SELECT jsonb_build_object(
  'pending',count(*) FILTER(WHERE q.status='pending'),
  'in_flight',count(*) FILTER(WHERE q.status IN('submitted','processing')),
  'review',count(*) FILTER(WHERE q.status='review'),
  'finished',count(*) FILTER(WHERE q.status IN('success','no_records'))
 ) FROM public.tv_live_supplier_components q JOIN public.tv_live_retail_orders o ON o.id=q.order_id WHERE o.org_id=_org)
 ) FROM public.tv_live_payments WHERE org_id=_org
$summary$;
REVOKE ALL ON FUNCTION public.tv_live_operations_summary(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.tv_live_operations_summary(uuid) TO service_role;
NOTIFY pgrst,'reload schema';
COMMIT;
