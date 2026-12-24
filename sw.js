// خدمة العمل دون إنترنت — دار موح
const CACHE = "halawiyat-ummi-v13";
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
  "images/coca.jpg",
  "images/qatayef.jpg",
  "images/maamoul.jpg",
  "images/kaak-mzakhraf.jpg",
  "images/halwat-etturk.jpg",
  "images/rfiss.jpg",
  "images/tamina.jpg",
  "images/bradj.jpg",
  "images/makrout-louz.jpg",
  "images/bastila.jpg",
  "images/ghars.jpg",
  "images/maajoun-louz.jpg",
  "images/maajoun-fustuq.jpg"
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
  const url = new URL(e.request.url);
  const isFont = url.hostname === "fonts.googleapis.com" || url.hostname === "fonts.gstatic.com";
  // الكود والصفحة: الشبكة أولًا حتى تصل التحديثات، والكاش بديل دون إنترنت.
  // الصور والخطوط: الكاش أولًا للسرعة.
  const networkFirst = e.request.mode === "navigate" ||
    ["document", "script", "style"].includes(e.request.destination);
  const putInCache = res => {
    const copy = res.clone();
    if (res.ok && (url.origin === location.origin || isFont))
      caches.open(CACHE).then(c => c.put(e.request, copy));
    return res;
  };
  if (networkFirst) {
    e.respondWith(
      fetch(e.request).then(putInCache)
        .catch(() => caches.match(e.request, { ignoreSearch: true })
          .then(hit => hit || caches.match("index.html")))
    );
  } else {
    e.respondWith(
      caches.match(e.request, { ignoreSearch: true }).then(hit => hit ||
        fetch(e.request).then(putInCache).catch(() => caches.match("index.html")))
    );
  }
});
