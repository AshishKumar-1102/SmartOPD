import { handleClinic, whatsappConfig } from "./lib/clinic.ts";
import { openStore } from "./backend/d1.mjs";

function error(status, message) {
  return Response.json(
    { error: message },
    { status, headers: { "Cache-Control": "private, no-store" } },
  );
}

function isOwner(request, secret) {
  const key = request.headers.get("X-OPD-Setup-Key");
  if (!secret || !key || secret.length < 32) return false;
  const encoder = new TextEncoder();
  const expected = encoder.encode(secret);
  const supplied = encoder.encode(key);
  return (
    expected.length === supplied.length &&
    crypto.subtle.timingSafeEqual(expected, supplied)
  );
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    // Older bundles open an EventSource. A 204 tells them to stop reconnecting.
    if (url.pathname === "/events" && request.method === "GET")
      return new Response(null, { status: 204 });
    if (url.pathname !== "/api/clinic") return new Response(null, { status: 404 });
    if (request.method !== "POST")
      return new Response(null, { status: 405, headers: { Allow: "POST" } });
    const origin = request.headers.get("Origin");
    if (origin && origin !== url.origin) return error(403, "Invalid origin.");

    if (!env.DB) {
      console.error("Missing SmartOPD D1 binding DB.");
      return error(503, "Clinic database is not configured.");
    }
    try {
      const store = await openStore(env.DB);
      store.config = {
        origin: url.origin,
        ownerOnly: true,
        setupConfigured: env.OPD_SETUP_KEY?.length >= 32,
        isOwner: isOwner(request, env.OPD_SETUP_KEY),
        VAPID_PUBLIC: env.VAPID_PUBLIC,
        VAPID_PRIVATE: env.VAPID_PRIVATE,
        RESEND_API_KEY: env.RESEND_API_KEY,
        RESEND_FROM: env.RESEND_FROM,
        whatsapp: whatsappConfig(env),
      };
      return await handleClinic(request, store);
    } catch {
      console.error("SmartOPD could not initialize the clinic service.");
      return error(503, "Clinic data is temporarily unavailable. Please try again.");
    }
  },
};
