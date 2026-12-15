# TV Consultas — runbook de go-live (Fase 1)

Estado atual: **vendas live fechadas**. Este documento descreve o que existe, o que falta e a ordem segura de abertura.
Nada aqui autoriza cobrança real, consulta paga ou alteração no CRM.

## 1. Como o modo live é separado do sandbox

| Tema | Sandbox (inalterado) | Live |
| --- | --- | --- |
| Tabelas | `wallet_accounts`, `wallet_ledger`, `wallet_topups`, `retail_orders` … | `tv_live_wallets`, `tv_live_ledger`, `tv_live_payments`, `tv_live_usages`, `tv_live_retail_orders`, `tv_live_stripe_events` |
| Ambiente | `test`, carteira fictícia | coluna `environment = 'production'` fixa por CHECK e imutável por trigger |
| Sessão Stripe | `cs_test_…` | `cs_live_…` (CHECK no banco e validação no servidor) |
| Escopo no metadata | `tv_consultas_test`, `tv_consultas_retail_test` | `tv_consultas_live` |
| Webhook | `/api/stripe-wallet/webhook` | `/api/public/stripe-live/webhook` |
| Segredos | `TV_CONSULTAS_STRIPE_TEST_*` | `TV_CONSULTAS_STRIPE_LIVE_KEY`, `TV_CONSULTAS_STRIPE_LIVE_WEBHOOK_SECRET` |
| Preços | `product_prices`, `retail_product_prices` | `tv_live_products` (custo, preço varejo, preço parceiro) |

Não existe função que converta crédito de teste em saldo live, nem saque ou transferência de saldo live.

## 2. Travas (todas precisam estar abertas ao mesmo tempo)

1. Seis confirmações em **Go-live → Confirmações obrigatórias** (com evidência, só admin, auditadas):
   elegibilidade Stripe, revenda Partner Hub, revisão LGPD, credenciais, homologação controlada e
   **execução live do fornecedor** — esta última é bloqueada no banco nesta versão (`tv_live_fulfilment_not_deployed`).
2. Parada de emergência desligada e canal (varejo/parceiros) ligado.
3. Produto homologado (piloto real concluído, sem piloto em revisão), com custo e preço ≥ custo.
4. No servidor: chave Stripe live válida, segredo do webhook live (diferente do de teste), chave comercial do fornecedor,
   e-mail configurado e `TV_CONSULTAS_LIVE_SALES_ENABLED=true`.

Retirar qualquer confirmação liga a parada de emergência e desliga os canais.

## 3. Configuração posterior (não executada nesta etapa)

Salvar em **Project Settings → Secrets** (nunca em chat, código ou navegador):

- `TV_CONSULTAS_STRIPE_LIVE_KEY` — preferir chave restrita (`rk_live_…`) com: Checkout Sessions (escrita),
  PaymentIntents (leitura), Charges (leitura), Account (leitura).
- `TV_CONSULTAS_STRIPE_LIVE_WEBHOOK_SECRET` — `whsec_…` do endpoint novo abaixo.
- `TV_CONSULTAS_LIVE_SALES_ENABLED` — `true` somente no dia da abertura.
- `PARTNER_HUB_PROD_API_KEY` — já usada pelo piloto real.

Webhook live a cadastrar na Stripe (conta `acct_1UJBBU8WmzGYCEla`), **como endpoint novo, sem editar o do CRM**:

```
https://consultas.tvbancario.com.br/api/public/stripe-live/webhook
```

Eventos: `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`,
`checkout.session.expired`, `charge.refunded`, `charge.dispute.created`, `charge.dispute.funds_withdrawn`.

Como a conta é a mesma do CRM, o endpoint receberá eventos do CRM: eles são respondidos com 200 e ignorados
(sem escopo `tv_consultas_live` nada é consultado nem gravado; em estornos/disputas só o escopo do pagamento é lido).

## 4. Respostas do webhook live

| Código | Significado | Ação |
| --- | --- | --- |
| 200 `ignored:*` | Evento que não é TV Consultas live | Nenhuma |
| 200 `paid` / `expired` / `refunded` / `disputed` / `review` / `duplicate` | Processado uma única vez | Conferir revisão quando `review`/`disputed` |
| 401 | Assinatura inválida | Conferir segredo do endpoint |
| 422 | Evento nosso com valor, moeda, conta ou ids divergentes | Revisão financeira manual; não reprocessar às cegas |
| 503 | Falha transitória | A Stripe reenvia; o banco é idempotente |

## 5. Estorno, disputa e conciliação

- O valor usado é sempre o **acumulado** informado pela API da Stripe, nunca o do corpo do evento.
- Recarga de parceiro: debita o saldo disponível; o que não couber vira **déficit** e a carteira fica suspensa.
  Disputa sempre suspende a carteira, mesmo coberta.
- Varejo: qualquer reversão tira o pedido do fluxo e bloqueia o relatório.
- Reversão antes da confirmação ou pagamento após expirar: fica em revisão, nunca credita sozinho.
- Reabrir carteira suspensa ou regularizar déficit: **não há função automática**; é decisão do financeiro (pendente de tela).

## 6. Varejo e LGPD

- O pedido guarda preço e custo no momento da compra, base declarada (titular ou representante autorizado) e a versão dos termos aceitos.
- Nenhuma consulta ao fornecedor antes do pagamento confirmado **e** da verificação do titular/representante (admin, com referência, sem CPF).
- CPF e resultado nunca vão para metadata da Stripe, logs, auditoria ou e-mail.
- Termos e política: `docs/legal/*-rascunho.md` — rascunhos para revisão humana.

## 7. Fornecedor

- D6: piloto real concluído → pode ser marcado como homologado.
- Rating: piloto (protocolo 443 no fornecedor) em revisão → bloqueado; **não repetir** a consulta até a conciliação.
- O piloto real continua restrito ao admin e não é uma venda.

## 8. O que ainda NÃO existe (precisa ser construído antes de abrir)

1. Execução live dos pedidos de varejo pagos (fila, consulta com a chave comercial, checagem de saldo/capacidade do fornecedor, relatório privado, e-mail).
2. Consulta live de parceiros ligada à reserva pré-paga (`tv_live_reserve` / `tv_live_usage_close` já existem e estão testadas).
3. Telas live para parceiros (recarga, extrato) e para o varejo (compra real, aceite dos termos), e a fila de verificação do titular.
4. Tela financeira de conciliação live (revisões, disputas, déficit, reembolso iniciado pelo escritório).
5. Homologação real controlada de ponta a ponta.

## 9. Parada de emergência

**Go-live → Parada de emergência**: bloqueia novas recargas, pedidos e reservas na hora. Pagamentos já iniciados continuam
sendo confirmados, expirados ou estornados pelo webhook.
