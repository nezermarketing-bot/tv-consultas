import { afterEach, describe, expect, it, vi } from "vitest";
import { createHmac, webcrypto } from "node:crypto";
import { checkoutUrl, validTopupAmount, verifyStripeTestSignature } from "@/lib/stripe-wallet-validation";
afterEach(()=>vi.unstubAllGlobals());
describe("Stripe sandbox",()=>{
 it("rejeita assinaturas falsas, corpo alterado e replay expirado",async()=>{
  vi.stubGlobal("crypto",webcrypto);
  const secret="whsec_fixture",raw='{"id":"evt_fixture"}',t="1796844000",now=Number(t)*1000;
  const sig=createHmac("sha256",secret).update(t+"."+raw).digest("hex"),header="t="+t+",v1="+sig;
  expect(await verifyStripeTestSignature(raw,header,secret,now)).toBe(true);
  expect(await verifyStripeTestSignature(raw+" ",header,secret,now)).toBe(false);
  expect(await verifyStripeTestSignature(raw,header,secret,now+301000)).toBe(false);
  expect(await verifyStripeTestSignature(raw,"t="+t+",v1="+"0".repeat(64),secret,now)).toBe(false);
 });
 it("aceita apenas checkout Stripe HTTPS exato e valores inteiros dentro do limite",()=>{
  expect(checkoutUrl("https://checkout.stripe.com/c/pay/cs_test_fixture")).toContain("checkout.stripe.com");
  for(const url of ["https://checkout.stripe.com.evil.example/a","https://checkout.stripe.com@evil.example/","http://checkout.stripe.com/","https://checkout.stripe.com:444/"])expect(()=>checkoutUrl(url)).toThrow();
  for(const n of [0,-1,999,1000001,1000.1,NaN,Infinity])expect(validTopupAmount(n)).toBe(false);
  expect(validTopupAmount(1000)).toBe(true);
 });
});
