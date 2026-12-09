
create type public.app_role as enum ('admin','financeiro','operador','parceiro');
create type public.provider_env as enum ('test','production');
create type public.consultation_status as enum ('draft','reserved','submitted','processing','success','no_records','failed','ambiguous','reconciliation_required');

create table public.orgs (id uuid primary key default gen_random_uuid(), name text not null, slug text not null unique, created_at timestamptz not null default now());

create table public.profiles (id uuid primary key references auth.users(id) on delete cascade, full_name text, email text, created_at timestamptz not null default now());

create table public.partner_accounts (id uuid primary key default gen_random_uuid(), org_id uuid not null references public.orgs(id) on delete cascade, name text not null, document_canonical text, active boolean not null default true, created_at timestamptz not null default now());
create index on public.partner_accounts(org_id);

create table public.memberships (id uuid primary key default gen_random_uuid(), org_id uuid not null references public.orgs(id) on delete cascade, user_id uuid not null, role public.app_role not null, partner_account_id uuid references public.partner_accounts(id) on delete set null, active boolean not null default true, created_at timestamptz not null default now(), revoked_at timestamptz, unique(org_id,user_id), check (role <> 'parceiro' or partner_account_id is not null));
create index on public.memberships(user_id, org_id);

create table public.org_invites (id uuid primary key default gen_random_uuid(), org_id uuid not null references public.orgs(id) on delete cascade, email text not null, role public.app_role not null, partner_account_id uuid references public.partner_accounts(id) on delete cascade, invited_by uuid, accepted_at timestamptz, expires_at timestamptz not null default now() + interval '7 days', created_at timestamptz not null default now(), check (role <> 'parceiro' or partner_account_id is not null));
create index on public.org_invites(lower(email));

create table public.customer_records (id uuid primary key default gen_random_uuid(), org_id uuid not null references public.orgs(id) on delete cascade, partner_account_id uuid references public.partner_accounts(id) on delete restrict, document_type text not null check (document_type in ('cpf','cnpj')), document_canonical text not null, document_masked text not null, name text not null, email text, is_sandbox boolean not null default false, created_by uuid, created_at timestamptz not null default now(), unique(org_id, partner_account_id, document_canonical));
create index on public.customer_records(org_id, partner_account_id);

create table public.customer_authorizations (id uuid primary key default gen_random_uuid(), org_id uuid not null references public.orgs(id) on delete cascade, customer_id uuid not null references public.customer_records(id) on delete cascade, purpose text not null check (purpose in ('analise_credito','cadastro_cliente','cobranca','outra')), evidence text not null, granted_at timestamptz not null default now(), expires_at timestamptz, revoked_at timestamptz, created_by uuid, created_at timestamptz not null default now());
create index on public.customer_authorizations(customer_id);

create table public.provider_catalog (id uuid primary key default gen_random_uuid(), provider text not null, environment public.provider_env not null, slug text not null, nome text not null, categoria text, descricao text, documentos text[] not null default '{}', pede_autorizacao boolean not null default false, cost_cents integer not null check (cost_cents >= 0), active boolean not null default true, synced_at timestamptz not null default now(), unique(provider, environment, slug));

create table public.product_prices (id uuid primary key default gen_random_uuid(), org_id uuid not null references public.orgs(id) on delete cascade, catalog_id uuid not null references public.provider_catalog(id) on delete cascade, partner_account_id uuid references public.partner_accounts(id) on delete cascade, categoria text, sale_price_cents integer not null check (sale_price_cents >= 0), approved_for_production boolean not null default false, updated_by uuid, updated_at timestamptz not null default now());
create unique index product_prices_scope_uq on public.product_prices(org_id, catalog_id, coalesce(partner_account_id,'00000000-0000-0000-0000-000000000000'::uuid));

create table public.wallet_accounts (id uuid primary key default gen_random_uuid(), org_id uuid not null references public.orgs(id) on delete cascade, partner_account_id uuid references public.partner_accounts(id) on delete cascade, environment public.provider_env not null, is_fictitious boolean not null default true, balance_cents bigint not null default 0 check (balance_cents >= 0), reserved_cents bigint not null default 0 check (reserved_cents >= 0), created_at timestamptz not null default now(), check (reserved_cents <= balance_cents), check (environment = 'test' or is_fictitious = false));
create unique index wallet_scope_uq on public.wallet_accounts(org_id, coalesce(partner_account_id,'00000000-0000-0000-0000-000000000000'::uuid), environment);

