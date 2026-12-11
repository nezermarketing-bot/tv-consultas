-- Commercial catalog layer (per org). Never changes provider_catalog, prices, history or D6 composition.
CREATE TABLE IF NOT EXISTS public.catalog_presentations(
 org_id uuid NOT NULL REFERENCES public.orgs(id) ON DELETE RESTRICT,
 catalog_id uuid NOT NULL REFERENCES public.provider_catalog(id) ON DELETE RESTRICT,
 display_name text,
 description text,
 category text,
 icon text,
 featured boolean NOT NULL DEFAULT false,
 visible_internal boolean NOT NULL DEFAULT true,
 visible_partner boolean NOT NULL DEFAULT true,
 visible_retail boolean NOT NULL DEFAULT true,
 sales_enabled boolean NOT NULL DEFAULT true,
 archived_at timestamptz,
 deleted_at timestamptz,
 sort_order integer,
 updated_by uuid,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(org_id,catalog_id),
 CONSTRAINT catalog_presentations_name_check CHECK(display_name IS NULL OR (display_name=btrim(display_name) AND char_length(display_name) BETWEEN 2 AND 120)),
 CONSTRAINT catalog_presentations_description_check CHECK(description IS NULL OR char_length(description)<=600),
 CONSTRAINT catalog_presentations_category_check CHECK(category IS NULL OR (category=btrim(category) AND char_length(category) BETWEEN 2 AND 60)),
 CONSTRAINT catalog_presentations_icon_check CHECK(icon IS NULL OR icon IN ('landmark','scale','gauge','building','chart','shield','file-search','sparkles')),
 CONSTRAINT catalog_presentations_order_check CHECK(sort_order IS NULL OR sort_order BETWEEN 0 AND 100000),
 CONSTRAINT catalog_presentations_deleted_check CHECK(deleted_at IS NULL OR (NOT sales_enabled AND archived_at IS NOT NULL AND sort_order IS NULL))
);
CREATE INDEX IF NOT EXISTS catalog_presentations_catalog_idx ON public.catalog_presentations(catalog_id);
COMMENT ON TABLE public.catalog_presentations IS 'Commercial presentation, channel visibility, sales switch, archive and permanent commercial tombstone (deleted_at). provider_catalog.nome stays canonical for reports.';
ALTER TABLE public.catalog_presentations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.catalog_presentations FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.catalog_presentations TO authenticated;
GRANT ALL ON public.catalog_presentations TO service_role;
DROP POLICY IF EXISTS catalog_presentations_admin_read ON public.catalog_presentations;
CREATE POLICY catalog_presentations_admin_read ON public.catalog_presentations FOR SELECT TO authenticated
 USING (org_id IN (SELECT public.staff_org_ids(ARRAY['admin']::public.app_role[])));

-- Tombstone is permanent; rows are never removed and keys never move.
CREATE OR REPLACE FUNCTION public.tv_catalog_presentation_guard() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'personalização comercial não pode ser removida'; END IF;
 IF OLD.deleted_at IS NOT NULL THEN RAISE EXCEPTION 'produto excluído comercialmente; ação irreversível'; END IF;
 IF NEW.org_id<>OLD.org_id OR NEW.catalog_id<>OLD.catalog_id THEN RAISE EXCEPTION 'chave imutável'; END IF;
 NEW.updated_at:=now();
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS catalog_presentations_guard ON public.catalog_presentations;
CREATE TRIGGER catalog_presentations_guard BEFORE UPDATE OR DELETE ON public.catalog_presentations FOR EACH ROW EXECUTE FUNCTION public.tv_catalog_presentation_guard();

