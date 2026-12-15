import { createFileRoute } from "@tanstack/react-router";

// LIVE Stripe webhook (distinct from the sandbox one). The handler verifies the Stripe signature with the live secret,
// ignores everything that is not TV Consultas live (CRM events included) and returns no private data.
export const Route = createFileRoute("/api/public/stripe-live/webhook")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { receiveStripeLiveWebhook } = await import("@/lib/stripe-live.server");
        return receiveStripeLiveWebhook(request);
      },
    },
  },
});
