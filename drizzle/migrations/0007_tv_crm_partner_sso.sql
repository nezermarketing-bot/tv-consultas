BEGIN;
CREATE TABLE public.crm_partner_links(
 crm_user_id uuid PRIMARY KEY, crm_partner_id uuid NOT NULL UNIQUE, local_user_id uuid NOT NULL UNIQUE,
 org_id uuid NOT NULL REFERENCES public.orgs(id), partner_account_id uuid NOT NULL UNIQUE REFERENCES public.partner_accounts(id),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.crm_sso_consumed(
 nonce uuid PRIMARY KEY, expires_at timestamptz NOT NULL
);
ALTER TABLE public.crm_partner_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_sso_consumed ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.crm_partner_links,public.crm_sso_consumed FROM PUBLIC,anon,authenticated;
GRANT ALL ON public.crm_partner_links,public.crm_sso_consumed TO service_role;
CREATE FUNCTION public.tv_crm_sso_consume(_nonce uuid,_expires timestamptz) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF _expires<=now() OR _expires>now()+interval '65 seconds' THEN RETURN false; END IF;
 DELETE FROM public.crm_sso_consumed WHERE expires_at<now()-interval '5 minutes';
 INSERT INTO public.crm_sso_consumed(nonce,expires_at) VALUES(_nonce,_expires) ON CONFLICT DO NOTHING;
 RETURN FOUND;
END $$;
CREATE FUNCTION public.tv_crm_sso_provision(_crm_user uuid,_crm_partner uuid,_local_user uuid,_name text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE l public.crm_partner_links%ROWTYPE;o uuid;p uuid;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended(_crm_partner::text,20261210));
 SELECT * INTO l FROM public.crm_partner_links WHERE crm_partner_id=_crm_partner;
 IF FOUND THEN
  IF l.crm_user_id<>_crm_user OR l.local_user_id<>_local_user THEN RAISE EXCEPTION 'vínculo divergente'; END IF;
  RETURN to_jsonb(l);
 END IF;
 IF EXISTS(SELECT 1 FROM public.memberships WHERE user_id=_local_user) THEN RAISE EXCEPTION 'usuário local já vinculado'; END IF;
 SELECT id INTO o FROM public.orgs WHERE slug='tvbancario';
 INSERT INTO public.partner_accounts(org_id,name) VALUES(o,left(coalesce(nullif(_name,''),'Parceiro CRM'),200)) RETURNING id INTO p;
 INSERT INTO public.memberships(org_id,user_id,role,partner_account_id) VALUES(o,_local_user,'parceiro',p);
 INSERT INTO public.wallet_accounts(org_id,partner_account_id,environment,is_fictitious) VALUES(o,p,'test',true);
 INSERT INTO public.crm_partner_links(crm_user_id,crm_partner_id,local_user_id,org_id,partner_account_id) VALUES(_crm_user,_crm_partner,_local_user,o,p) RETURNING * INTO l;
 INSERT INTO public.audit_events(org_id,actor_id,action,entity_type,entity_id,metadata) VALUES(o,_local_user,'crm.vinculado','partner_account',p::text,jsonb_build_object('crm_partner_id',_crm_partner));
 RETURN to_jsonb(l);
END $$;
REVOKE ALL ON FUNCTION public.tv_crm_sso_consume(uuid,timestamptz),public.tv_crm_sso_provision(uuid,uuid,uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.tv_crm_sso_consume(uuid,timestamptz),public.tv_crm_sso_provision(uuid,uuid,uuid,text) TO service_role;
-- Only sessions minted through the CRM exchange may use a bridged account.
CREATE TABLE public.crm_sso_sessions(
 session_id uuid PRIMARY KEY, local_user_id uuid NOT NULL REFERENCES public.crm_partner_links(local_user_id) ON DELETE CASCADE,
 expires_at timestamptz NOT NULL
);
ALTER TABLE public.crm_sso_sessions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.crm_sso_sessions FROM PUBLIC,anon,authenticated;
GRANT ALL ON public.crm_sso_sessions TO service_role;
NOTIFY pgrst,'reload schema';
COMMIT;