-- Transactional guard for NEW requests/orders only; processing, components and history are untouched.
CREATE OR REPLACE FUNCTION public.tv_catalog_order_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE pr public.catalog_presentations%ROWTYPE;ch text;
BEGIN
 SELECT * INTO pr FROM public.catalog_presentations WHERE org_id=NEW.org_id AND catalog_id=NEW.catalog_id FOR SHARE;
 IF NOT FOUND THEN RETURN NEW; END IF;
 IF TG_TABLE_NAME='retail_orders' THEN ch:='retail';
 ELSIF NEW.partner_account_id IS NULL THEN ch:='internal';
 ELSE ch:='partner'; END IF;
 IF pr.deleted_at IS NOT NULL OR pr.archived_at IS NOT NULL OR NOT pr.sales_enabled
  OR (ch='internal' AND NOT pr.visible_internal) OR (ch='partner' AND NOT pr.visible_partner) OR (ch='retail' AND NOT pr.visible_retail) THEN
  RAISE EXCEPTION 'produto indisponível neste canal';
 END IF;
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS consultation_requests_catalog_guard ON public.consultation_requests;
CREATE TRIGGER consultation_requests_catalog_guard BEFORE INSERT ON public.consultation_requests FOR EACH ROW EXECUTE FUNCTION public.tv_catalog_order_guard();
DROP TRIGGER IF EXISTS retail_orders_catalog_guard ON public.retail_orders;
CREATE TRIGGER retail_orders_catalog_guard BEFORE INSERT ON public.retail_orders FOR EACH ROW EXECUTE FUNCTION public.tv_catalog_order_guard();

CREATE OR REPLACE FUNCTION public.tv_catalog_is_admin(_org uuid,_actor uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT EXISTS(SELECT 1 FROM public.memberships WHERE org_id=_org AND user_id=_actor AND role='admin' AND active AND revoked_at IS NULL)
$$;

CREATE OR REPLACE FUNCTION public.tv_catalog_presentation_apply(_org uuid,_actor uuid,_catalog uuid,_action text,_patch jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE pr public.catalog_presentations%ROWTYPE;ch text;val boolean;
BEGIN
 IF NOT public.tv_catalog_is_admin(_org,_actor) THEN RAISE EXCEPTION 'acesso restrito'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.provider_catalog WHERE id=_catalog AND provider IN ('partnerhub','tv-composite')) THEN RAISE EXCEPTION 'produto inexistente'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('tv-catalog:'||_org::text,20261211));
 INSERT INTO public.catalog_presentations(org_id,catalog_id,updated_by) VALUES(_org,_catalog,_actor) ON CONFLICT DO NOTHING;
 SELECT * INTO pr FROM public.catalog_presentations WHERE org_id=_org AND catalog_id=_catalog FOR UPDATE;
 IF pr.deleted_at IS NOT NULL THEN RAISE EXCEPTION 'produto excluído comercialmente; ação irreversível'; END IF;
 _patch:=coalesce(_patch,'{}'::jsonb);
 IF _action='edit' THEN
  IF _patch->>'icon' IS NOT NULL AND _patch->>'icon'<>'' AND _patch->>'icon' NOT IN ('landmark','scale','gauge','building','chart','shield','file-search','sparkles') THEN RAISE EXCEPTION 'ícone inválido'; END IF;
  UPDATE public.catalog_presentations SET display_name=nullif(btrim(_patch->>'display_name'),''),description=nullif(btrim(_patch->>'description'),''),category=nullif(btrim(_patch->>'category'),''),icon=nullif(_patch->>'icon',''),featured=coalesce((_patch->>'featured')::boolean,false),updated_by=_actor WHERE org_id=_org AND catalog_id=_catalog RETURNING * INTO pr;
 ELSIF _action='visibility' THEN
  ch:=_patch->>'channel';val:=(_patch->>'visible')::boolean;
  IF val IS NULL OR ch IS NULL OR ch NOT IN ('internal','partner','retail') THEN RAISE EXCEPTION 'canal inválido'; END IF;
  UPDATE public.catalog_presentations SET visible_internal=CASE WHEN ch='internal' THEN val ELSE visible_internal END,visible_partner=CASE WHEN ch='partner' THEN val ELSE visible_partner END,visible_retail=CASE WHEN ch='retail' THEN val ELSE visible_retail END,updated_by=_actor WHERE org_id=_org AND catalog_id=_catalog RETURNING * INTO pr;
 ELSIF _action IN ('disable','enable') THEN
  UPDATE public.catalog_presentations SET sales_enabled=(_action='enable'),updated_by=_actor WHERE org_id=_org AND catalog_id=_catalog RETURNING * INTO pr;
 ELSIF _action='archive' THEN
  UPDATE public.catalog_presentations SET archived_at=coalesce(archived_at,now()),updated_by=_actor WHERE org_id=_org AND catalog_id=_catalog RETURNING * INTO pr;
 ELSIF _action='restore' THEN
  UPDATE public.catalog_presentations SET archived_at=NULL,updated_by=_actor WHERE org_id=_org AND catalog_id=_catalog RETURNING * INTO pr;
 ELSIF _action='delete' THEN
  IF _patch->>'confirm' IS DISTINCT FROM 'EXCLUIR' THEN RAISE EXCEPTION 'confirmação ausente'; END IF;
  UPDATE public.catalog_presentations SET deleted_at=now(),sales_enabled=false,archived_at=coalesce(archived_at,now()),sort_order=NULL,featured=false,updated_by=_actor WHERE org_id=_org AND catalog_id=_catalog RETURNING * INTO pr;
 ELSE RAISE EXCEPTION 'ação inválida'; END IF;
 INSERT INTO public.audit_events(org_id,actor_id,action,entity_type,entity_id,metadata)
 VALUES(_org,_actor,'catalogo.comercial.'||_action,'provider_catalog',_catalog::text,CASE WHEN _action='visibility' THEN jsonb_build_object('canal',ch,'visivel',val) WHEN _action='edit' THEN jsonb_build_object('campos',(SELECT coalesce(jsonb_agg(k),'[]') FROM jsonb_object_keys(_patch) k)) ELSE '{}'::jsonb END);
 RETURN to_jsonb(pr);
