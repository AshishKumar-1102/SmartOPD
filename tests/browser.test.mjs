import test from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { unstable_startWorker as startWorker } from "wrangler";

test("Mobile booking, search, WebP preview and full report", async t => {
  const worker = await startWorker({
    config: "wrangler.jsonc", sendMetrics: false, envFiles: [],
    dev: { persist: false, watch: false, inspector: false, remote: false,
      server: { hostname: "127.0.0.1", port: 0 }, logLevel: "error" },
  });
  t.after(() => worker.dispose());
  const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || "chrome" });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 360, height: 800 } });
  page.setDefaultTimeout(8000);
  const errors = [], requests = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("request", req => requests.push(req.url()));
  const fits = async () => {
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      "Horizontal overflow at " + page.url());
  };
  const url = (await worker.url).origin;
  await page.goto(url);
  await fits();
  await page.locator(".choose-patient").click();
  const search = page.getByLabel("Search directory");
  await search.fill("no-match-here");
  await page.getByRole("heading", { name: "No matching listings" }).waitFor();
  await page.getByText("Clear search", { exact: true }).click();
  await fits();
  await page.getByRole("button", { name: /City Care Polyclinic/ }).click();
  await page.getByRole("button", { name: /Verma/ }).click();
  await page.locator("input[name=name]").fill("Demo Browser");
  await page.locator("input[name=phone]").fill("9876543210");
  await page.locator("input[name=age]").fill("24");
  await page.locator("select[name=gender]").selectOption("Other");
  await fits();
  await page.locator("button[value=regular]").click();
  await page.getByRole("heading", { name: "Your token" }).waitFor();
  const png = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 1600;
    canvas.height = 1600;
    const ctx = canvas.getContext("2d");
    const fill = ctx.createLinearGradient(0, 0, 1600, 1600);
    fill.addColorStop(0, "#008844");
    fill.addColorStop(1, "#ff0011");
    ctx.fillStyle = fill;
    ctx.fillRect(0, 0, 1600, 1600);
    return canvas.toDataURL().split(",")[1];
  });
  const original = Buffer.from(png, "base64");
  assert.ok(original.length > 65536);
  await page.locator('input[type="file"]').setInputFiles({
    name: "sample.png", mimeType: "image/png", buffer: original,
  });
  await page.getByRole("button", { name: /View sample.png/ }).click();
  await page.locator(".report-preview img").scrollIntoViewIfNeeded();
  await page.waitForFunction(() => document.querySelector(".report-preview img")?.naturalWidth === 960);
  await page.getByText(/Load original/).click();
  await page.waitForFunction(() => document.querySelector(".report-preview img")?.naturalWidth === 1600);
  await fits();
  await page.goto(url + "/#tokens");
  await page.reload();
  await page.getByText("Demo Browser", { exact: false }).first().waitFor();
  await fits();
  await page.setViewportSize({ width: 1280, height: 800 });
  await fits();
  assert.equal(requests.some(u => /\/chunks\/(jsQR|es)-/.test(u)), false);
  // Simulate a conflicting staff change without creating an administrator.
  // This fixture exists only in this browser page. The Worker tests separately
  // exercise authorization and optimistic concurrency against the real API.
  const current = await (await page.request.post(url + "/api/clinic", {
    headers: { "X-OPD": "1" }, data: { action: "read", portal: "display" },
  })).json();
  let rejectChange;
  const pending = new Promise(resolve => { rejectChange = resolve; });
  await page.route("**/api/clinic", async route => {
    const body = route.request().postDataJSON();
    if (body.action === "pause") {
      await pending;
      return route.fulfill({ status: 409, json: { error: "Queue changed" } });
    }
    if (body.action === "read" && body.portal === "staff")
      return route.fulfill({ json: { ...current, staff: true, portal: "staff",
        me: { name: "Demo Staff", role: "staff", hospital: current.doctors[0].hospital } } });
    return route.continue();
  });
  await page.goto(url + "/#staff");
  const pause = page.getByRole("button", { name: "Pause", exact: true });
  await pause.click();
  await page.getByRole("button", { name: "Resume", exact: true }).waitFor();
  rejectChange();
  await pause.waitFor();
  await page.getByText("Queue changed").first().waitFor();
  await fits();
  assert.deepEqual(errors, []);
});
