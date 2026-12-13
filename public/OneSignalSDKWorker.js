importScripts("https://cdn.onesignal.com/sdks/web/v16/OneSignalSDK.sw.js");

self.addEventListener("push", function (event) {
  try {
    if (!event || !event.data || typeof BroadcastChannel !== "function") return;
    const raw = event.data.json();
    const custom = (raw && raw.custom && raw.custom.a) || (raw && raw.data) || {};
    const channel = new BroadcastChannel("volte_push_events");
    channel.postMessage({
      type: "PUSH_RECEIVED",
      titulo: (raw && raw.title) || "",
      mensagem: (raw && raw.alert) || "",
      categoria: custom.categoria || "",
      tone: custom.tone || "info",
      subtitulo: custom.subtitulo || "",
      path: custom.path || "",
      icon: (raw && raw.icon) || "",
    });
    channel.close();
  } catch {
    // non-blocking telemetry/feedback broadcast
  }
});
