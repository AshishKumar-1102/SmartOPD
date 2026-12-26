// Breaker state is an expendable local optimization. Authorization, job claims
// and queue revisions always come from shared storage.
const breakers = new Map();
export async function protectedCall(service, run) {
  let state = breakers.get(service);
  if (!state) {
    state = { failures: 0, until: 0, probing: false };
    breakers.set(service, state);
  }
  if (state.until > Date.now() || state.probing) throw Error("Circuit open");
  if (state.until) state.probing = true;
  try {
    const result = await run();
    state.failures = state.until = 0;
    return result;
  } catch (error) {
    if (++state.failures >= 3) {
      state.until = Date.now() + 30000;
      console.warn(JSON.stringify({ event: "circuit_open", service }));
    }
    throw error;
  } finally {
    state.probing = false;
  }
}

export function providerFetch(service, url, init) {
  return protectedCall(service, async () => {
    const response = await fetch(url, init);
    if (response.status === 429 || response.status >= 500)
      throw Error("Provider unavailable");
    return response;
  });
}

// Upstash-compatible Redis REST API. Never send a cookie, tracking key,
// request body, account, visit or authentication response to this service.
export function directoryCache(env, defer) {
  const url = env.UPSTASH_REDIS_REST_URL, token = env.UPSTASH_REDIS_REST_TOKEN;
  if (!url?.startsWith("https://") || !token) return;
  const command = args => protectedCall("redis", async () => {
    const response = await fetch(url, {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(350),
      headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
      body: JSON.stringify(args),
    });
    if (!response.ok) throw Error("Redis unavailable");
    const { result, error } = await response.json();
    if (error) throw Error("Redis error");
    return result;
  });
  return {
    async get(key) {
      try {
        const entry = JSON.parse(await command(["GET", key]));
        if (entry?.expires > Date.now() && Array.isArray(entry.doctors))
          return entry.doctors;
      } catch { /* A cache miss must never block the clinic. */ }
    },
    put(key, doctors, expires) {
      defer(command(["SET", key, JSON.stringify({ doctors, expires }), "EX", 5])
        .catch(() => {}));
    },
  };
}
