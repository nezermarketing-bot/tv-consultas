<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `get_connector_setup_url` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->

## TV Consultas rules
- All writes go through server functions using the admin client after `requireActor` + `authz.ts` checks; the browser role only has SELECT (RLS mirrors authz). Why: org/role must come from the session, never client params.
- Provider adapters live in `src/lib/providers/*.server.ts`; URLs only from the fixed base; POST is never retried. Why: the API has no idempotency key.
- Wallet money moves only via `wallet_reserve`/`wallet_close`/`wallet_credit_test` RPCs (service_role). Why: row locks and once-only ledger entries.
- Production stays blocked (DB CHECK + `resolveApiKey`) until a formal go-live. Why: owner requirement.
- Pure logic (documents, state machine, engine, authz) stays framework-free and covered in `src/test/`.
- Commercial catalog (name, copy, icon allowlist, featured, per-channel visibility, sales switch, archive, permanent tombstone, order) lives only in `catalog_presentations`; never edit `provider_catalog.nome`/slug or `product_name`. Why: D6/rating reports and history use canonical names; sync must not overwrite or resurrect.
- Channel rules are in `src/lib/catalog-presentation.ts` (pure, shared by `listCatalog`, retail and the admin preview) and mirrored by DB trigger `tv_catalog_order_guard` on INSERT of `consultation_requests`/`retail_orders`. Why: one source for UI order/preview; DB blocks slug/API bypass without touching in-flight work.
- `listCatalog` is the channel view (no costs); admin management uses `listCatalogAdmin`. Catalog writes go only via `tv_catalog_presentation_apply`/`tv_catalog_reorder` RPCs (admin check, lock, audit).
- CI applies migrations in `scripts/migration-order.txt` order; add every new migration file there. Why: the platform tool numbers from its journal, so prefixes do not reflect application order.
- Live mode lives only in `tv_live_*` tables/RPCs (`environment='production'` fixed by CHECK, scope immutable by trigger) and in `stripe-live*.ts`/`live*.ts`; never add live rows, session ids or branches to sandbox tables, RPCs or modules, and never convert test credit. Why: balances, orders and prices of the two environments must be unmixable by construction.
- Live sales are fail-closed: `tv_live_can_sell` (six gates, kill switch, channel, homologated product with cost/price) AND `liveChannelOpen` (live secrets + `TV_CONSULTAS_LIVE_SALES_ENABLED`) must both pass before any charge or reservation; lifting the `live_fulfilment` gate needs a migration shipped with the fulfilment code. Why: owner go-live gates.
- The live Stripe account is shared with the CRM: only objects whose metadata scope is `tv_consultas_live` are processed or stored, state always comes from Stripe's API (never the event body), and metadata carries opaque ids only. The live webhook is the file route `/api/public/stripe-live/webhook`; do not touch the CRM webhook.
- Live money moves only via `tv_live_pay_*`, `tv_live_reserve` and `tv_live_usage_close`; there is no withdrawal/transfer RPC and none may be added. Refunds use Stripe's cumulative amount; uncovered amounts become wallet deficit and freeze it.
