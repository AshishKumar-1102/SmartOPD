import { createInterface } from "node:readline";
import { p95 } from "../backend/telemetry.mjs";

// Read the structured log lines from all processes without retaining their
// request IDs or printing unrelated log messages.
const samples = [];
const threshold = Number(process.env.OPD_P95_MS || 1000);
let newSamples = 0;
function report() {
  if (!newSamples) return;
  const latency = p95(samples);
  console.log(JSON.stringify({
    event: "api_latency", samples: samples.length, p95Ms: latency,
    thresholdMs: threshold, alert: latency > threshold,
  }));
  newSamples = 0;
}
const timer = setInterval(report, 10000);
for await (const line of createInterface({ input: process.stdin })) {
  const start = line.indexOf('{"event":"clinic_api"');
  if (start < 0) continue;
  try {
    const { durationMs } = JSON.parse(line.slice(start));
    if (!Number.isFinite(durationMs) || durationMs < 0) continue;
    samples.push(durationMs);
    if (samples.length > 1000) samples.shift();
    newSamples++;
  } catch { /* Ignore incomplete lines. */ }
}
clearInterval(timer);
report();
