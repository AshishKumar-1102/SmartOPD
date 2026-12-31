import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:net";
import { chromium } from "playwright-core";
import { unstable_startWorker as startWorker } from "wrangler";

async function portalBrowser(t, port = 0, bindings = {}, outboundService) {
  const worker = await startWorker({
    config: "wrangler.jsonc", sendMetrics: false, envFiles: [], bindings,
    dev: { persist: false, watch: false, inspector: false, remote: false, outboundService,
      server: { hostname: "127.0.0.1", port }, logLevel: "error" },
  });
  t.after(() => worker.dispose());
  const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || "chrome" });
  t.after(() => browser.close());
  const context = await browser.newContext({ viewport: { width: 360, height: 800 } });
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  return { page, url: (await worker.url).origin };
}

test("Doctor and Staff show Google sign-in without setup instructions", async t => {
  const { page, url } = await portalBrowser(t);
  await page.route("https://accounts.google.com/gsi/client", route => route.fulfill({
    contentType: "application/javascript",
    body: `window.google = { accounts: { id: {
      initialize({client_id, nonce}) { window.init = {client_id, nonce} },
      renderButton(el) { el.textContent = "Google test button" }
    } } }`,
  }));
  const nonces = new Set();
  for (const role of ["doctor", "staff"]) {
    await page.goto(url + "/#" + role);
    await page.getByRole("button", { name: /Already registered/ }).click();
    await page.getByText("Google test button").waitFor();
    const init = await page.evaluate(() => window.init);
    assert.match(init.nonce, /^[a-f0-9]{64}$/);
    nonces.add(init.nonce);
    assert.match(init.client_id, /\.apps\.googleusercontent\.com$/);
    assert.doesNotMatch(await page.locator("body").textContent(),
      /Access blocked|For Google, sign in by email first|Authorized JavaScript origins/);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.goto("about:blank");
  }
  assert.equal(nonces.size, 2);
});

test("Google OAuth returns to the correct portal with strict cookies and clears the query", async t => {
  const socket = createServer();
  socket.listen(0, "127.0.0.1");
  await once(socket, "listening");
  const { port } = socket.address();
  await new Promise(done => socket.close(done));
  const exchanges = [];
  const { page, url } = await portalBrowser(t, port, {
    GOOGLE_CLIENT_ID: { type: "plain_text", value: "12345-testclient.apps.googleusercontent.com" },
    GOOGLE_CLIENT_SECRET: { type: "plain_text", value: "fixture-only" },
    GOOGLE_OAUTH_ORIGIN: { type: "plain_text", value: "http://127.0.0.1:" + port },
  }, async req => {
    if (req.url === "https://oauth2.googleapis.com/token")
      exchanges.push(new URLSearchParams(await req.text()).get("code"));
    return new Response(null, { status: 400 });
  });
  await page.route("https://accounts.google.com/o/oauth2/v2/auth**", route => {
    const params = new URL(route.request().url()).searchParams;
    const back = new URL(params.get("redirect_uri"));
    const state = params.get("state");
    back.searchParams.set("state", state);
    back.searchParams.set("code", "test-" + state.split(".")[0]);
    return route.fulfill({ status: 302, headers: { Location: back.href } });
  });
  for (const role of ["doctor", "staff"]) {
    await page.goto(url + "/#" + role);
    await page.getByRole("button", { name: /Already registered/ }).click();
    const callback = url + "/api/oauth/google/callback";
    assert.equal(await page.locator(".google-address, .google-help, .link-hint").count(), 0);
    await page.getByRole("button", { name: "Continue with Google" }).click();
    await page.getByText(/Google could not verify/).waitFor();
    assert.equal(page.url(), callback);
    assert.equal(await page.getByRole("link").getAttribute("href"), "/#" + role);
    await page.goto(callback + "?error=access_denied&state=" + role + ".google." + "a".repeat(32));
    await page.getByText(/cancelled or declined/).waitFor();
    assert.equal(page.url(), callback);
  }
  assert.deepEqual(exchanges, ["test-doctor", "test-staff"]);
});

test("Direct portal links show the sign-out prompt until the active browser session ends", async t => {
  const { page, url } = await portalBrowser(t);
  // Use the legacy account endpoint to create a real login in the temporary Worker.
  const response = await page.request.post(url + "/api/clinic", {
    headers: { "X-OPD": "1" },
    data: { action: "register", portal: "patient", email: "role-test@example.test",
      name: "Role Example", password: "test-browser-only" },
  });
  assert.equal((await response.json()).me.role, "patient");
  for (const portal of ["doctor", "admin", "staff"]) {
    await page.goto(url + "/#" + portal);
    await page.getByRole("heading", { name: "Patient is signed in" }).waitFor();
    assert.equal(await page.locator("input[type=password]").count(), 0);
  }
  await page.getByRole("button", { name: "Sign out of Patient" }).click();
  await page.getByRole("button", { name: /Already registered/ }).waitFor();
  assert.equal((await (await page.request.post(url + "/api/clinic", {
    headers: { "X-OPD": "1" }, data: { action: "read", portal: "patient" },
  })).json()).me, undefined);
});

