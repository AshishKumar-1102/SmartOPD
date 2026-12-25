import React from "react";
import { createRoot } from "react-dom/client";
import App from "./page";
import "./globals.css";

createRoot(document.getElementById("root")!).render(<App />);
// Only the desktop server streams changes. Hosted tabs already poll in App.
if (
  ["localhost", "127.0.0.1"].includes(location.hostname) &&
  "EventSource" in window
) {
  const connection = new EventSource("/events");
  connection.onmessage = () => window.dispatchEvent(new Event("opd-change"));
  window.addEventListener("pagehide", () => connection.close());
}
