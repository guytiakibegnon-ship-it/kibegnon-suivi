/* ============================================================================
   Service worker — Suivi d'équipe Kibegnon (v44)
   Rôle unique : afficher les notifications (même application fermée) et
   ouvrir le bon écran quand on les touche. Il ne met rien en cache : chaque
   ouverture charge toujours la dernière version déployée.
   ============================================================================ */
const ICONE = "/icon-192.png";
const PASTILLE = "/badge-96.png";

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

/* Notification envoyée par le serveur (Supabase → service push du navigateur) */
self.addEventListener("push", (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { body: e.data ? e.data.text() : "" }; }
  const titre = d.title || "Kibegnon · Suivi d'équipe";
  e.waitUntil(self.registration.showNotification(titre, {
    body: d.body || "",
    tag: d.tag || undefined,            // même étiquette que l'application ouverte : jamais deux fois la même alerte
    icon: ICONE,
    badge: PASTILLE,
    lang: "fr",
    timestamp: d.ts || Date.now(),
    data: { url: d.url || "/" },
  }));
});

/* Toucher la notification : ouvrir (ou ramener au premier plan) l'application sur le bon écran */
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const cible = new URL((e.notification.data && e.notification.data.url) || "/", self.location.origin).href;
  e.waitUntil((async () => {
    const fenetres = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const f of fenetres) {
      if (new URL(f.url).origin !== self.location.origin) continue;
      try { await f.focus(); } catch { /* certains navigateurs refusent : on ouvre une fenêtre */ }
      f.postMessage({ type: "kb-ouvrir", url: cible });
      return;
    }
    await self.clients.openWindow(cible);
  })());
});
