import { handleClinic, smsConfig, whatsappConfig, drainJobs, tick,
  googleCallback, googleCallbackPath, googleConfig } from "./lib/clinic.ts";
import { openStore } from "./backend/d1.mjs";
import { directoryCache } from "./backend/services.mjs";
import { observe, withDeadline } from "./backend/telemetry.mjs";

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

function deliverySettings(env, origin) {
  return {
    origin,
    VAPID_PUBLIC: env.VAPID_PUBLIC,
    VAPID_PRIVATE: env.VAPID_PRIVATE,
    RESEND_API_KEY: env.RESEND_API_KEY,
    RESEND_FROM: env.RESEND_FROM,
    whatsapp: whatsappConfig(env),
    sms: smsConfig(env),
  };
}

export default {
  async scheduled(_event, env) {
    const store = await openStore(env.DB);
    store.config = deliverySettings(env, env.OPD_ORIGIN);
    await tick(store);
    await Promise.all([drainJobs(store), store.clean(Math.floor(Date.now()/60000) - 1)]);
  },
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname === googleCallbackPath && request.method === "GET")
      return googleCallback();
    // Older bundles open an EventSource. A 204 tells them to stop reconnecting.
    if (url.pathname === "/events" && request.method === "GET")
      return new Response(null, { status: 204 });
    if (url.pathname !== "/api/clinic") return new Response(null, { status: 404 });
    if (request.method !== "POST")
      return new Response(null, { status: 405, headers: { Allow: "POST" } });
    const defer = task => ctx.waitUntil(task);
    return observe(env, defer, async (signal, activity) => {
      const origin = request.headers.get("Origin");
      if (origin && origin !== url.origin) return error(403, "Invalid origin.");
      if (!env.DB) return error(503, "Clinic database is not configured.");
      const client = request.headers.get("CF-Connecting-IP") || "local";
      if (env.API_LIMIT && !(await env.API_LIMIT.limit({ key: client })).success) {
        const limited = error(429, "Too many requests. Please wait a minute.");
        limited.headers.set("Retry-After", "60");
        return limited;
      }
      const store = withDeadline(await openStore(env.DB), signal, activity);
      store.client = client;
      store.defer = defer;
      store.cache = directoryCache(env, defer);
      store.config = {
        ...deliverySettings(env, url.origin),
        google: googleConfig(env),
        ownerOnly: true,
        setupConfigured: env.OPD_SETUP_KEY?.length >= 32,
        isOwner: isOwner(request, env.OPD_SETUP_KEY),
      };
      const response = await handleClinic(request, store);
      if (env.VERSION?.id) response.headers.set("X-OPD-Version", env.VERSION.id);
      return response;
    });
  },
};
