import { providerFetch } from "./services.mjs";

const durations = [];
export function p95(values) {
  return values.length ? [...values].sort((a,b) => a-b)[Math.ceil(values.length * 0.95) - 1] : 0;
}
const randomId = () => crypto.randomUUID().replaceAll("-", "");

// OTLP/HTTP JSON with an explicit allowlist. Never export URLs with queries,
// request headers, bodies, exception messages, clinic names or identifiers.
async function exportTrace(env, entry) {
  const endpoint = env.OTEL_EXPORTER_OTLP_TRACES_ENDPOINT;
  if (!endpoint?.startsWith("https://")) return;
  const headers = { "Content-Type": "application/json" };
  if (env.OTEL_TOKEN) headers.Authorization = "Bearer " + env.OTEL_TOKEN;
  const span = {
    traceId: entry.traceId, spanId: randomId().slice(0, 16),
    name: "POST /api/clinic", kind: 2,
    startTimeUnixNano: entry.started + "000000",
    endTimeUnixNano: (entry.started + entry.durationMs) + "000000",
    attributes: [
      { key: "http.route", value: { stringValue: "/api/clinic" } },
      { key: "http.request.method", value: { stringValue: "POST" } },
      { key: "http.response.status_code", value: { intValue: String(entry.status) } },
    ],
    status: { code: entry.status >= 500 ? 2 : 0 },
  };
  const response = await providerFetch("otel", endpoint, {
    method: "POST", headers, redirect: "error", signal: AbortSignal.timeout(1500),
    body: JSON.stringify({ resourceSpans: [{
      resource: { attributes: [{ key: "service.name", value: { stringValue: "smartopd" } }] },
      scopeSpans: [{ scope: { name: "smartopd.api" }, spans: [span] }],
    }] }),
  });
  if (!response.ok) throw Error("Trace export rejected");
}

export async function observe(env, defer, run, timeoutMs = 10000) {
  const started = Date.now(), traceId = randomId();
  const activity = {};
  const abort = new AbortController();
  let timer, response;
  try {
    response = await Promise.race([
      run(abort.signal, activity),
      new Promise(resolve => {
        timer = setTimeout(() => {
          abort.abort();
          resolve(Response.json({ error: "Clinic timed out. Refresh to confirm your changes." }, { status: 504 }));
        }, timeoutMs);
      }),
    ]);
  } catch {
    response = Response.json({ error: "Clinic temporarily unavailable." }, { status: 503 });
  } finally {
    clearTimeout(timer);
  }
  const durationMs = Math.max(0, Date.now() - started);
  durations.push(durationMs);
  if (durations.length > 256) durations.shift();
  const entry = { event: "clinic_api", started, traceId, status: response.status,
    durationMs, instanceP95Ms: p95(durations), samples: durations.length };
  if (activity.flow) {
    entry.flow = activity.flow;
    entry.outcome = response.ok ? "success" : response.status >= 500 ? "error" : "rejected";
    entry.reason = activity.reason;
  }
  console.log(JSON.stringify(entry));
  response.headers.set("X-Request-Id", traceId);
  response.headers.set("Cache-Control", "private, no-store");
  response.headers.set("X-Content-Type-Options", "nosniff");
  response.headers.set("Server-Timing", "clinic;dur=" + durationMs);
  if (env.OTEL_EXPORTER_OTLP_TRACES_ENDPOINT)
    defer(exportTrace(env, entry).catch(() => console.warn('{"event":"trace_export_failed"}')));
  return response;
}

export function withDeadline(store, signal, activity) {
  return {
    ...store,
    activity,
    commit(...args) {
      signal.throwIfAborted();
      return store.commit(...args);
    },
  };
}
