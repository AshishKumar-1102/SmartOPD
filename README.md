# SmartOPD • Hospital Network

Book a token, follow your place in line, and manage an outpatient clinic queue. This is a college project demo. Use fictional patient details only.

## Run on Windows

1. Extract the entire ZIP. Keep the folder together.
2. Make sure Node.js 22.13 or later is installed. Node.js 24 is recommended. Check with `node -v`.
3. Double-click `START-SmartOPD.cmd`. Keep the terminal open during the demo.
4. Open [the role picker](http://127.0.0.1:5000/) if the browser does not open automatically.
5. Choose **Administration**. Set a name, email and password of at least eight characters. Enter the six CAPTCHA digits and select **Create administrator**. Sign in separately with that email, password and a new CAPTCHA. Keep your password private.
6. Press Ctrl+C in the terminal when you finish.

The app is prebuilt. Local queue management and email/password sign-in work offline without installing packages. Google sign-in requires internet access. On Windows, macOS or Linux, you can also start it from the extracted project folder with `node server.mjs`. Some Node releases print an experimental SQLite warning at startup.

## Deploy to Cloudflare Workers

Use Node.js 22.19 or newer for Wrangler. Run the following from the repository root. The desktop server remains local. Cloudflare serves `public/` and routes `POST /api/clinic` to `worker.mjs` on the same origin. Uploading only `public/` leaves the API missing and causes a 404.

```sh
npm ci
npm run build
npm test
npm run test:worker
npm run test:browser
npx wrangler login
npm run deploy
```

- This checkout targets the existing `smartopd` Worker and its `smartopd-db` D1 database. Keep the `DB` binding and database ID in `wrangler.jsonc` to retain visits and accounts. For a **separate installation**, change the Worker name and replace the D1 entry with `{ "binding": "DB" }` before deployment. [Wrangler can provision a fresh D1 database](https://developers.cloudflare.com/workers/wrangler/configuration/#automatic-provisioning). The first API request creates the tables and starter queues.
- For Git-based Workers Builds, use the repository root. Use `npm run deploy` to run the build and release checks together. The checked release command expects an existing Worker with a single active version. Use `npm run build && npx wrangler deploy` for the first deployment of a separate installation.
- The browser test uses installed Chrome. Set `CHROME_CHANNEL=msedge` to run it in Edge. The Worker and browser tests use temporary local databases. Use `npm run deploy -- --dry-run` to check the bundle without publishing.
- For a local Cloudflare preview, use `npm run dev:worker`. It uses a separate local D1 database under `.wrangler/`. The Worker tests use temporary storage. The desktop server still uses `data/clinic.sqlite`.
- To check the deployed service, open **Patient**. The hospital directory should load and the browser Network panel should show a 200 JSON response to `POST /api/clinic`. Opening that API address directly uses GET and returns 405.

### First hosted administrator

Open **Administration** and enter the site owner setup key along with your new account details and CAPTCHA. If this checkout has a private `.dev.vars` file with `OPD_SETUP_KEY`, use only the value after the equals sign. Keep that file out of Git, shared ZIPs and screenshots. Sign in separately after creating the account. The key cannot replace an existing administrator or reset a password.

On a fresh installation the first administrator is locked until the owner sets the [Worker secret](https://developers.cloudflare.com/workers/configuration/secrets/) `OPD_SETUP_KEY`. Generate a private value with `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`, save it in a password manager and paste it at the prompt for `npx wrangler secret put OPD_SETUP_KEY`. For local preview, set `OPD_SETUP_KEY=your-private-value` in `.dev.vars`. The key must contain at least 32 characters. After setup, you can remove the Worker secret with `npx wrangler secret delete OPD_SETUP_KEY` and delete its local copy.

## Four portals

SmartOPD opens on **Choose your role**. Private tracking codes, clinic QR codes, TV and notification links open the matching view directly.

Only one role can be signed in per browser profile, including across tabs. Sign out before opening another portal. A direct link to another portal offers a sign-out button. The anonymous **Queue display** stays available. To demonstrate Doctor and Staff at the same time, use separate browser profiles. The first time you use this version, sign in again because it replaces the old role-specific session cookies. Anonymous patient bookings keep their existing device cookie.

- **Patient** requires no login. Search or select a hospital, choose a doctor, then enter a name, a 10-digit Indian mobile number, age in years (0 to 120) and gender. Choose **Book token** for routine visits or **Book emergency token** to request priority. This demo cannot summon an ambulance. Never wait for a token during an emergency.
- **Staff** manages walk-ins, check-ins, fees and queues at the hospital assigned by the administrator. Existing staff accounts default to City Care Polyclinic.
- **Doctor** can consult on the assigned queue. The roster includes names, age, gender, priority and clinical documents. It omits phone numbers and private tracking codes.
- **Administration** manages access, listings, all hospital queues, analytics and logs. **Patient records** shows current visits, attachments, fees and summaries. **Saved summaries** covers retained visits across hospitals. Only the assigned doctor writes clinical summaries. Passwords and sign-in secrets stay private.

### Administration

The desktop and Cloudflare installations have separate administrators. Use the audio or refresh control if needed. Each CAPTCHA belongs to its tab and expires after three minutes or one attempt. Refreshing a CAPTCHA replaces only that code. Administrator sessions are limited to 30 minutes. Refreshing the tab or leaving this portal requires signing in again.

To upgrade an earlier local installation, stop the server first. Back up its entire private data folder and copy it into the extracted SmartOPD folder before starting. An existing staff administrator signs in under **Administration** using their previous credentials. If the earlier administrator had only a password, enter it with the email to attach. Previous administrator sessions and Google access are revoked.

1. A staff member or doctor registers in their own portal with name, email and password. The account remains pending until approval. The eye button shows or hides only the password next to it. Each password starts hidden.
2. Under **Administration → Registrations**, verify each applicant's identity and email directly. Assign the correct hospital to staff or the correct doctor queue to a doctor. Choose **Approve** or **Decline**. No email is sent. Declined applicants can register again.
3. Alternatively, use **Add member** to create and approve an account with an initial password. Share it privately. Ask the recipient to change it in **Account settings** after signing in.
4. The approved member chooses their role, then **Already registered? Sign in**. Use **Remove** and confirm to revoke an account and its active sessions.
5. To add a hospital, use **Hospital queues → Add doctor or hospital** and type a new hospital name with its first doctor. For an existing hospital choose its name. A listing and an account are independent. **Unlist doctor** stops new bookings while keeping current visits. Removing a login leaves the queue available for a replacement.
6. Use **Back** to return one step. Leaving a signed-in staff, doctor or administration portal with the app’s Back button signs you out. Sign out of every team account before leaving a shared computer.

## Google sign-in

Approved doctors and staff sign in with their email and password once. In **Account settings**, connect the Google account with the same email. On later visits, select **Already registered? Sign in → Continue with Google**. Each portal requires its own link. Administration always requires a password and CAPTCHA.

### Fix Google error 400 `origin_mismatch`

The default button uses Google Identity Services. Both portals on the hosted site share one OAuth 2.0 Web client. Google checks the address against its own settings. Publishing code to GitHub cannot update those settings.

1. Open [Google Auth Platform → Clients](https://console.cloud.google.com/auth/clients?project=smartopd-518406) as the project owner. Choose the **Web application** client beginning with `578421588599-e55a`. For a custom deployment, check the client ID under **Administration → Registrations → Google settings**.
2. Under **Authorized JavaScript origins**, add `https://smartopd.ashishkumarone8.workers.dev` and save. Keep existing entries. Omit the trailing slash and portal fragments such as `#doctor` and `#staff`. For another host or local port, use **Copy address** in the administrator's Google settings to get its exact origin. See [Google's setup guide](https://developers.google.com/identity/gsi/web/guides/get-google-api-clientid).
3. Allow the change to propagate, reopen the portal and try again. Email and password sign-in remains available.

To use your own Web client, open **Administration → Registrations → Google settings** and enter only its public client ID. An empty value disables the button. Setting `GOOGLE_CLIENT_ID` on the server overrides that field. The default button requires no client secret.

### Optional OAuth 2.0 authorization code flow

For full-page sign-in, register `https://smartopd.ashishkumarone8.workers.dev/api/oauth/google/callback` under **Authorized redirect URIs** on the Web client. On a different host, replace just the origin. Configure these settings together on the Worker or Node server.

| Server setting | Value |
| --- | --- |
| `GOOGLE_CLIENT_ID` | Public Web application client ID |
| `GOOGLE_CLIENT_SECRET` | Matching secret in Cloudflare Worker secrets or the server environment. Keep it out of Git, browser code and the administration form. |
| `GOOGLE_OAUTH_ORIGIN` | Exact HTTPS origin, e.g. `https://smartopd.ashishkumarone8.workers.dev`. Local testing also supports HTTP on localhost and 127.0.0.1 with the port. |

The redirect flow activates for Doctor and Staff on the configured origin. It uses a short-lived browser cookie, state, a nonce and PKCE. The server exchanges the code and verifies Google's signature, issuer, audience, expiry, nonce and verified email. Google sign-in never approves a new team member. Register the JavaScript origin for any site still using the default button.

Email/password accounts use the email as a login name. The app does not send verification or reset emails. The local database and hosted site have separate accounts and visits.

## Clinic workflows

Use only fictional data and trusted sample files. This is a demonstration. Never depend on a browser alert for urgent care.

### Patient

Choose **Join now** for the live queue, or use **Visit date** and **Preferred time slot** on the same booking form. This demo offers one-hour windows every day from 9 AM to 5 PM IST, up to 14 days ahead. Each doctor accepts one scheduled booking per window. The booking button and server close that slot when it fills or starts. Cancelling before the start frees the slot. If two requests arrive together, only the first committed booking succeeds. Join now, emergency requests and walk-ins enter the live queue without reserving a slot.

A scheduled token appears in **My tokens** and the assigned team's **Scheduled visits**. For a 10–11 AM booking, the token joins the live queue at 10 AM and expires at 11 AM IST if still waiting, skipped, missed or called without confirmation. A queue pause does not extend the slot. A confirmed consultation or an onward service can finish normally. Expired tokens cannot be checked in or re-queued. Book a new token if needed. Daily rollover and resets preserve reservations that have yet to start.

1. Book in a private browser. The **My tokens** page uses a private browser cookie to retrieve bookings and history for up to 90 days from the last booking. Save your private tracking code. Anyone with it can track, hold, acknowledge or cancel that visit. The code cannot unlock reports or history.
2. Use **Install app** in the footer. If there is no browser prompt, use Install from your browser menu or Share → Add to Home Screen on iPhone. Launch the installed app and choose **Enable alerts**. Accept the browser permission. Use the same device and browser throughout a visit.
3. Turn on **Queue sound** on the booking form, ticket or **My tokens** to hear three high beeps when exactly two patients are ahead, including the current consultation. Allow notifications when prompted. The custom tone plays while the page is active. The app counts actual queue positions, including priority changes, cancellations and scheduled arrivals.
   Check for **Lock screen alerts on**. The phone can then use its system notification sound even with the screen off or the tab closed. Enable notification sounds and lock screen visibility for the app or browser. Silent mode, Focus, connectivity and battery settings can affect alerts. On iPhone, install and launch from the Home Screen before booking. **Page alerts only** means background delivery is unavailable. Tap **Enable alerts** for phone notifications without the in-page tone. The bell button controls phone alerts independently. Each ticket uses its latest subscribed device.
4. Choose **Hold my spot** once to let the next two waiting patients go first. Two patients must be behind you. Priority tokens cannot be placed on hold. After a call use **I’m here** to acknowledge it.
5. After booking, open **Medical reports → Upload report** on your token or use **My tokens → Medical reports** on the original booking device. Send up to three sample PDF, JPG or PNG files of 4 MB each before or during the consultation. The booking browser, assigned doctor and administrator can access them. Cancellation removes attachments. Scheduled files follow the token into the live queue and expire when that queue resets or the visit day ends. The demo checks file signatures and sizes and has no malware scanner. Never submit real patient documents.
6. Open **My tokens → Visit history** to view, download or print saved summaries. Up to 200 recent summaries per browser survive daily resets. Choose **Clear visits from this browser** to remove access without cancelling a token. Download summaries first. Clearing cookies also loses access to reports and history.

### Reception

- **Entrance QR** produces a printable poster for the selected consulting room. Use the hosted version for phones. A local address on your laptop points to that same laptop. **Scan token** uses the camera or a pasted tracking code. A check-in after the call also confirms arrival.
- Open the ticket icon on a row to assign priority, correct details, record the fee or share a private tracking link. The **Emergency review** alert lists requests across rooms. Open one and choose a priority to confirm or change it. Confirmed emergencies go first, then patient emergency requests, then other priorities. Senior citizen and pregnancy priorities keep their relative order. The current consultation is never interrupted. Only team screens show the clinical priority reason. A patient sees their own request while it awaits review.
- Select Cash, UPI or Pending and enter a whole-rupee amount. Print a receipt for a confirmed payment or a statement for Pending. This is a record only. No payment gateway is involved. WhatsApp, SMS and email buttons prepare a draft for the operator. Confirm the recipient before sending. These manual controls are separate from the optional WhatsApp reminder.
- **Service queues** lists Blood Test, ECG, X-Ray and Pharmacy within the selected doctor’s queue. Call and finish each patient in order. The original token stays with them.
- **Daily analytics** excludes demonstration visits and counts wait from queue entry to first call. The hourly chart includes visits booked today for another date. Resetting a queue clears its daily figures. Staff and administrators can search **Audit log** by operator, queue, token or action. It records bookings, cancellations, automatic expiry, emergency requests and priority decisions. Staff see their own hospital. Each queue retains up to 2,000 events and carries the latest 1,000 through a reset or day change.

### Doctor

- Expand **Review reports before arrival** to see patients with attachments in your waiting list and upcoming appointments. Check the name, visit date and token number. Choose a file to preview an image, open a PDF or download a copy.
- **Visit details** shows attachments and priority before calling. Select the 15-minute break or 20-minute delay to adjust patient estimates and the TV banner. Tap the selected control again to clear the delay. Updates reach open clients on the next refresh.
- Each new call waits two minutes by default, recalls twice, then moves to Missed after one further interval. Set the interval to 1–30 minutes. Confirm arrival or save the summary to stop it. Pause suspends the timer. Use **Re-queue** to restore a missed token to the end. The sample consultation already on screen has no deadline until a new call or recall.
- The desktop server checks timers every five seconds. The hosted Worker runs a minute timer. Both also apply due changes before serving queue data or processing a queue action. The patient, doctor, staff, administration and TV screens share the same queue status and order. Separate devices can take until the next five-second poll to show a change.
- Open **Reports, prescription & routing**. Save diagnosis, medicines, dosage, notes and follow-up date before finishing. Download the PDF or print it. To send the same token onward select the destination and **Finish & route**.

### SMS to the booking number

Patients can opt in under **Mobile number** when booking online. SmartOPD sends a booking confirmation and one reminder when the queue first reaches three or two patients ahead, including anyone currently being seen. A patient who books with two or three ahead receives one combined message. Scheduled bookings receive confirmation at booking time and become eligible for a reminder when they join the line.

The SMS checkbox appears only when the server has a Twilio SMS sender and an explicit budget. Web Push works independently through **Enable alerts** on the booking device. A phone number alone cannot receive Web Push.

1. Set up an SMS-capable Twilio sender for delivery to Indian mobile numbers. Check the [India messaging guidelines](https://www.twilio.com/en-us/guidelines/in/sms) and [SMS rates](https://www.twilio.com/en-us/sms/pricing/in) for your account before enabling delivery.
2. Set the four values below as secrets on the `smartopd` Cloudflare Worker, or environment variables for the desktop server. Keep credentials out of Git, browser code and chat.
3. Use a consenting test number. Check the [Twilio message log](https://console.twilio.com/us1/monitor/logs/sms) for delivery status. The app confirms the booking even if a provider rejects a message.

| Server setting | Value |
| --- | --- |
| `TWILIO_ACCOUNT_SID` | Twilio account SID starting with AC |
| `TWILIO_AUTH_TOKEN` | Private account authentication token |
| `TWILIO_SMS_FROM` | SMS-capable sender number with + and country code |
| `TWILIO_SMS_DAILY_LIMIT` | Maximum attempts across the installation per UTC day. Zero or missing disables SMS. |

Each number is limited to four SMS attempts per UTC day. The checkbox starts unchecked. Editing the number clears consent. Changing the number at reception revokes further texts for that booking. Walk-ins and old bookings without consent receive no texts. Messages contain the token number and, when relevant, the scheduled time or queue position. They omit patient names, medical details and private tracking links. The sender accepts only the saved booking number. This demo relies on self-confirmation of number ownership. Use verified recipients before opening paid messaging to the public.

### Optional WhatsApp reminder

WhatsApp is **off by default** and has its own consent and daily limit. The sound, on-screen and Web Push alerts work independently, even if the patient has no WhatsApp account or delivery fails.

To enable WhatsApp later, connect an approved Twilio WhatsApp sender and [approved utility template](https://www.twilio.com/docs/content/send-templates-created-with-the-content-template-builder). Use one variable for the token number, for example `SmartOPD token #{{1}} has 2 patients ahead. Please get ready.` The message omits the patient's name, medical details and private tracking link. Provider fees can apply.

Set these five values as Cloudflare Worker secrets, or server environment variables for the desktop server. Keep them out of Git and the frontend.

| Setting | Value |
| --- | --- |
| `TWILIO_ACCOUNT_SID` | Twilio account SID starting with AC |
| `TWILIO_AUTH_TOKEN` | Private account authentication token |
| `TWILIO_WHATSAPP_FROM` | Approved sender number in international format with + and country code |
| `TWILIO_WHATSAPP_CONTENT_SID` | Approved template SID starting with HX |
| `TWILIO_WHATSAPP_DAILY_LIMIT` | Positive integer cap on attempts per UTC day. Omit or set to 0 to disable. |

Once configured, the patient booking form offers an unchecked consent box for one message to the same Indian mobile number entered for that visit. Changing that number clears consent. Walk-ins and previous bookings are excluded. [Twilio checks WhatsApp availability during sending](https://www.twilio.com/docs/whatsapp/best-practices-and-faqs). The checkbox is self-confirmation and does not verify phone ownership. Use consenting test recipients only. Add phone verification and abuse controls before enabling paid sends for unrestricted public bookings.

### Optional automatic email

An email sender is not included. A dedicated free Resend account with a verified sender is needed. Do not enable paid overages. Keep credentials in local environment settings. Set RESEND_API_KEY and RESEND_FROM to the sending key and the verified address. For the hosted site use the same two names as server-side secrets, then deploy. Never put the key into frontend files or the ZIP.

In the local edition, set those variables before starting the server. Email opt-in only applies to surviving Google-verified patient sessions from the previous version. New patient bookings use browser alerts or the reception sharing options. The server limits attempts to 90 per UTC day and 2,600 per calendar month. Provider limits still apply. Tests use mocked delivery endpoints and never send to patients.

The first local start creates private Web Push keys in data/push.json. Keep these keys and the local reports folder private. The local server must be running to send alerts. The hosted service uses separate VAPID_PRIVATE and VAPID_PUBLIC Worker secrets. Keep the private backup in `.env.webpush.json` out of Git and shared copies. Retain the same key pair on future deployments so existing subscriptions keep working.

## A short demonstration

- Choose **Patient**. Choose a hospital and doctor, then book with sample details. Fill in all four fields. Try a separate emergency booking and review the priority in Staff.
- Copy the private code. Choose **Queue sound** and allow notifications. Verify **Lock screen alerts on** for background push. The browser stores preferences and receipt keys on the current device. Anyone with the code can track the visit and cancel a waiting or skipped token.
- Open the same address in a second tab. In **Staff portal**, choose the same doctor. Use **Finish & call next** to complete the active visit and call the first waiting patient. Use **Finish** to end the last visit. The patient tab shows the new position. Stop when your token is first on the waiting list. Look for **You’re next in line**. Call once more to see **It’s your turn** and the room number. Both notices work on the page without browser permission. Queue notifications omit patient names and clinical details. Background timers can be delayed by the device. Web Push can work when the tab is closed on supported devices.
- Use **Walk-in** to issue a receipt at the desk. Print it or copy its code. In another browser on this computer, open **My tokens** and choose **Use tracking code**.
- **Skip** removes a waiting or called patient from the line. **Skipped** lets you put them back at the end. **Pause** stops new bookings and new calls. **Queue display** opens a separate board showing only token numbers and doctor details.
- In **Administration → Hospital queues**, **Settings** changes a doctor's room, consultation length and early alert threshold. **Add doctor or hospital** creates an independent queue. **Reset queue** permanently clears today's visits for that doctor after you type the queue code.
- Click **Sign out** when done. Use the patient portal only on a private device.

The starter doctors have fictional visits on first launch. Clear them with **Reset queue** for each doctor if you want an empty demonstration. Numbering restarts at #001 if the day has no remaining reservations. The queue rolls over on the first request after midnight India time. The estimate counts a full consultation for each patient ahead, including the one currently being seen. It is approximate.

## Development

Open this folder in VS Code. Run the following commands in a terminal only if you want to edit or rebuild the source.

```sh
npm ci
npm run dev
```

Save a file and refresh the browser to see changes. Stop the dev process before creating a release with `npm run build`. On Windows with PowerShell script restrictions, use `npm.cmd` in place of `npm`. Run `npm test` without installing dependencies to test the shipped backend. After editing the source, run `npm run build` before rerunning tests. Google tests use a local test key and simulated Google response. No live Google account is accessed.

| File | Purpose |
| --- | --- |
| app/page.tsx | Navigation, requests, language, tab updates, sound and token recovery |
| app/Patient.tsx | Dashboard, patient queue, booking and visits |
| app/Care.tsx, app/Documents.tsx and app/Operations.tsx | Patient tools, clinical forms, PDFs, QR scanning, fees and analytics |
| lib/delivery.ts | Encrypted Web Push and optional Resend delivery |
| app/Access.tsx | Role picker, team access, Google account linking and doctor controls |
| app/Directory.tsx | Patient hospital search and doctor selection |
| app/Administration.tsx | Administrator sign-in, registrations, records and retained summaries |
| lib/captcha.ts and lib/spoken.ts | Single-use CAPTCHA images and spoken digits |
| app/Alerts.tsx, public/alerts.js and lib/turn.ts | Queue position detection, permission controls and notification handling |
| app/Staff.tsx | Staff operations and waiting-room board |
| app/controls.tsx | Forms, scheduled visits, Back navigation, dialogs and token printing |
| app/Artwork.tsx and app/globals.css | Vector illustrations, transitions and responsive styling |
| lib/schedule.ts | Booking horizon, time windows, capacity and date formatting in India time |
| lib/clinic.ts | Shared queue transitions, validation, receipts, sessions and role permissions |
| backend/sqlite.mjs and backend/schema.sql | Local SQLite storage with revision checks |
| worker.mjs and wrangler.jsonc | Cloudflare Worker, API routing, assets and D1 binding |
| backend/d1.mjs | Hosted storage, atomic revision checks and private report files |
| server.mjs | Local Node.js HTTP service, static files and update events |
| build.mjs | Builds the browser bundle and backend/clinic.mjs from the source |
| tests | Clinic, desktop SQLite and Cloudflare Worker integration tests |

## What changed from the uploaded project

The React patient, doctor, staff and administration flows now share one server and one URL. The old mixed-case imports, parent project dependency, browser PIN, public patient list and separate API URL were removed. The server checks the staff password, enforces queue state and guards against duplicate bookings and simultaneous staff actions. Each receipt has its own private code. Resetting a queue invalidates old codes even when a number is reused.

The desktop edition uses built-in SQLite and server-sent change events with periodic refresh. The hosted edition uses D1 and five-second polling with browser tab synchronization. It stores private sample reports in 1 MiB parts to fit [D1 row limits](https://developers.cloudflare.com/d1/platform/limits/). Uploads have a 128 MiB total storage budget to leave space for queue data. Both editions share the same React screens and queue logic. They use separate databases and passwords. The old MongoDB database was never copied or modified.

## Performance and operations

### What runs by default

- PDF generation and QR scanning load on demand. Keep `public/chunks/` with the matching `public/app.js` and `backend/password.mjs` with the desktop release. The desktop server negotiates Brotli for static text assets. [Cloudflare handles HTTP content encoding at the edge](https://developers.cloudflare.com/workers/runtime-apis/fetch/).
- Search waits 250 ms after typing. The browser requests compact queue updates and fetches audit events and administrator records separately. Both support `offset`, `limit` (1–100), and `query`. Records also support `hospital`. Staff audit access follows the assigned hospital. Saved summaries page through five booking histories. Live queue order stays complete for calling tokens and calculating positions.
- Large JPEG and PNG reports get a separate WebP preview when the browser can produce a smaller image within the upload budget. Open the original for detail. The original file is unchanged. The two files have the same access checks, backup and cleanup rules. Only fictional demo reports belong here.
- New passwords use Argon2id with a unique salt, 19 MiB of memory, two passes and one lane, following [OWASP password storage guidance](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html). A successful password login upgrades the previous PBKDF2 hash. The desktop uses a dedicated thread. Check register, login and password change on the target Worker plan before rollout. WebAssembly hashing can exceed the [Workers Free CPU allowance](https://developers.cloudflare.com/workers/platform/limits/). Local tests do not reproduce account CPU enforcement.
- The server checks roles, queue assignments, hospital membership and report ownership. Session cookies use HttpOnly and SameSite Strict. Secure applies on the hosted service, with an exception for the desktop HTTP loopback address. Keep provider credentials and the owner setup key out of browser code, Git, release files and logs.
- The hosted [rate limiter](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/) allows 600 API requests per minute per client IP at each Cloudflare location. The desktop has a per-process loopback ceiling of 600. Shared database counters allow 30 account or CAPTCHA actions and 180 other non-poll requests per minute per client. Clients behind one router may share these limits. Account lockouts still apply.
- Queue changes and report uploads accept an `Idempotency-Key` of 16–100 letters, digits, underscores or hyphens. Retry with the same request bytes and key. A conflicting reuse returns 409. The latest 128 receipts per queue store digests. Replays return current authorized state. Bookings also have their own private token keys. Account and CAPTCHA actions are outside this retry mechanism.

### Scaling and jobs

Cloudflare routes requests to Worker instances backed by the same D1 database. Sessions, rate counters, revision checks, idempotency receipts and notification jobs survive instance changes. The desktop defaults to one server. Run `npm run start:cluster` for round-robin distribution across two processes on the same computer. `OPD_WORKERS` accepts 2–8. One process runs timers and backup maintenance. Keep SQLite and reports on one local disk. Writes to the same queue still serialize and the demo limits below still apply.

Queue changes create notification jobs in the same transaction. The Worker starts processing through `waitUntil`, with a minute cron sweep. The desktop also checks every ten seconds. Consumers load visits in batches and atomically claim work before sending. Jobs over a minute old expire. Delivery is best effort. A crash after the claim or an ambiguous provider failure can lose an alert. Automatic retries after a send could duplicate a paid message, so keep the live queue visible. Three consecutive network, server or throttling failures open a local provider circuit for 30 seconds.

### Optional server integrations

Set these values through Worker secrets or the Node process environment. The local Wrangler preview reads `.dev.vars`. The desktop launcher uses the process environment. Neither integration needs to be enabled for bookings.

| Server setting | Purpose |
| --- | --- |
| `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` | HTTPS Redis REST endpoint and token. Only anonymous public directory data is cached. Keys include the origin, date and queue revisions. Entries expire after at most five seconds. Redis errors fall back to the database. |
| `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT`, optional `OTEL_TOKEN` | Full HTTPS [OpenTelemetry HTTP/JSON traces URL](https://opentelemetry.io/docs/specs/otlp/) ending in `/v1/traces`, with optional bearer authentication. Sends route, method, status, timing and random trace identifiers. |
| `OPD_ORIGIN` | HTTPS origin for release probes if Wrangler does not print a workers.dev URL. Set this on the deployment runner for a custom domain. |
| `OPD_DATA_DIR` | Optional private desktop data folder, outside the public web directory. Defaults to `data/`. |

### Monitoring, backups and releases

To investigate a rejected booking or cancellation, find the response's `X-Request-Id` in the browser Network panel and match it to `traceId` in the desktop terminal or Workers Logs. The `clinic_api` entry includes the flow (booking, walk-in, cancellation, emergency or priority review), outcome, HTTP status and, where available, a reason such as `slot_taken`, `slot_closed`, `token_expired` or `not_cancellable`. These request logs omit patient details and private codes. The portal audit log records committed changes only.

API handlers have a ten-second deadline. The browser allows 12 seconds for ordinary calls and 30 seconds for reports. After a timeout, refresh to confirm the outcome before repeating a change. A write already in progress may have committed.

Each `clinic_api` JSON log line includes a request ID (`traceId`), HTTP status, `durationMs` and the instance p95 over up to 256 calls. The response includes `X-Request-Id` and `Server-Timing`. For a combined desktop view use `node cluster.mjs | node scripts/latency.mjs`. The monitor reports p95 over the latest 1,000 input samples every ten seconds and flags values above `OPD_P95_MS` (default 1,000). In Workers Logs calculate the 95th percentile of `durationMs` across `clinic_api` events for the desired time window. Averaging instance percentiles gives an inaccurate aggregate.

Desktop backup checks run at startup (after one minute on first installation) and hourly while running. One snapshot per UTC day is retained for the latest seven backup dates in `data/backups/`. Each includes a checked SQLite backup, referenced reports and previews, and private `push.json`. These are sensitive local copies on the same disk. Keep a protected off-device copy for disk failure. To test recovery, stop the desktop server, copy one snapshot into a fresh private folder, set `OPD_DATA_DIR` to that folder and start the server. Restoring a snapshot can revive old accounts and sessions. Review access before use.

Hosted recovery relies on [D1 Time Travel](https://developers.cloudflare.com/d1/reference/time-travel/) for production D1 databases. Verify the available recovery window with `npx wrangler d1 time-travel info smartopd-db`. This does not include Worker secrets.

`npm run deploy` records the previous Worker version and checks the new version header, home page, script, chunks and a public clinic read. After four failed checks it rolls the Worker back if the failed release is still active. A newer deployment or traffic split stops the rollback. The release command leaves D1 untouched. Older releases predating Argon2id cannot verify upgraded accounts. Keep a compatible version available and verify authentication separately.

## Demo boundaries

- Local access is restricted to this computer. The app serves only the allowlisted web assets. Do not expose the local HTTP server to the internet.
- The local database is in `data/clinic.sqlite`. Keep the whole data folder private and out of Git and ZIP files. A fresh extraction into a new folder creates a separate demo. There is no email or SMS password reset.
- Passwords are salted and hashed. The demo allows up to 300 accounts in total. Team sessions last up to six hours and administrator sessions up to 30 minutes. Public queue responses exclude patient names, private codes and phone numbers. Mobile numbers are optional contact fields for staff. Automatic WhatsApp messaging requires explicit server configuration and patient opt-in.
- This project is for demonstration with synthetic data. A real clinic would need further access controls, monitoring, retention policies, security and privacy review, and institution-specific testing.
- The demo supports up to 500 daily visits per doctor. Changed queue state is saved atomically per doctor. Staff must review any conflict before retrying. The website does not automatically simulate patient movement.
- Third-party notices for the bundled packages are in licenses/ and public/. The fonts are Inter and Lora. Lucide supplies the icons.
