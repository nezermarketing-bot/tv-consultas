import { createPartnerHubAdapter, resolveApiKey } from "./partnerhub.server";
import type { Environment, ProviderAdapter } from "./types";

export function getAdapter(provider: string, env: Environment): ProviderAdapter {
  if (provider !== "partnerhub") throw new Error("Fornecedor não suportado");
  return createPartnerHubAdapter(resolveApiKey(env));
}

export function keyStatus(): { test: "configurada" | "ausente" | "invalida"; production: "desabilitada" } {
  const k = process.env["PARTNER_HUB_TEST_API_KEY"];
  return { test: !k ? "ausente" : k.startsWith("phk_teste_") ? "configurada" : "invalida", production: "desabilitada" };
}