create table public.consultation_requests (id uuid primary key default gen_random_uuid(), org_id uuid not null references public.orgs(id) on delete cascade, partner_account_id uuid references public.partner_accounts(id), customer_id uuid not null references public.customer_records(id), authorization_id uuid references public.customer_authorizations(id), catalog_id uuid not null references public.provider_catalog(id), wallet_id uuid references public.wallet_accounts(id), provider text not null default 'partnerhub', environment public.provider_env not null, product_slug text not null, product_name text not null, idempotency_key uuid not null, status public.consultation_status not null default 'draft', finalidade text not null check (finalidade in ('analise_credito','cadastro_cliente','cobranca','outra')), finalidade_descricao text check (char_length(finalidade_descricao) <= 200), autorizacao_enviada boolean not null default false, document_type text not null, document_masked text not null, price_cents integer not null check (price_cents >= 0), cost_cents integer not null default 0, provider_protocol text, provider_situacao text, provider_message text, http_status integer, reconsulta_of uuid references public.consultation_requests(id), submitted_at timestamptz, completed_at timestamptz, last_polled_at timestamptz, poll_deadline timestamptz, created_by uuid not null, created_at timestamptz not null default now(), updated_at timestamptz not null default now(), unique(org_id, idempotency_key), check (finalidade <> 'outra' or coalesce(char_length(finalidade_descricao),0) > 0));
create unique index consult_protocol_uq on public.consultation_requests(provider, environment, provider_protocol) where provider_protocol is not null;
create index on public.consultation_requests(org_id, created_at desc);
create index on public.consultation_requests(partner_account_id, created_at desc);

create table public.consultation_results (id uuid primary key default gen_random_uuid(), request_id uuid not null unique references public.consultation_requests(id) on delete cascade, org_id uuid not null references public.orgs(id) on delete cascade, partner_account_id uuid, titular text, veredito jsonb, score jsonb, indicadores jsonb not null default '[]', tabelas jsonb not null default '[]', diagnostico jsonb, teste boolean not null, retention_until timestamptz, created_at timestamptz not null default now());

create table public.private_reports (id uuid primary key default gen_random_uuid(), request_id uuid not null unique references public.consultation_requests(id) on delete cascade, org_id uuid not null, partner_account_id uuid, storage_path text not null, size_bytes integer not null, sha256 text not null, created_at timestamptz not null default now());

create table public.wallet_reservations (id uuid primary key default gen_random_uuid(), wallet_id uuid not null references public.wallet_accounts(id), request_id uuid not null unique references public.consultation_requests(id), amount_cents integer not null check (amount_cents >= 0), status text not null default 'reserved' check (status in ('reserved','settled','released')), created_at timestamptz not null default now(), closed_at timestamptz);

create table public.wallet_ledger (id uuid primary key default gen_random_uuid(), wallet_id uuid not null references public.wallet_accounts(id), org_id uuid not null, request_id uuid references public.consultation_requests(id), entry_type text not null check (entry_type in ('credit_test','reserve','settle','release')), amount_cents bigint not null, balance_after bigint not null, reserved_after bigint not null, note text, actor_id uuid, created_at timestamptz not null default now());
create unique index ledger_once_uq on public.wallet_ledger(request_id, entry_type) where request_id is not null;
create index on public.wallet_ledger(wallet_id, created_at desc);

create table public.reconciliation_cases (id uuid primary key default gen_random_uuid(), org_id uuid not null, request_id uuid not null references public.consultation_requests(id), reason text not null, status text not null default 'open' check (status in ('open','resolved')), resolution text, candidate_protocols jsonb not null default '[]', resolved_by uuid, resolved_at timestamptz, created_at timestamptz not null default now());
create unique index recon_open_uq on public.reconciliation_cases(request_id) where status = 'open';

create table public.audit_events (id uuid primary key default gen_random_uuid(), org_id uuid, actor_id uuid, action text not null, entity_type text, entity_id text, metadata jsonb not null default '{}', created_at timestamptz not null default now());
create index on public.audit_events(org_id, created_at desc);

