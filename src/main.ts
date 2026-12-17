import "./styles/index.css";
import { App } from "./app";

const root = document.getElementById("app")!;

// Browsers show their own context menu; ours is provided per-element, so hide the default one
// except inside text inputs and editors where copy/paste is useful.
document.addEventListener("contextmenu", (e) => {
  const t = e.target as HTMLElement;
  if (!t.closest("input, textarea, .cm-editor, .md-preview, .csv-table, [contenteditable]")) e.preventDefault();
});

const app = new App(root);
// Developer hook for automated testing: localStorage.setItem("markdf.debug", "1") then reload.
if (localStorage.getItem("markdf.debug")) (window as unknown as { __markdf: App }).__markdf = app;

app.start().catch((error) => {
  console.error(error);
  root.textContent = `MarkDF failed to start: ${(error as Error)?.message ?? error}`;
});
