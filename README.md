# TV Consultas

Central de consultas cadastrais e financeiras do ecossistema TV Bancário (destino futuro: `consultas.tvbancario.com.br`).
Projeto independente — não altera nem chama o CRM NEZER JURIS.

**Estado: somente sandbox.** Produção é bloqueada no banco (`integration_settings` CHECK) e no código (`resolveApiKey`).

## Stack
TanStack Start (React 19, TypeScript), Tailwind v4 + shadcn, Lovable Cloud (Postgres, Auth, Storage).

## Arquitetura
- `src/lib/providers/types.ts` — contrato multi-fornecedor.
- `src/lib/providers/partnerhub.server.ts` — adapter server-only: base fixa `https://partnerhubsolucoes.com.br/api/v1`, Bearer em toda chamada, timeout 42 s, `redirect: manual`, IDs validados, links de resposta ignorados, POST sem retry, GET/PDF com retry limitado e Retry-After, PDF validado (MIME, `%PDF-`, ≤10 MB). Campo `dados` bruto é descartado.
- `src/lib/consultation-state.ts` — máquina de estados (`draft → reserved → submitted → processing → success|no_records|failed`, mais `ambiguous` e `reconciliation_required`).
- `src/lib/consultation-engine.ts` — orquestração testável: 201/202 aplicam resultado; 400/401/402/404/429 liberam reserva; 409 → conciliação; timeout/rede/5xx → ambíguo, reserva mantida, nunca reenvia.
- `src/lib/*.functions.ts` — server functions; org/papel/parceiro sempre inferidos da sessão (`memberships`).
- `src/lib/authz.ts` — regras de acesso por papel (espelhadas no RLS).
- Carteira: RPCs `wallet_reserve`, `wallet_close`, `wallet_credit_test` (somente `service_role`), lock de linha, saldo ≥ 0, unique por (consulta, tipo) no livro-razão imutável.
- PDFs no bucket privado `private-reports`, entregues por URL assinada de 60 s após checagem de acesso.

## Papéis
admin (tudo, inclusive custo), financeiro (carteiras, conciliação, sem relatório), operador (clientes com autorização ativa e próprias consultas), parceiro (só os próprios clientes, consultas e carteira). Acesso apenas por convite (`org_invites`) com e-mail confirmado; primeiro admin via secret `BOOTSTRAP_ADMIN_EMAIL`.

## Sandbox
Só os documentos de teste do fornecedor podem ser cadastrados/consultados: 529.982.247-25 (nada consta), 111.444.777-35 (falhou), 390.533.447-05 (processa ~40 s), 123.456.789-09 (concluída fictícia — escolha local, confirmar com o fornecedor). Carteiras de teste são fictícias.

## Configuração
1. Project Settings → Secrets: `PARTNER_HUB_TEST_API_KEY` (prefixo `phk_teste_`) e `BOOTSTRAP_ADMIN_EMAIL`. Não configure `PARTNER_HUB_PROD_API_KEY`.
2. Crie a conta com o e-mail de bootstrap, confirme e entre → vira admin.
3. Catálogo → Sincronizar; defina preços de sandbox; Carteira → crédito fictício.
4. Clientes → cadastre um fixture com autorização; Nova consulta.

GitHub: Settings → GitHub. Domínio: só após homologação (Settings → Domains).

## Integração CRM (futura, NÃO implementada)
Contrato previsto: autenticação servidor-a-servidor (token por escopo), webhooks assinados (HMAC) e idempotentes (event id único), escopos `wallet:read`, `wallet:debit`, mapeamento org/parceiro ↔ conta CRM. Até existir, uso real permanece bloqueado (fail closed).

## Testes
`bunx vitest run` — documentos, e-mail, máquina de estados, engine (201/202/409/429/timeout/5xx/nada_consta/falhou/dupla confirmação), adapter com fetch **mock** (segredo ausente, produção, redirect, timeout, retry, PDF 409/bytes), isolamento por papel.

## Checklist de QA
- [ ] Sem login: `/dashboard` redireciona para `/auth`; API REST não retorna dados.
- [ ] Conta sem convite vê "Aguardando liberação".
- [ ] Parceiro A não vê clientes/consultas/carteira do parceiro B.
- [ ] Financeiro não vê relatório; só admin vê custo.
- [ ] Documento real é recusado no sandbox.
- [ ] Sem chave: consulta é recusada antes de reservar.
- [ ] Clique duplo em confirmar não gera duas cobranças.
- [ ] 390.533.447-05 fica "Processando" e conclui via polling; recarregar a página retoma.
- [ ] 111.444.777-35 falha e libera a reserva; 529.982.247-25 nada consta e liquida.
- [ ] Reconsulta em 24 h pede nova confirmação.
- [ ] PDF abre por link temporário; antes de pronto mostra aviso.
- [ ] Auditoria registra visualizações e PDF.
- [ ] Mobile: menu lateral abre/fecha.

## Pendente
Testes de RLS com usuários reais no banco, solicitação do titular (LGPD), integração CRM, recargas reais, produção, publicação/DNS.

## Gestão comercial do catálogo
- Admin → Catálogo: busca/filtros, edição de nome comercial/descrição/categoria/ícone/destaque, visibilidade por canal (interno, parceiro, varejo), desativar/reativar (bloqueia novos pedidos em todos os canais), arquivar/restaurar (reversível) e exclusão comercial permanente (digitar EXCLUIR; não apaga dados técnicos, preços, histórico ou D6 e não volta com a sincronização). Ordem por arrastar/soltar ou botões subir/descer, salva de forma transacional; prévia fiel por canal.
- Sem personalização, o catálogo segue a prioridade padrão (D6, diagnósticos, SPC/Serasa…), desempate por nome e id.
- Bloqueio no banco (`tv_catalog_order_guard`) só para novas consultas/pedidos; retentativas idempotentes e processamentos em andamento seguem normalmente.
- Teste de banco: `scripts/db-catalog-presentation-test.sql` (rodado no CI junto das migrations na ordem de `scripts/migration-order.txt`).

## Modo live (Fase 1 — vendas fechadas)
Estrutura live separada do sandbox (`tv_live_*`, `src/lib/stripe-live*.ts`, `src/lib/live*.ts`, tela **Go-live**). As vendas reais continuam bloqueadas por confirmações obrigatórias, parada de emergência e chaves no servidor. Webhook live: `/api/public/stripe-live/webhook`. O que existe, o que falta e a ordem de abertura estão em `docs/go-live/runbook.md`; termos e privacidade em `docs/legal/` são rascunhos para revisão humana.
