import "./styles.css";
import "../styles/focus.css";
import "../styles/breakpoints.css";

import React from "react";
import { createRoot } from "react-dom/client";

import { App } from "./shell/App";
import { registerServiceWorker } from "./sw-register";

const rootEl = document.getElementById("root");
if (!rootEl) {
  throw new Error("missing #root mount node in app/index.html");
}

createRoot(rootEl).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);

registerServiceWorker();