END $$;

CREATE OR REPLACE FUNCTION public.tv_catalog_reorder(_org uuid,_actor uuid,_ids uuid[]) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE env public.provider_env;
BEGIN
 IF NOT public.tv_catalog_is_admin(_org,_actor) THEN RAISE EXCEPTION 'acesso restrito'; END IF;
 IF _ids IS NULL OR cardinality(_ids)=0 OR cardinality(_ids)>1000 OR cardinality(_ids)<>(SELECT count(DISTINCT x) FROM unnest(_ids) x) THEN RAISE EXCEPTION 'ordem inválida'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('tv-catalog:'||_org::text,20261211));
 SELECT active_environment INTO env FROM public.integration_settings WHERE org_id=_org;
 IF env IS NULL THEN RAISE EXCEPTION 'configuração ausente'; END IF;
 IF EXISTS((SELECT c.id FROM public.provider_catalog c LEFT JOIN public.catalog_presentations p ON p.org_id=_org AND p.catalog_id=c.id WHERE c.provider IN ('partnerhub','tv-composite') AND c.environment=env AND p.deleted_at IS NULL EXCEPT SELECT unnest(_ids))
  UNION ALL (SELECT unnest(_ids) EXCEPT SELECT c.id FROM public.provider_catalog c LEFT JOIN public.catalog_presentations p ON p.org_id=_org AND p.catalog_id=c.id WHERE c.provider IN ('partnerhub','tv-composite') AND c.environment=env AND p.deleted_at IS NULL)) THEN
  RAISE EXCEPTION 'catálogo mudou; recarregue antes de salvar a ordem';
 END IF;
 INSERT INTO public.catalog_presentations(org_id,catalog_id,sort_order,updated_by)
 SELECT _org,u.x,(u.n-1)::integer,_actor FROM unnest(_ids) WITH ORDINALITY u(x,n)
 ON CONFLICT(org_id,catalog_id) DO UPDATE SET sort_order=excluded.sort_order,updated_by=excluded.updated_by;
 INSERT INTO public.audit_events(org_id,actor_id,action,entity_type,entity_id,metadata) VALUES(_org,_actor,'catalogo.comercial.ordem','provider_catalog',NULL,jsonb_build_object('itens',cardinality(_ids)));
 RETURN cardinality(_ids);
END $$;

REVOKE EXECUTE ON FUNCTION public.tv_catalog_presentation_guard() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.tv_catalog_order_guard() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.tv_catalog_is_admin(uuid,uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.tv_catalog_presentation_apply(uuid,uuid,uuid,text,jsonb) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.tv_catalog_reorder(uuid,uuid,uuid[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.tv_catalog_is_admin(uuid,uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.tv_catalog_presentation_apply(uuid,uuid,uuid,text,jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.tv_catalog_reorder(uuid,uuid,uuid[]) TO service_role;
NOTIFY pgrst,'reload schema';