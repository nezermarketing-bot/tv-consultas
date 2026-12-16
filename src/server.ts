import "./lib/error-capture";

import { consumeLastCapturedError } from "./lib/error-capture";
import { renderErrorPage } from "./lib/error-page";
import { restrictProductionFraming } from "./lib/frame-policy";

type ServerEntry = {
  fetch: (request: Request, env: unknown, ctx: unknown) => Promise<Response> | Response;
};

let serverEntryPromise: Promise<ServerEntry> | undefined;

async function getServerEntry(): Promise<ServerEntry> {
  if (!serverEntryPromise) {
    serverEntryPromise = import("@tanstack/react-start/server-entry").then(
      (m) => (m.default ?? m) as ServerEntry,
    );
  }
  return serverEntryPromise;
}

// h3 swallows in-handler throws into a normal 500 Response with body
// {"unhandled":true,"message":"HTTPError"} — try/catch alone never fires for those.
async function normalizeCatastrophicSsrResponse(response: Response): Promise<Response> {
  if (response.status < 500) return response;
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) return response;

  const body = await response.clone().text();
  if (!isH3SwallowedErrorBody(body)) return response;

  console.error(consumeLastCapturedError() ?? new Error(`h3 swallowed SSR error: ${body}`));
  return new Response(renderErrorPage(), {
    status: 500,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}

function isH3SwallowedErrorBody(body: string): boolean {
  try {
    const payload = JSON.parse(body) as { unhandled?: unknown; message?: unknown };
    return payload.unhandled === true && payload.message === "HTTPError";
  } catch {
    return false;
  }
}

// Hosting compresses every response at the edge. Never compress a body (gzip, brotli,
// CompressionStream) or set content-encoding here or in a server route: the body gets encoded
// twice and renders garbled.
export default {
  async fetch(request: Request, env: unknown, ctx: unknown) {
    try {
      if(new URL(request.url).pathname==="/api/stripe-wallet/webhook"){
        const {receiveStripeTestWebhook}=await import("./lib/stripe-wallet.server");
        return receiveStripeTestWebhook(request);
      }
      const officePath=new URL(request.url).pathname;
      if(officePath==="/api/crm-office/start"||officePath==="/api/crm-office/status"||officePath==="/api/crm-office/progress"){
        const {receiveOfficeOperation}=await import("./lib/crm-office-execution.server");
        return receiveOfficeOperation(request,officePath.endsWith("/start")?"start":officePath.endsWith("/status")?"status":"progress");
      }
      if(officePath==="/api/crm-office/recharge-create"||officePath==="/api/crm-office/recharge-status"){
        const {receiveOfficeRecharge}=await import("./lib/crm-office-recharge.server");
        return receiveOfficeRecharge(request,officePath.endsWith("-create")?"create":"status");
      }
      if(new URL(request.url).pathname==="/api/crm-office/history"){const {receiveOfficeHistory}=await import("./lib/crm-office-history.server");return receiveOfficeHistory(request);}
      if(new URL(request.url).pathname==="/api/crm-office/overview"){const {receiveOfficeOverview}=await import("./lib/crm-office-overview.server");return receiveOfficeOverview(request);}
      if(new URL(request.url).pathname==="/api/crm-sso/exchange"){const {exchangeCrmAssertion}=await import("./lib/crm-sso.server");return exchangeCrmAssertion(request);}
      if(new URL(request.url).pathname==="/api/retail/worker"){const {runRetailWorker}=await import("./lib/retail-worker.server");return runRetailWorker(request);}
      const handler = await getServerEntry();
      const response = await handler.fetch(request, env, ctx);
      return restrictProductionFraming(request, await normalizeCatastrophicSsrResponse(response));
    } catch (error) {
      console.error(error);
      return restrictProductionFraming(request, new Response(renderErrorPage(), {
        status: 500,
        headers: { "content-type": "text/html; charset=utf-8" },
      }));
    }
  },
};