test("A selected slot closes on the server clock between polls. Full slots and expired tokens cannot be used", async t => {
  const { page, url } = await portalBrowser(t);
  const current = await (await page.request.post(url + "/api/clinic", {
    headers: { "X-OPD": "1" }, data: { action: "read", portal: "patient" },
  })).json();
  const q = current.doctors[0];
  const start = Date.parse(q.date + "T10:00:00+05:30");
  for (const doctor of current.doctors) doctor.clock = start - 3000;
  q.fullSlots = [q.date + " 11:00"];
  const requests = [];
  await page.route("**/api/clinic", async route => {
    const body = route.request().postDataJSON();
    requests.push(body.action);
    await route.fulfill({ json: current });
  });
  // The device and the test server deliberately disagree about the time.
  await page.clock.install({ time: new Date("2030-01-01T00:00:00Z") });
  await page.clock.pauseAt(new Date("2030-01-01T00:00:10Z"));
  await page.goto(url + "/#join/" + q.code);
  const slot = page.locator("select[name=slot]");
  const regular = page.locator("button[value=regular]");
  await slot.waitFor();
  assert.equal(await slot.locator('option[value="09:00"]').isDisabled(), true);
  assert.equal(await slot.locator('option[value="11:00"]').isDisabled(), true);
  await slot.selectOption("10:00");
  assert.equal(await regular.isEnabled(), true);
  await page.clock.fastForward(3001);
  await page.getByText(/This time is no longer available/).waitFor();
  assert.equal(await regular.isDisabled(), true);
  assert.equal(await slot.locator('option[value="10:00"]').isDisabled(), true);
  assert.equal(await page.locator("button[value=emergency]").isEnabled(), true);
  await slot.selectOption("12:00");
  assert.equal(await regular.isEnabled(), true);
  current.tickets = [{ status: "expired", owned: true, code: q.code, key: "b".repeat(32),
    name: "Demo Expired", number: 29, time: start - 10000, slot: "10:00", visitDate: q.date }];
  await page.goto(url + "/#tokens");
  await page.getByText("Token expired", { exact: true }).waitFor();
  assert.equal(await page.getByRole("button", { name: "Track", exact: true }).count(), 0);
  assert.ok(requests.every(action => action === "read"));
});

test("Emergency confirmation and cancellation update both patient and TV tabs", async t => {
  const { page, url } = await portalBrowser(t);
  const display = await page.context().newPage();
  display.setDefaultTimeout(8000);
  await display.goto(url + "/#display/DOC101");
  await display.getByText("#025", { exact: true }).waitFor();
  await page.goto(url + "/#join/DOC101");
  await page.locator("input[name=name]").fill("Urgent Example");
  await page.locator("input[name=phone]").fill("9876543210");
  await page.locator("input[name=age]").fill("32");
  await page.locator("select[name=gender]").selectOption("Other");
  await page.locator("button[value=emergency]").click();
  await page.getByRole("button", { name: "Confirm emergency" }).click();
  await page.getByRole("heading", { name: "Your token" }).waitFor();
  await display.getByText("#029", { exact: true }).waitFor();
  const compare = async first => {
    assert.equal(await display.locator(".xl").textContent(), await page.locator(".big-number").textContent());
    const tv = await display.locator(".display .row b").allTextContents();
    assert.equal(tv[0], first);
    assert.deepEqual(await page.locator(".chips span").allTextContents(), tv.slice(0, 4));
    assert.doesNotMatch(await display.locator("body").textContent(), /Urgent Example|9876543210/);
  };
  await compare("#029");
  await page.getByRole("button", { name: "Cancel token", exact: true }).click();
  await page.getByRole("button", { name: "Yes, cancel token" }).click();
  await page.locator("button[value=regular]").waitFor();
  await display.getByText("#029", { exact: true }).waitFor({ state: "hidden" });
  await compare("#025");
});

test("Mobile booking, SMS consent, search, WebP preview and full report", async t => {
  const messages = [];
  const { page, url } = await portalBrowser(t, 0, {
    TWILIO_ACCOUNT_SID: { type: "plain_text", value: "AC" + "2".repeat(32) },
    TWILIO_AUTH_TOKEN: { type: "plain_text", value: "browser-test-only" },
    TWILIO_SMS_FROM: { type: "plain_text", value: "+14155550123" },
    TWILIO_SMS_DAILY_LIMIT: { type: "plain_text", value: "3" },
  }, async request => {
    if (new URL(request.url).hostname === "api.twilio.com")
      messages.push(new URLSearchParams(await request.text()));
    return new Response(null, { status: 201 });
  });
  const errors = [], requests = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("request", req => requests.push(req.url()));
  const fits = async () => {
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      "Horizontal overflow at " + page.url());
  };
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
  const sms = page.getByRole("checkbox", { name: /Send SMS/ });
  assert.equal(await sms.isChecked(), false);
  await page.locator("input[name=phone]").fill("9123456789");
  await sms.check();
  await page.locator("input[name=phone]").fill("9876543210");
  assert.equal(await sms.isChecked(), false);
  await sms.check();
  await page.locator("input[name=age]").fill("24");
  await page.locator("select[name=gender]").selectOption("Other");
  await fits();
  await page.locator("button[value=regular]").click();
  await page.getByRole("heading", { name: "Your token" }).waitFor();
  for (let i = 0; !messages.length && i < 100; i++) await new Promise(done => setTimeout(done, 20));
  assert.equal(messages.length, 1);
  assert.equal(messages[0].get("To"), "+919876543210");
  assert.match(messages[0].get("Body"), /^SmartOPD: Token #\d+ booked\./);
  assert.doesNotMatch(messages[0].get("Body"), /Demo Browser|Verma|9876543210/);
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
  // exercise authorization and concurrent writes against the real API.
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
  const sent = page.waitForRequest(req => req.url().endsWith("/api/clinic") &&
    req.postDataJSON()?.action === "pause");
  await pause.click();
  await sent;
  assert.equal(await pause.isDisabled(), true);
  assert.equal(await page.getByRole("button", { name: "Resume", exact: true }).count(), 0);
  rejectChange();
  await pause.waitFor();
  await page.getByText("Queue changed").first().waitFor();
  await fits();
  assert.deepEqual(errors, []);
});