create table public.integration_settings (id uuid primary key default gen_random_uuid(), org_id uuid not null unique references public.orgs(id) on delete cascade, provider text not null default 'partnerhub', active_environment public.provider_env not null default 'test', production_enabled boolean not null default false, retention_days integer not null default 90 check (retention_days between 1 and 1825), updated_by uuid, updated_at timestamptz not null default now(), check (production_enabled = false and active_environment = 'test'));

-- immutable ledger
create or replace function public.forbid_mutation() returns trigger language plpgsql as $$ begin raise exception 'registro imutável'; end $$;
create trigger wallet_ledger_immutable before update or delete on public.wallet_ledger for each row execute function public.forbid_mutation();
create trigger audit_immutable before update or delete on public.audit_events for each row execute function public.forbid_mutation();

-- helpers
create or replace function public.user_org_roles() returns table(org_id uuid, role public.app_role, partner_account_id uuid) language sql stable security definer set search_path = public as $$
  select m.org_id, m.role, m.partner_account_id from public.memberships m where m.user_id = auth.uid() and m.active and m.revoked_at is null
$$;
create or replace function public.staff_org_ids(_roles public.app_role[]) returns setof uuid language sql stable security definer set search_path = public as $$
  select org_id from public.user_org_roles() where role = any(_roles)
$$;
create or replace function public.user_partner_ids() returns setof uuid language sql stable security definer set search_path = public as $$
  select partner_account_id from public.user_org_roles() where role = 'parceiro' and partner_account_id is not null
$$;
revoke execute on function public.user_org_roles() from public, anon;
revoke execute on function public.staff_org_ids(public.app_role[]) from public, anon;
revoke execute on function public.user_partner_ids() from public, anon;
grant execute on function public.user_org_roles() to authenticated, service_role;
grant execute on function public.staff_org_ids(public.app_role[]) to authenticated, service_role;
grant execute on function public.user_partner_ids() to authenticated, service_role;

-- grants: read-only for authenticated; all writes via server
grant select on public.orgs, public.profiles, public.partner_accounts, public.memberships, public.customer_records, public.customer_authorizations, public.product_prices, public.wallet_accounts, public.consultation_results, public.wallet_reservations, public.wallet_ledger, public.reconciliation_cases, public.audit_events, public.integration_settings, public.org_invites to authenticated;
grant select (id, provider, environment, slug, nome, categoria, descricao, documentos, pede_autorizacao, active, synced_at) on public.provider_catalog to authenticated;
grant select (id, org_id, partner_account_id, customer_id, authorization_id, catalog_id, wallet_id, provider, environment, product_slug, product_name, idempotency_key, status, finalidade, finalidade_descricao, autorizacao_enviada, document_type, document_masked, price_cents, provider_protocol, provider_situacao, provider_message, reconsulta_of, submitted_at, completed_at, last_polled_at, poll_deadline, created_by, created_at, updated_at) on public.consultation_requests to authenticated;
grant all on public.orgs, public.profiles, public.partner_accounts, public.memberships, public.org_invites, public.customer_records, public.customer_authorizations, public.provider_catalog, public.product_prices, public.wallet_accounts, public.consultation_requests, public.consultation_results, public.private_reports, public.wallet_reservations, public.wallet_ledger, public.reconciliation_cases, public.audit_events, public.integration_settings to service_role;

alter table public.orgs enable row level security;
alter table public.profiles enable row level security;
alter table public.partner_accounts enable row level security;
alter table public.memberships enable row level security;
alter table public.org_invites enable row level security;
alter table public.customer_records enable row level security;
alter table public.customer_authorizations enable row level security;
alter table public.provider_catalog enable row level security;
alter table public.product_prices enable row level security;
alter table public.wallet_accounts enable row level security;
alter table public.consultation_requests enable row level security;
alter table public.consultation_results enable row level security;
alter table public.private_reports enable row level security;
alter table public.wallet_reservations enable row level security;
alter table public.wallet_ledger enable row level security;
alter table public.reconciliation_cases enable row level security;
alter table public.audit_events enable row level security;
alter table public.integration_settings enable row level security;

