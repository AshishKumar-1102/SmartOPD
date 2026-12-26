import { providerFetch } from "../backend/services.mjs";

export const googleCallbackPath = "/api/oauth/google/callback";
export const webClientId = /^[0-9]{4,25}-[a-zA-Z0-9_-]{5,150}\.apps\.googleusercontent\.com$/;

export function googleConfig(env: Record<string, string | undefined>) {
  const client = env.GOOGLE_CLIENT_ID?.trim();
  const secret = env.GOOGLE_CLIENT_SECRET?.trim();
  const origin = env.GOOGLE_OAUTH_ORIGIN?.trim();
  // No override keeps the existing clinic Web client and Google Identity button.
  if (!client && !secret && !origin) return;
  if (!client || !webClientId.test(client)) return { client: "" };
  return { client, secret, origin };
}
type Config = NonNullable<ReturnType<typeof googleConfig>>;
export function redirectClient(config: Config | undefined, origin: string) {
  if (!config?.client || !config.secret || config.origin !== origin) return;
  const url = new URL(origin);
  if (url.protocol !== "https:" &&
      !(url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname))) return;
  return {
    client: config.client, secret: config.secret, redirect: origin + googleCallbackPath,
  };
}
type Redirect = NonNullable<ReturnType<typeof redirectClient>>;

export async function authorizeGoogle(
  cfg: Redirect, verifier: string, nonce: string, state: string,
) {
  const sha = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  const challenge = btoa(String.fromCharCode(...new Uint8Array(sha)))
    .replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.search = new URLSearchParams({
    client_id: cfg.client, redirect_uri: cfg.redirect, response_type: "code",
    scope: "openid email", prompt: "select_account", state, nonce,
    code_challenge: challenge, code_challenge_method: "S256",
  }).toString();
  return url.href;
}

export async function exchangeGoogle(cfg: Redirect, verifier: string, code: string) {
  const response = await providerFetch("google", "https://oauth2.googleapis.com/token", {
    // Workers supports manual mode. Any redirect fails response.ok below.
    method: "POST", redirect: "manual", signal: AbortSignal.timeout(4500),
    body: new URLSearchParams({
      client_id: cfg.client, client_secret: cfg.secret, redirect_uri: cfg.redirect,
      grant_type: "authorization_code", code_verifier: verifier, code,
    }),
  });
  if (!response.ok) throw Error("Google authorization failed");
  const { id_token } = await response.json() as { id_token?: string };
  if (!id_token) throw Error("Google ID token missing");
  return id_token;
}

// Finish from a same-origin document so the challenge and account cookies
// can stay SameSite=Strict. No query parameters are interpolated into HTML.
export function googleCallback() {
  return new Response(`<!doctype html><html lang="en"><head>
    <meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
    <title>Google sign-in · SmartOPD</title><link rel="stylesheet" href="/app.css">
    <script src="/google-callback.js" defer></script></head>
    <body><main class="container sign-in"><h1>SmartOPD</h1>
    <p id="result" role="status">Completing Google sign-in…</p>
    <a class="text" href="/">Return to SmartOPD</a></main></body></html>`, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "private, no-store",
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'self'; base-uri 'none'; object-src 'none'; frame-ancestors 'none'; form-action 'none'",
    },
  });
}
