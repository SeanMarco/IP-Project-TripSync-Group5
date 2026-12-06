if ("serviceWorker" in navigator) {
  const base = document.currentScript.src;
  addEventListener("load", () => navigator.serviceWorker.register(new URL("sw.js", base)).catch(() => {}));
}