create policy "membros leem org" on public.orgs for select to authenticated using (id in (select org_id from public.user_org_roles()));
create policy "perfil próprio ou admin" on public.profiles for select to authenticated using (id = (select auth.uid()) or id in (select m.user_id from public.memberships m where m.org_id in (select public.staff_org_ids(array['admin']::public.app_role[]))));
create policy "parceiros visíveis" on public.partner_accounts for select to authenticated using (org_id in (select public.staff_org_ids(array['admin','financeiro','operador']::public.app_role[])) or id in (select public.user_partner_ids()));
create policy "vínculo próprio ou admin" on public.memberships for select to authenticated using (user_id = (select auth.uid()) or org_id in (select public.staff_org_ids(array['admin']::public.app_role[])));
create policy "convites admin" on public.org_invites for select to authenticated using (org_id in (select public.staff_org_ids(array['admin']::public.app_role[])));
create policy "clientes por papel" on public.customer_records for select to authenticated using (
  org_id in (select public.staff_org_ids(array['admin']::public.app_role[]))
  or partner_account_id in (select public.user_partner_ids())
  or (org_id in (select public.staff_org_ids(array['operador']::public.app_role[])) and exists (select 1 from public.customer_authorizations a where a.customer_id = customer_records.id and a.revoked_at is null and (a.expires_at is null or a.expires_at > now())))
);
create policy "autorizações por papel" on public.customer_authorizations for select to authenticated using (
  org_id in (select public.staff_org_ids(array['admin','operador']::public.app_role[]))
  or customer_id in (select c.id from public.customer_records c where c.partner_account_id in (select public.user_partner_ids()))
);
create policy "catálogo para membros" on public.provider_catalog for select to authenticated using (exists (select 1 from public.user_org_roles()));
create policy "preços por papel" on public.product_prices for select to authenticated using (org_id in (select public.staff_org_ids(array['admin','financeiro','operador']::public.app_role[])) or partner_account_id in (select public.user_partner_ids()) or (partner_account_id is null and org_id in (select org_id from public.user_org_roles())));
create policy "carteiras por papel" on public.wallet_accounts for select to authenticated using (org_id in (select public.staff_org_ids(array['admin','financeiro']::public.app_role[])) or partner_account_id in (select public.user_partner_ids()));
create policy "consultas por papel" on public.consultation_requests for select to authenticated using (org_id in (select public.staff_org_ids(array['admin','financeiro']::public.app_role[])) or (org_id in (select public.staff_org_ids(array['operador']::public.app_role[])) and created_by = (select auth.uid())) or partner_account_id in (select public.user_partner_ids()));
create policy "resultados por papel" on public.consultation_results for select to authenticated using (org_id in (select public.staff_org_ids(array['admin']::public.app_role[])) or partner_account_id in (select public.user_partner_ids()) or request_id in (select r.id from public.consultation_requests r where r.created_by = (select auth.uid())));
create policy "reservas por papel" on public.wallet_reservations for select to authenticated using (wallet_id in (select w.id from public.wallet_accounts w));
create policy "razão por papel" on public.wallet_ledger for select to authenticated using (wallet_id in (select w.id from public.wallet_accounts w));
create policy "conciliação staff" on public.reconciliation_cases for select to authenticated using (org_id in (select public.staff_org_ids(array['admin','financeiro']::public.app_role[])));
create policy "auditoria admin" on public.audit_events for select to authenticated using (org_id in (select public.staff_org_ids(array['admin']::public.app_role[])));
create policy "config para staff" on public.integration_settings for select to authenticated using (org_id in (select public.staff_org_ids(array['admin','financeiro','operador']::public.app_role[])));

