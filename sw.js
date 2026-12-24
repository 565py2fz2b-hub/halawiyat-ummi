// خدمة العمل دون إنترنت — دار موح
const CACHE = "halawiyat-ummi-v13";
const ASSETS = [
  "./",
  "index.html",
  "styles.css?v=13",
  "app.js?v=13",
  "recipes.js?v=13",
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
  "images/steps/makrout-1.jpg",
  "images/steps/makrout-2.jpg",
  "images/steps/makrout-3.jpg",
  "images/steps/makrout-4.jpg",
  "images/steps/makrout-5.jpg",
  "images/steps/makrout-6.jpg",
  "images/steps/baklawa-1.jpg",
  "images/steps/baklawa-2.jpg",
  "images/steps/baklawa-3.jpg",
  "images/steps/baklawa-4.jpg",
  "images/steps/baklawa-5.jpg",
  "images/steps/baklawa-6.jpg",
  "images/steps/kalb-ellouz-1.jpg",
  "images/steps/kalb-ellouz-2.jpg",
  "images/steps/kalb-ellouz-3.jpg",
  "images/steps/kalb-ellouz-4.jpg",
  "images/steps/kalb-ellouz-5.jpg",
  "images/steps/kalb-ellouz-6.jpg",
  "images/steps/tcharak-1.jpg",
  "images/steps/tcharak-2.jpg",
  "images/steps/tcharak-3.jpg",
  "images/steps/tcharak-4.jpg",
  "images/steps/tcharak-5.jpg",
  "images/steps/tcharak-6.jpg",
  "images/steps/arayech-1.jpg",
  "images/steps/arayech-2.jpg",
  "images/steps/arayech-3.jpg",
  "images/steps/arayech-4.jpg",
  "images/steps/arayech-5.jpg",
  "images/steps/arayech-6.jpg",
  "images/steps/mkhabez-1.jpg",
  "images/steps/mkhabez-2.jpg",
  "images/steps/mkhabez-3.jpg",
  "images/steps/mkhabez-4.jpg",
  "images/steps/mkhabez-5.jpg",
  "images/steps/mkhabez-6.jpg",
  "images/steps/dziriyat-1.jpg",
  "images/steps/dziriyat-2.jpg",
  "images/steps/dziriyat-3.jpg",
  "images/steps/dziriyat-4.jpg",
  "images/steps/dziriyat-5.jpg",
  "images/steps/dziriyat-6.jpg"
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
