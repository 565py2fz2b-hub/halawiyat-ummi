// خدمة العمل دون إنترنت — حلويات أمي
const CACHE = "halawiyat-ummi-v3";
const ASSETS = [
  "./",
  "index.html",
  "styles.css",
  "app.js",
  "recipes.js",
  "manifest.webmanifest",
  "icons/icon-192.png",
  "icons/icon-512.png",
  "icons/apple-touch-icon.png",
  "images/arayech.jpg",
  "images/baklawa.jpg",
  "images/basbousa.jpg",
  "images/brownies.jpg",
  "images/cheesecake.jpg",
  "images/cinnamon-roll.jpg",
  "images/cookies.jpg",
  "images/donuts.jpg",
  "images/dziriyat.jpg",
  "images/eclair.jpg",
  "images/ghribia.jpg",
  "images/griwech.jpg",
  "images/halwat-ettaba.jpg",
  "images/kaab-el-ghazal.jpg",
  "images/kalb-ellouz.jpg",
  "images/kunafa.jpg",
  "images/lemon-tart.jpg",
  "images/macaron.jpg",
  "images/madeleine.jpg",
  "images/makrout.jpg",
  "images/mchouk.jpg",
  "images/mhancha.jpg",
  "images/mkhabez.jpg",
  "images/pain-au-chocolat.jpg",
  "images/pavlova.jpg",
  "images/sable.jpg",
  "images/samsa.jpg",
  "images/san-sebastian.jpg",
  "images/tcharak.jpg",
  "images/tiramisu.jpg",
  "images/umm-ali.jpg",
  "images/zlabia.jpg",
  "images/pizza-carre.jpg",
  "images/souffle.jpg",
  "images/mhajeb.jpg",
  "images/coca.jpg"
];
self.addEventListener("install", e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(keys =>
    Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))
  ).then(() => self.clients.claim()));
});
self.addEventListener("fetch", e => {
  if (e.request.method !== "GET") return;
  e.respondWith(
    caches.match(e.request, { ignoreSearch: true }).then(hit => hit || fetch(e.request).then(res => {
      const copy = res.clone();
      if (res.ok && new URL(e.request.url).origin === location.origin)
        caches.open(CACHE).then(c => c.put(e.request, copy));
      return res;
    }).catch(() => caches.match("index.html")))
  );
});