-- wallet RPCs (service_role only)
create or replace function public.wallet_reserve(_request_id uuid, _actor uuid) returns jsonb language plpgsql security definer set search_path = public as $$
declare r record; w record; existing record;
begin
  select * into r from consultation_requests where id = _request_id for update;
  if not found then raise exception 'consulta inexistente'; end if;
  select * into existing from wallet_reservations where request_id = _request_id;
  if found then return jsonb_build_object('ok', true, 'already', true); end if;
  select * into w from wallet_accounts where id = r.wallet_id for update;
  if not found then raise exception 'carteira inexistente'; end if;
  if w.environment <> r.environment then raise exception 'ambiente da carteira incompatível'; end if;
  if w.environment = 'production' then raise exception 'produção desabilitada'; end if;
  if w.balance_cents - w.reserved_cents < r.price_cents then return jsonb_build_object('ok', false, 'erro', 'saldo_insuficiente'); end if;
  update wallet_accounts set reserved_cents = reserved_cents + r.price_cents where id = w.id returning * into w;
  insert into wallet_reservations(wallet_id, request_id, amount_cents) values (w.id, _request_id, r.price_cents);
  insert into wallet_ledger(wallet_id, org_id, request_id, entry_type, amount_cents, balance_after, reserved_after, actor_id) values (w.id, r.org_id, _request_id, 'reserve', r.price_cents, w.balance_cents, w.reserved_cents, _actor);
  update consultation_requests set status = 'reserved', updated_at = now() where id = _request_id and status = 'draft';
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.wallet_close(_request_id uuid, _action text, _actor uuid) returns jsonb language plpgsql security definer set search_path = public as $$
declare res record; w record;
begin
  if _action not in ('settle','release') then raise exception 'ação inválida'; end if;
  select * into res from wallet_reservations where request_id = _request_id for update;
  if not found then return jsonb_build_object('ok', false, 'erro', 'sem_reserva'); end if;
  if res.status <> 'reserved' then return jsonb_build_object('ok', true, 'already', res.status); end if;
  select * into w from wallet_accounts where id = res.wallet_id for update;
  if _action = 'settle' then
    update wallet_accounts set balance_cents = balance_cents - res.amount_cents, reserved_cents = reserved_cents - res.amount_cents where id = w.id returning * into w;
    update wallet_reservations set status = 'settled', closed_at = now() where id = res.id;
  else
    update wallet_accounts set reserved_cents = reserved_cents - res.amount_cents where id = w.id returning * into w;
    update wallet_reservations set status = 'released', closed_at = now() where id = res.id;
  end if;
  insert into wallet_ledger(wallet_id, org_id, request_id, entry_type, amount_cents, balance_after, reserved_after, actor_id) values (w.id, w.org_id, _request_id, _action, res.amount_cents, w.balance_cents, w.reserved_cents, _actor);
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.wallet_credit_test(_wallet_id uuid, _amount bigint, _actor uuid, _note text) returns jsonb language plpgsql security definer set search_path = public as $$
declare w record;
begin
  if _amount <= 0 or _amount > 10000000 then raise exception 'valor inválido'; end if;
  select * into w from wallet_accounts where id = _wallet_id for update;
  if not found then raise exception 'carteira inexistente'; end if;
  if w.environment <> 'test' or not w.is_fictitious then raise exception 'crédito permitido apenas em carteira fictícia de teste'; end if;
  update wallet_accounts set balance_cents = balance_cents + _amount where id = w.id returning * into w;
  insert into wallet_ledger(wallet_id, org_id, entry_type, amount_cents, balance_after, reserved_after, actor_id, note) values (w.id, w.org_id, 'credit_test', _amount, w.balance_cents, w.reserved_cents, _actor, _note);
  return jsonb_build_object('ok', true, 'balance', w.balance_cents);
end $$;

revoke execute on function public.wallet_reserve(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.wallet_close(uuid, text, uuid) from public, anon, authenticated;
revoke execute on function public.wallet_credit_test(uuid, bigint, uuid, text) from public, anon, authenticated;
grant execute on function public.wallet_reserve(uuid, uuid) to service_role;
grant execute on function public.wallet_close(uuid, text, uuid) to service_role;
grant execute on function public.wallet_credit_test(uuid, bigint, uuid, text) to service_role;

-- profile on signup
create or replace function public.handle_new_user() returns trigger language plpgsql security definer set search_path = public as $$
begin insert into public.profiles(id, email, full_name) values (new.id, new.email, coalesce(new.raw_user_meta_data->>'full_name','')) on conflict do nothing; return new; end $$;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

-- seed: org and settings (no users, no fictitious-real data)
insert into public.orgs(name, slug) values ('TV Bancário', 'tvbancario');
insert into public.integration_settings(org_id) select id from public.orgs where slug = 'tvbancario';
insert into public.wallet_accounts(org_id, environment, is_fictitious) select id, 'test', true from public.orgs where slug = 'tvbancario';
