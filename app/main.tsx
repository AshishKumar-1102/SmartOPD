import React from "react";
import { createRoot } from "react-dom/client";
import App from "./page";
import "./globals.css";

createRoot(document.getElementById("root")!).render(<App />);
// The event contains no patient data. Each tab fetches only its own view.
if ("EventSource" in window) {
  const connection = new EventSource("/events");
  connection.onmessage = () => window.dispatchEvent(new Event("opd-change"));
  window.addEventListener("pagehide", () => connection.close());
}
