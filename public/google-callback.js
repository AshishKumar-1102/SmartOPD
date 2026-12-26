// Clear the temporary code from browser history before making any API calls.
(async () => {
  const params = new URLSearchParams(location.search);
  history.replaceState(null, "", location.pathname);
  const state = params.get("state") || "";
  const match = /^(staff|doctor)\.(google|link-google)\.[a-f0-9]{32}$/.exec(state);
  const status = document.getElementById("result");
  if (!match) {
    status.textContent = "Google sign-in expired. Start again from your portal.";
    return;
  }
  const [, portal, action] = match;
  const back = document.querySelector("a");
  back.href = "/#" + portal;
  back.textContent = portal === "doctor" ? "Return to Doctor" : "Return to Staff";
  const code = params.get("code");
  if (!code || params.has("error")) {
    status.textContent = "Google sign-in was cancelled or declined. You can still use your password.";
    return;
  }
  try {
    const response = await fetch("/api/clinic", {
      method: "POST", cache: "no-store", signal: AbortSignal.timeout(12000),
      headers: { "Content-Type": "application/json", "X-OPD": "1" },
      body: JSON.stringify({ action, portal, code, state, flow: "redirect" }),
    });
    const result = await response.json();
    if (response.ok && result.ok) location.replace(back.href);
    else status.textContent = result.error || "Please start Google sign-in again.";
  } catch {
    status.textContent = "SmartOPD could not complete sign-in. Return to your portal and retry.";
  }
})();
