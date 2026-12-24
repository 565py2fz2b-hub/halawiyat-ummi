// ===== منطق نقي (قابل للاختبار) =====
function normalizeArabic(s) {
  return String(s || "")
    .replace(/[ً-ٰٟ]/g, "")
    .replace(/[إأآ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي").replace(/ؤ/g, "و").replace(/ئ/g, "ي")
    .trim().toLowerCase();
}
function scaleQty(qty, baseServings, servings) {
  if (!baseServings || baseServings <= 0) return qty;
  return qty * servings / baseServings;
}
function formatQty(qty, unit) {
  let v = qty;
  if (unit === "حبة" || unit === "ورقة") v = Math.round(v * 2) / 2;       // أنصاف للبيض والأوراق
  else if (v >= 100) v = Math.round(v / 5) * 5;                            // تقريب عملي للكميات الكبيرة
  else if (v >= 10) v = Math.round(v);
  else v = Math.round(v * 10) / 10;
  return String(v).replace(/\.0$/, "").replace(".", "٫");
}
function parseIngredientLine(line) {
  const m = String(line).trim().match(/^([\d٠-٩]+(?:[.,٫][\d٠-٩]+)?)\s+(\S+)\s+(.+)$/);
  if (!m) return null;
  const qty = parseFloat(m[1].replace(/[٠-٩]/g, d => "٠١٢٣٤٥٦٧٨٩".indexOf(d)).replace(/[٫,]/g, "."));
  if (isNaN(qty)) return null;
  return [qty, m[2], m[3].trim()];
}
// مكون اختياري (غير أساسي): عنصر رابع { optional: true, note } في المكون
function ingOptional(ing) { return !!(ing && ing[3] && ing[3].optional); }
function ingNote(ing) { return (ing && ing[3] && ing[3].note) ? String(ing[3].note) : ""; }
function copyIngredient(ing) {
  const out = [ing[0], ing[1], ing[2]];
  if (ingOptional(ing)) out.push({ optional: true, note: ingNote(ing) });
  return out;
}
// أسعار الحاسبة المحسوبة فعلًا: الاختياري المطفأ لا يدخل في التكلفة
function includedCostPrices(recipe, cost) {
  const prices = (cost && cost.prices) || {};
  const excluded = (cost && cost.excludedOptional) || {};
  return (recipe.ingredients || [])
    .filter(ing => !(ingOptional(ing) && excluded[ing[2]]))
    .map(ing => prices[ing[2]])
    .filter(v => v !== undefined && v !== "");
}
// اقتراحات بحث فورية + آخر عمليات بحث
function searchSuggestions(recipes, query, recent, limit) {
  const max = limit || 6, q = normalizeArabic(query);
  if (!q) return (recent || []).slice(0, max).map(t => ({ text: t, kind: "recent" }));
  const out = [], seen = new Set();
  (recipes || []).forEach(r => {
    if (out.length < max && normalizeArabic(r.name).includes(q) && !seen.has(r.name)) {
      seen.add(r.name); out.push({ text: r.name, kind: "recipe", id: r.id });
    }
  });
  (recipes || []).forEach(r => (r.ingredients || []).forEach(i => {
    const n = i[2];
    if (out.length < max && normalizeArabic(n).includes(q) && !seen.has(n)) {
      seen.add(n); out.push({ text: n, kind: "ingredient" });
    }
  }));
  return out.slice(0, max);
}
function pushRecent(list, item, max) {
  const v = String(item || "").trim();
  if (!v) return (list || []).slice();
  return [v].concat((list || []).filter(x => normalizeArabic(x) !== normalizeArabic(v)))
    .slice(0, max || 8);
}
const FONT_LEVELS = [16, 18, 20]; // عادي / كبير / أكبر
function recipeMatches(recipe, tab, query, favorites) {
  if (tab === "dz") { if (!["dz", "savory"].includes(recipe.category) || recipe.family) return false; }
  else if (tab === "world" || tab === "savory") { if (recipe.category !== tab || recipe.family) return false; }
  else if (tab === "fav") { if (!favorites.includes(recipe.id)) return false; }
  else if (tab === "family") { if (!recipe.family) return false; }
  else if (tab === "seasonal") { if (!(recipe.seasons || []).length) return false; }
  if (query) {
    const hay = normalizeArabic(recipe.name + " " + (recipe.desc || "") + " " +
      recipe.ingredients.map(i => i[2]).join(" "));
    if (!hay.includes(normalizeArabic(query))) return false;
  }
  return true;
}
// تحويل تقريبي: غرام/مل إلى أكواب وملاعق للمكونات الشائعة (غرام لكل كوب 240مل)
const CUP_GRAMS = [
  [/دقيق|فرينة/, 120], [/سميد/, 160], [/سكر ناعم/, 120], [/سكر/, 200],
  [/زبدة|سمن/, 220], [/لوز|جوز|فستق|مكسرات/, 100], [/كاكاو/, 100],
  [/بسكويت/, 110], [/جوز هند/, 90], [/نشا/, 120], [/جبن/, 230], [/قشطة/, 240]
];
function convertApprox(qty, unit, name) {
  if (unit === "مل") {
    if (qty >= 60) return "≈ " + formatQty(qty / 240, "كوب") + " كوب";
    return "≈ " + formatQty(qty / 15, "ملعقة") + " ملعقة كبيرة";
  }
  if (unit !== "غ") return "";
  const hit = CUP_GRAMS.find(([re]) => re.test(name));
  if (!hit) return "";
  const cups = qty / hit[1];
  if (cups >= 0.25) return "≈ " + formatQty(cups, "كوب") + " كوب";
  return "≈ " + formatQty(qty / (hit[1] / 16), "ملعقة") + " ملعقة كبيرة";
}
// حاسبة التكلفة: أسعار المكونات + مصاريف إضافية + هامش ربح
function calcCost(ingredientPrices, extra, marginPct, pieces) {
  const ing = ingredientPrices.reduce((s, v) => s + (parseFloat(v) || 0), 0);
  const batch = ing + (parseFloat(extra) || 0);
  const n = Math.max(1, parseInt(pieces) || 1);
  const sellBatch = batch * (1 + (parseFloat(marginPct) || 0) / 100);
  return {
    ingredients: ing, batch,
    perPiece: batch / n,
    sellBatch, sellPerPiece: sellBatch / n,
    profit: sellBatch - batch
  };
}
function sortOrders(orders) {
  return orders.slice().sort((a, b) => String(a.date).localeCompare(String(b.date)));
}
function deliveredTotal(orders) {
  return orders.filter(o => o.status === "تم التسليم")
    .reduce((s, o) => s + (parseFloat(o.price) || 0), 0);
}
// فلاتر وترتيب: وقت/صعوبة/للببيع
function applyFilters(list, f) {
  f = f || {};
  let out = list.filter(r => {
    if (f.time === "fast" && !(r.time <= 45)) return false;
    if (f.time === "medium" && !(r.time > 45 && r.time <= 90)) return false;
    if (f.time === "long" && !(r.time > 90)) return false;
    if (f.difficulty && r.difficulty !== f.difficulty) return false;
    if (f.sale === "trending" && !r.trending) return false;
    if (f.sale === "secret" && !r.secretBadge) return false;
    if (f.sale === "sale" && !(r.trending || r.secretBadge)) return false;
    return true;
  });
  if (f.sort === "name") out = out.slice().sort((a, b) => String(a.name).localeCompare(String(b.name), "ar"));
  else if (f.sort === "time-asc") out = out.slice().sort((a, b) => a.time - b.time);
  else if (f.sort === "time-desc") out = out.slice().sort((a, b) => b.time - a.time);
  else if (f.sort === "servings-desc") out = out.slice().sort((a, b) => b.servings - a.servings);
  return out;
}
// وصفة اليوم: ثابتة طوال اليوم، تتغير كل يوم
function recipeOfDay(list, date) {
  if (!list || !list.length) return null;
  const d = date || new Date();
  const dayNum = Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000);
  return list[((dayNum % list.length) + list.length) % list.length];
}
// إحصاء الطلبات: مبيعات الشهر الحالي (مسلمة) وأكثر وصفة مطلوبة
function ordersStats(orders, now) {
  const d = now || new Date();
  const ym = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0");
  const monthSales = orders
    .filter(o => o.status === "تم التسليم" && String(o.date || "").startsWith(ym))
    .reduce((s, o) => s + (parseFloat(o.price) || 0), 0);
  const counts = {};
  orders.forEach(o => { if (o.recipe) counts[o.recipe] = (counts[o.recipe] || 0) + 1; });
  let topRecipe = null, topCount = 0;
  Object.keys(counts).forEach(k => { if (counts[k] > topCount) { topRecipe = k; topCount = counts[k]; } });
  return { monthSales, topRecipe, topCount };
}
// نص كتالوج الأسعار للمشاركة (واتساب)
function catalogText(items) {
  const lines = items.filter(i => i && i.name)
    .map(i => `🧁 ${i.name}${i.price ? " — " + i.price + " دج" : ""}${i.note ? " (" + i.note + ")" : ""}`);
  return "🍰 دار موح — قائمة الأسعار 🍰\n\n" + lines.join("\n") +
    "\n\nللطلب راسلونا هنا، وبالهناء والشفاء ❤️";
}
// نسخة احتياطية: بناء وتدقيق
function makeBackup(data, now) {
  return {
    app: "halawiyat-ummi", version: 1,
    exportedAt: (now || new Date()).toISOString(),
    family: data.family || [], favorites: data.favorites || [],
    orders: data.orders || [], costs: data.costs || {},
    notes: data.notes || {}, shopping: data.shopping || [],
    catalog: data.catalog || {}, customers: data.customers || [],
    inventory: data.inventory || [], shop: data.shop || {}, videos: data.videos || [],
    alertSettings: data.alertSettings || {}, readyProducts: data.readyProducts || []
  };
}
function validateBackup(obj) {
  if (!obj || typeof obj !== "object") return "الملف ليس نسخة احتياطية صالحة.";
  if (obj.app !== "halawiyat-ummi") return "هذا الملف ليس من تطبيق «دار موح».";
  if (!Array.isArray(obj.family)) return "النسخة ناقصة: لا توجد قائمة وصفات العائلة.";
  for (const r of obj.family) {
    if (!r || typeof r !== "object" || !r.name)
      return "في النسخة وصفة عائلة غير مكتملة، لم يُستورد شيء.";
  }
  return null;
}
// خطة تصغير صورة قبل الحفظ (حتى لا تملأ localStorage)
function imageSizePlan(w, h, maxDim) {
  const m = maxDim || 800;
  if (!w || !h) return { width: 0, height: 0 };
  const scale = Math.min(1, m / Math.max(w, h));
  return { width: Math.max(1, Math.round(w * scale)), height: Math.max(1, Math.round(h * scale)) };
}
// ===== تخزين اقتصادي وآمن =====
function isQuotaError(e) {
  return !!e && (e.name === "QuotaExceededError" || e.name === "NS_ERROR_DOM_QUOTA_REACHED" ||
    e.code === 22 || e.code === 1014 || /quota|storage.*full|امتلأت/i.test(String(e.message || "")));
}
function isDataImage(v) { return typeof v === "string" && /^data:image\//i.test(v); }
function photoRefFor(recipeId) { return "idb:" + String(recipeId || ""); }
function isPhotoRef(v) { return typeof v === "string" && v.startsWith("idb:"); }
// نسخة التخزين المحلي من وصفات العائلة: الصور base64 تخرج إلى IndexedDB ويبقى مرجع صغير
function familyForStorage(recipes) {
  const photos = [];
  const stored = (recipes || []).map(r => {
    if (!r || !isDataImage(r.image)) return r;
    const id = String(r.id || ("family-" + photos.length));
    photos.push({ id, dataUrl: r.image });
    return Object.assign({}, r, { image: photoRefFor(id) });
  });
  return { recipes: stored, photos };
}
function compactNotified(notified, todayKey, max) {
  const entries = Object.entries(notified || {})
    .filter(([k]) => !todayKey || k.startsWith(todayKey))
    .slice(-(max || 30));
  return Object.fromEntries(entries);
}
function storageBytes(entries) {
  return (entries || []).reduce((sum, [k, v]) =>
    sum + String(k || "").length * 2 + String(v || "").length * 2, 0);
}
function formatBytes(bytes) {
  const n = Math.max(0, Number(bytes) || 0);
  if (n < 1024) return n + " بايت";
  if (n < 1024 * 1024) return (n / 1024).toFixed(n < 10240 ? 1 : 0) + " كيلوبايت";
  return (n / 1024 / 1024).toFixed(2) + " ميغابايت";
}
// تحويل وصفة جاهزة إلى نسخة عائلة قابلة للتعديل
function cloneToFamily(recipe, newId) {
  return {
    id: newId, name: recipe.name, category: recipe.category || "dz", family: true,
    time: recipe.time || 45, difficulty: recipe.difficulty || "متوسطة",
    servings: recipe.servings || 6,
    desc: recipe.desc || "وصفة من وصفات العائلة، محفوظة بحب.",
    image: recipe.image || "",
    art: recipe.art || { shape: "flower", bg: "#f9e8e8", main: "#f3d9c8", accent: "#b0526b" },
    ingredients: (recipe.ingredients || []).map(copyIngredient),
    steps: (recipe.steps || []).slice(),
    secrets: (recipe.secrets || []).slice(), videoUrl: recipe.videoUrl || "",
    tools: (recipe.tools || []).slice(), yield: recipe.yield || null,
    shelfLife: recipe.shelfLife || "", result: recipe.result || "",
    checks: (recipe.checks || []).slice(),
    decoration: (recipe.decoration || []).slice(),
    qualityWarnings: (recipe.qualityWarnings || []).slice()
  };
}
// أعمال: مبيعات شهرية وأفضل العناصر ومجموع فاتورة والتحقق من PIN
function monthlySales(orders) {
  const byMonth = {};
  orders.filter(o => o.status === "تم التسليم").forEach(o => {
    const ym = String(o.date || "").slice(0, 7); if (!ym) return;
    byMonth[ym] = (byMonth[ym] || 0) + (parseFloat(o.price) || 0);
  });
  return byMonth;
}
function topEntries(pairs, limit) {
  return Object.entries(pairs).sort((a, b) => b[1] - a[1]).slice(0, limit || 5);
}
function invoiceTotals(order) {
  const total = parseFloat(order.price) || 0;
  const deposit = parseFloat(order.deposit) || 0;
  return { total, deposit, remaining: total - deposit };
}
function isValidPin(pin) { return /^\d{4}$/.test(String(pin || "")); }
function lowStockItems(inventory) {
  return (inventory || []).filter(i => (parseFloat(i.qty) || 0) <= (parseFloat(i.alertAt) || 0));
}
// «عندي مكونات»: وصفات تقدر تعملها الآن بما عندها
const PANTRY_STAPLES = ["ماء", "ملح", "زيت للقلي"];
function suggestByIngredients(recipes, available) {
  const have = (available || []).map(normalizeArabic).filter(Boolean);
  if (!have.length) return [];
  return recipes.map(r => {
    const needed = r.ingredients.filter(i => !ingOptional(i)).map(i => i[2])
      .filter(n => !PANTRY_STAPLES.some(s => normalizeArabic(n).includes(normalizeArabic(s))));
    const matched = needed.filter(n =>
      have.some(h => normalizeArabic(n).includes(h) || h.includes(normalizeArabic(n))));
    const missing = needed.filter(n => !matched.includes(n));
    return { recipe: r, matched: matched.length, total: needed.length, missing,
      ratio: needed.length ? matched.length / needed.length : 0 };
  }).filter(x => x.matched > 0)
    .sort((a, b) => b.ratio - a.ratio || a.missing.length - b.missing.length);
}
// حاسبة طلب كبير/عرس
function bigOrderPlan(recipe, piecesWanted, piecesPerBatch) {
  const per = Math.max(1, parseInt(piecesPerBatch) || (recipe.yield && recipe.yield.pieces) || recipe.servings || 1);
  const wanted = Math.max(1, parseInt(piecesWanted) || per);
  const batches = Math.ceil(wanted / per);
  return {
    batches, piecesPerBatch: per, piecesWanted: wanted,
    totalPieces: batches * per,
    ingredients: recipe.ingredients.map(ing => { const c = copyIngredient(ing); c[0] = ing[0] * batches; return c; })
  };
}
// خطة إنتاج اليوم: طلبات اليوم وغدًا مرتبة بالأطول تحضيرًا أولًا
function productionPlan(orders, recipes, today, tomorrow) {
  const timeOf = name => {
    const r = (recipes || []).find(x => x.name === name);
    return r ? r.time : 45;
  };
  return orders
    .filter(o => (o.date === today || o.date === tomorrow) && o.status !== "تم التسليم")
    .slice()
    .sort((a, b) => String(a.date).localeCompare(String(b.date)) || timeOf(b.recipe) - timeOf(a.recipe))
    .map(o => Object.assign({}, o, { prepMinutes: timeOf(o.recipe), dueLabel: o.date === today ? "اليوم" : "غدًا" }));
}
// بدائل المكونات الشائعة
const SUBSTITUTES = [
  { match: /زبدة/, text: "الزبدة الحقيقية غالية؛ للبيع اليومي مارغرين جيدة بنفس الكمية، وللتوريق مارغرين توريق (feuilletage) من محلات لوازم الحلويات، والزبدة للبريستيج فقط." },
  { match: /سمن/, text: "السمن متوفر عندنا (علب السمن النباتي في السوبرات) ↔ زبدة/مارغرين مذابة مصفاة من رغوتها بنفس الكمية." },
  { match: /لوز/, text: "اللوز غالٍ (نحو 1700–2700 دج/كغ حسب النوع): للبيع الاقتصادي كاوكاو أبيض محمص مطحون أو نصف لوز ونصف كاوكاو؛ النكهة تتغير قليلًا وسمّي الحلوى باسمها بصراحة." },
  { match: /جوز/, text: "الجوز غالٍ (نحو 1300–1750 دج/كغ) ↔ كاوكاو محمص أو لوز بنفس الوزن، أو خليط نصف جوز ونصف كاوكاو." },
  { match: /فستق/, text: "الفستق أغلى مكون (المقشر غير المملح قد يصل نحو 7200 دج/كغ): قللي الكمية للرش فقط، أو لوز/كاوكاو مطحون ملون بقليل ملون أخضر، أو سمسم محمص." },
  { match: /عسيلة|عسل/, text: "العسل الحر غالٍ جدًا للتعسيل؛ المستعمل للبيع هو العسيلة التجارية من محلات لوازم الحلويات، أو قطر سميك: كوبا سكر + كوب ماء + عصرة ليمون يُغلى حتى يثقل." },
  { match: /ماء زهر/, text: "ماء زهر البرتقال متوفر في السوبرات ومحلات الحلويات ↔ ماء ورد بكمية أقل، أو ماء عادي مع بشر برتقال." },
  { match: /سميد/, text: "السميد بأنواعه (خشن/متوسط/ناعم) متوفر في السوق والسوبرات؛ المتوسط ↔ ناعم مع تقليل السوائل قليلًا والقوام أنعم." },
  { match: /ماسكاربوني/, text: "الماسكاربوني يباع في محلات لوازم الحلويات والسوبرات الكبيرة لكنه غالٍ (250غ بنحو 320 دج): بديل يقرب النتيجة جبن كريمي/كيري مخفوق مع كريمة سائلة، أو ماسكاربوني منزلي من كريمة سائلة وعصير ليمون." },
  { match: /جبن كريمي/, text: "الجبن الكريمي يباع في السوبرات الكبيرة ومحلات الحلويات وغالٍ بالكمية الكبيرة: للاقتصاد قشطة مصفاة جيدًا أو جبن مثلثات/جبن طري غير مملح، والقوام أخف قليلًا." },
  { match: /كريمة سائلة/, text: "الكريمة السائلة للخفق (crème liquide fouettabile 30–35٪) في السوبرات ومحلات الحلويات، قارورة 40سل بنحو 230–260 دج: بديلها كرام شانتيي بودرة مخفوقة بحليب بارد جدًا." },
  { match: /موزاريلا|عكاوي/, text: "العكاوي عمليًا غير متوفر في الجزائر؛ المستعمل موزاريلا مبشورة من السوبرات (قالب/مبشورة)، وصفّيها من الماء جيدًا قبل الكنافة." },
  { match: /قشطة/, text: "القشطة المعلبة مستوردة وغالية إن وُجدت؛ اصنعيها: كوبا حليب + ملعقتا نشا + ملعقة سكر تُطبخ حتى تثقل ثم تُخلط بعلبة كريمة سائلة، أو استعملي كريمة طازجة سميكة." },
  { match: /سافوياردي|بودوار/, text: "بسكويت الأصابع (بودوار/سافوياردي) في محلات لوازم الحلويات والسوبرات الكبيرة؛ بديله بسكويت شاي/بيتي بور بطبقات (النتيجة مختلفة قليلًا) أو أصابع إسفنجية منزلية." },
  { match: /فيلو/, text: "عجينة الفيلو تباع مجمدة في محلات لوازم الحلويات والسوبرات الكبيرة وقد تنقطع موسميًا؛ بديلها ديول رقيقة جدًا مدهونة بالسمن، والقرمشة أقل طبقات." },
  { match: /ديول/, text: "الديول متوفرة في السوق والسوبرات ومحلات الحلويات، وتكثر قبل رمضان والأعياد؛ احفظيها مجمدة لوقت الحاجة." },
  { match: /كنافة/, text: "عجينة الكنافة (قطايف/شعيرية) تباع في محلات لوازم الحلويات والسوبرات بنحو 160–190 دج للعلبة؛ احفظيها مجمدة وفتتيها وهي باردة." },
  { match: /مورقة|باف باستري/, text: "العجينة المورقة تباع مجمدة أو طازجة عند محلات الحلويات وبعض المخابز؛ لأم علي تنفع ديول/جلاش محمصة أرخص." },
  { match: /سكر بني/, text: "السكر البني في محلات لوازم الحلويات والسوبرات الكبيرة وأغلى من الأبيض؛ بديله سكر أبيض + ملعقة عسيلة/دبس تمر للون والطراوة." },
  { match: /رقائق شوكولاتة/, text: "رقائق الشوكولاتة في محلات لوازم الحلويات؛ بديلها الأرخص شوكولاتة/بات آ غلاسي مقطعة قطعًا صغيرة بالسكين." },
  { match: /شوكولاتة|كاكاو/, text: "الشوكولاتة الحقيقية غالية؛ المستعملة للبيع عندنا pâte à glacer (سوداء/بالحليب/بيضاء) من محلات الحلويات. الكاكاو الخام غالٍ بالكيلو لكن كميته صغيرة، واشتريه من محل حلويات موثوق." },
  { match: /حب ملوك|كرز/, text: "حب الملوك (الكرز المعلب) يباع بالميزان في محلات لوازم الحلويات؛ بديله نقطة مربى فراولة أو حبة لوز." },
  { match: /ملون غذائي/, text: "الملون الغذائي بودرة/سائل متوفر في محلات لوازم الحلويات، والجل أقل توفرًا؛ ابدئي بقطرة/رشة صغيرة فاللون يقوى بعد الراحة." },
  { match: /فراولة|فواكه موسمية/, text: "الفراولة موسمية وغالية خارج موسمها والكيوي والتوت مستوردان؛ للبيع استعملي فاكهة الموسم الجزائرية: فراولة في موسمها، برتقال، رمان، موز، أو مربى." },
  { match: /فانيليا/, text: "المقصود فانيليا بودرة أو سائلة من محلات الحلويات/السوبرات؛ أعواد الفانيليا الطبيعية غالية جدًا وغير لازمة للبيع." },
  { match: /سكر ناعم/, text: "السكر الناعم (سكر قلاصي) متوفر جاهزًا، أو سكر عادي مطحون في الخلاط مع ملعقة نشا." },
  { match: /مكسرات مشكلة/, text: "المكسرات المشكلة غالية؛ للبيع اخلطي كاوكاو وزبيب وجوز هند مع قليل لوز/جوز فوق الوجه للمنظر." },
  { match: /صدر دجاج|لحم مفروم|تونة/, text: "حشوات المالحات بالتبادل: صدر دجاج (الأكثر طلبًا) ↔ لحم مفروم (أغلى) ↔ تونة معلبة مصفاة جيدًا (اقتصادية) ↔ تشكتشوكة خضار فقط (الأرخص). سمّي كل نسخة باسمها وسعّريها على حسب كلفتها." },
  { match: /جبن مبشور|جبن مثلثات/, text: "الجبن المبشور والجبن المثلثات متوفرة في كل السوبرات؛ المثلثات أرخص وتذوب كريميًا داخل السوفلي، والمبشور للوجه والمنظر. بلا جبن أصلًا تنقص الكلفة كثيرًا والطعم يبقى بنينًا." },
  { match: /مارغرين توريق/, text: "مارغرين التوريق تباع في محلات لوازم الحلويات وهي مفتاح طبقات الكوكا والبان أو شوكولا بكلفة أقل بكثير من الزبدة؛ احفظيها باردة دائمًا واشتغلي بها باردة." },
  { match: /زيتون/, text: "الزيتون الأسود والأخضر متوفر في السوق والسوبرات؛ الأخضر شرائح للحشو والأسود الكامل للتزيين، واغسلي الشرائح من ماء الحفظ حتى لا تملّح الحشو زيادة." },
  { match: /هريسة|فلفل حار/, text: "الهريسة والفلفل الحار متوفرة عندنا؛ ابدئي بكمية صغيرة فالحرارة تزيد بعد الراحة، واعرضي نسخة حارة ونسخة عادية للزبائن." },
  { match: /طماطم مصبرة/, text: "الطماطم المصبرة متوفرة في كل مكان وتعمّق لون الصلصة وطعمها؛ ملعقة كبيرة تكفي ولا تكثري حتى لا تصبح الصلصة حامضة." },
  { match: /خميرة خبز/, text: "خميرة الخبز الفورية متوفرة في السوبرات؛ اختبريها في ماء دافئ مع سكر: إن لم ترغِ في 5 دقائق فهي ميتة ولا تستعمليها." }
];
function substitutesFor(recipe) {
  const names = recipe.ingredients.map(i => i[2]).join(" ");
  return SUBSTITUTES.filter(s => s.match.test(names)).map(s => s.text);
}
// اقتراح سعر ذكي: هامش منزلي/أعراس + مرجع سوق من المصادر (600–1300 دج/كغ)
function smartPrice(batchCost, marginPct) {
  const cost = parseFloat(batchCost) || 0;
  const round50 = v => Math.max(50, Math.round(v / 50) * 50);
  return {
    home: round50(cost * 1.5),          // هامش 50٪ للبيع المنزلي
    wedding: round50(cost * 1.8),       // هامش 80٪ للأعراس والبريستيج
    current: round50(cost * (1 + (parseFloat(marginPct) || 0) / 100)),
    marketNote: "في السوق (من بحث المصادر): الحلويات البسيطة نحو 600 دج/كغ، المزخرفة 800، والبريستيج حتى 1300 دج/كغ، وقطع البريستيج للأعراس نحو 75 دج/حبة."
  };
}
// تذكيرات عند الفتح
function remindersList(orders, inventory, lastBackupISO, today, tomorrow, now) {
  const out = [];
  const dueToday = orders.filter(o => o.date === today && o.status !== "تم التسليم").length;
  const dueTomorrow = orders.filter(o => o.date === tomorrow && o.status !== "تم التسليم").length;
  if (dueToday) out.push({ kind: "urgent", text: `⏰ عندك ${dueToday} طلب تسليمه اليوم!` });
  if (dueTomorrow) out.push({ kind: "info", text: `📅 عندك ${dueTomorrow} طلب تسليمه غدًا، جهّزيه من اليوم.` });
  const low = lowStockItems(inventory);
  if (low.length) out.push({ kind: "warn", text: `⚠️ مكونات قربت تخلص: ${low.map(i => i.name).join("، ")}` });
  const last = lastBackupISO ? Date.parse(lastBackupISO) : NaN;
  const days = isNaN(last) ? Infinity : Math.floor(((now || new Date()).getTime() - last) / 86400000);
  if (days >= 14) out.push({ kind: "info",
    text: isNaN(last) ? "💾 لم تعملي نسخة احتياطية بعد، نزّلي واحدة من «المزيد» لحفظ وصفاتك."
      : `💾 مرت ${days} يوم على آخر نسخة احتياطية، نزّلي نسخة جديدة من «المزيد».` });
  return out;
}
// مساعد الشيف الذكي (BYOK — مفتاحها الخاص، لا مفتاح في الكود أبدًا)
const GEMINI_MODELS = ["gemini-3.8-flash", "gemini-3.6-flash", "gemini-3.5-flash", "gemini-2.5-flash"];
const AI_SYSTEM = "أنت مساعد شيف ذكي لأم جزائرية تصنع الحلويات في بيتها وتبيعها. " +
  "جاوب دايمًا بالدارجة الجزائرية العامية كما تتكلم الأم في الكوزينة (خلطي، زيدي، خليها ترتاح، سخني الفور، حتى تولي ذهبية، ما تعجنيش بزاف)، " +
  "إجابات قصيرة عملية خطوة بخطوة، بالمقادير بالغرام والدينار الجزائري عند الحاجة. " +
  "المصطلحات التقنية اشرحها بالدارجة ببساطة. لا تذكر أنك نموذج لغوي إلا إذا سُئلت.";
function buildGeminiRequest(prompt, contextText) {
  const parts = [];
  if (contextText) parts.push({ text: "معلومات عن شغلها (للسياق فقط):\n" + contextText });
  parts.push({ text: String(prompt || "") });
  return {
    systemInstruction: { parts: [{ text: AI_SYSTEM }] },
    contents: [{ role: "user", parts }],
    generationConfig: { temperature: 0.7, maxOutputTokens: 2048 }
  };
}
function aiErrorMessage(status) {
  if (status === 400 || status === 403) return "المفتاح غير صحيح أو غير مفعّل. تأكدي من نسخ المفتاح كاملًا من Google AI Studio.";
  if (status === 404) return "النموذج غير متاح لهذا المفتاح، جرّبنا بدائل ولم تنجح. حاولي لاحقًا.";
  if (status === 429) return "وصلتِ حد الطبقة المجانية اليوم. انتظري قليلًا أو حاولي غدًا.";
  if (status >= 500) return "خدمة الذكاء الاصطناعي مشغولة الآن، حاولي بعد دقائق.";
  return "حدث خطأ غير متوقع (" + status + ")، حاولي مرة أخرى.";
}
// تحليل وصفة JSON من رد النموذج بحذر
function parseRecipeJSON(text) {
  if (!text) return null;
  let raw = String(text).trim()
    .replace(/^```(?:json)?/i, "").replace(/```$/, "").trim();
  const start = raw.indexOf("{"), end = raw.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  let obj;
  try { obj = JSON.parse(raw.slice(start, end + 1)); } catch (e) { return null; }
  if (!obj || !obj.name || !Array.isArray(obj.ingredients) || !Array.isArray(obj.steps)) return null;
  const ingredients = obj.ingredients.map(i => {
    let ing = null, opt = null;
    if (Array.isArray(i)) {
      ing = [parseFloat(i[0]) || 0, String(i[1] || "غ"), String(i[2] || "").trim()];
      if (i[3] && typeof i[3] === "object" && i[3].optional) opt = i[3];
    } else if (i && typeof i === "object") {
      ing = [parseFloat(i.qty ?? i.quantity) || 0, String(i.unit || "غ"), String(i.name || "").trim()];
      if (i.optional) opt = { optional: true, note: i.note || "" };
    } else ing = parseIngredientLine(String(i));
    if (ing && opt) ing.push({ optional: true, note: String(opt.note || "").trim() });
    return ing;
  }).filter(i => i && i[0] > 0 && i[2]);
  const steps = obj.steps.map(s => String(s).trim()).filter(Boolean);
  if (!ingredients.length || !steps.length) return null;
  return {
    name: String(obj.name).trim(),
    category: ["world", "savory"].includes(obj.category) ? obj.category : "dz",
    time: Math.max(1, parseInt(obj.time) || 45),
    difficulty: ["سهلة", "متوسطة", "صعبة"].includes(obj.difficulty) ? obj.difficulty : "متوسطة",
    servings: Math.max(1, parseInt(obj.servings) || 6),
    desc: String(obj.desc || "وصفة من مساعد الشيف الذكي، جرّبيها وعدّليها على ذوقك.").trim(),
    ingredients, steps,
    secrets: Array.isArray(obj.secrets) ? obj.secrets.map(String).filter(Boolean).slice(0, 4) : []
  };
}
// نداء Gemini مع بدائل النماذج عند 404 — قابل للاختبار بمحاكاة fetch
async function geminiFetch(fetchImpl, key, prompt, contextText, preferredModel) {
  const models = preferredModel
    ? [preferredModel].concat(GEMINI_MODELS.filter(m => m !== preferredModel))
    : GEMINI_MODELS;
  let lastStatus = 0;
  for (const model of models) {
    let res;
    try {
      res = await fetchImpl(
        "https://generativelanguage.googleapis.com/v1beta/models/" + model + ":generateContent",
        { method: "POST",
          headers: { "Content-Type": "application/json", "x-goog-api-key": key },
          body: JSON.stringify(buildGeminiRequest(prompt, contextText)) });
    } catch (e) {
      throw new Error("لا يوجد إنترنت أو تعذّر الاتصال. تأكدي من الاتصال وحاولي مرة أخرى.");
    }
    if (res.ok) {
      const data = await res.json().catch(() => null);
      const text = data && data.candidates && data.candidates[0] &&
        data.candidates[0].content && data.candidates[0].content.parts
        ? data.candidates[0].content.parts.map(p => p.text || "").join("") : "";
      if (text.trim()) return { text: text.trim(), model };
      throw new Error("وصل رد فارغ من المساعد، حاولي صياغة السؤال بطريقة أخرى.");
    }
    lastStatus = res.status;
    if (res.status !== 404) break;
  }
  throw new Error(aiErrorMessage(lastStatus));
}
// مكتبة فيديوهاتي: التعرف على المنصة من الرابط
function detectPlatform(rawUrl) {
  let url;
  try { url = new URL(String(rawUrl || "").trim()); } catch (e) { return null; }
  if (!/^https?:$/.test(url.protocol)) return null;
  const host = url.hostname.replace(/^www\.|^m\./, "").toLowerCase();
  const path = url.pathname;
  if (host === "youtube.com" || host === "music.youtube.com") {
    const id = url.searchParams.get("v") ||
      (path.match(/^\/(?:shorts|embed|live)\/([\w-]{6,})/) || [])[1] || "";
    return { platform: "youtube", label: "يوتيوب ▶️", id,
      canonical: id ? "https://www.youtube.com/watch?v=" + id : url.href,
      embedUrl: id ? "https://www.youtube-nocookie.com/embed/" + id : "" };
  }
  if (host === "youtu.be") {
    const id = (path.match(/^\/([\w-]{6,})/) || [])[1] || "";
    return { platform: "youtube", label: "يوتيوب ▶️", id,
      canonical: id ? "https://www.youtube.com/watch?v=" + id : url.href,
      embedUrl: id ? "https://www.youtube-nocookie.com/embed/" + id : "" };
  }
  if (host === "tiktok.com" || host.endsWith(".tiktok.com")) {
    const id = (path.match(/\/video\/(\d+)/) || [])[1] || "";
    return { platform: "tiktok", label: "تيك توك 🎵", id,
      canonical: url.href,
      embedUrl: id ? "https://www.tiktok.com/embed/v2/" + id : "" };
  }
  if (host === "facebook.com" || host.endsWith(".facebook.com") || host === "fb.watch" || host === "fb.com") {
    return { platform: "facebook", label: "فيسبوك 📘", id: "", canonical: url.href, embedUrl: "" };
  }
  if (host === "instagram.com" || host.endsWith(".instagram.com")) {
    return { platform: "instagram", label: "إنستغرام 📸", id: "", canonical: url.href, embedUrl: "" };
  }
  return { platform: "web", label: "رابط 🌐", id: "", canonical: url.href, embedUrl: "" };
}
function extractSharedUrl(search) {
  const params = new URLSearchParams(String(search || "").replace(/^\?/, ""));
  const candidates = [params.get("url"), params.get("text"), params.get("title")];
  for (const c of candidates) {
    if (!c) continue;
    const m = String(c).match(/https?:\/\/[^\s]+/);
    if (m) return m[0];
  }
  return "";
}
function searchVideos(videos, query, tag) {
  return (videos || []).filter(v => {
    if (tag && v.tag !== tag) return false;
    if (query) {
      const hay = normalizeArabic((v.title || "") + " " + (v.note || "") + " " + (v.platformLabel || ""));
      if (!hay.includes(normalizeArabic(query))) return false;
    }
    return true;
  });
}
const RECIPE_JSON_INSTRUCTION = "\n\nأجب بوصفة كاملة بصيغة JSON فقط دون أي نص خارجها، بهذا الشكل: " +
  '{"name":"اسم الوصفة","category":"dz","time":45,"difficulty":"متوسطة","servings":6,' +
  '"desc":"وصف قصير","ingredients":[[500,"غ","سميد"],[2,"حبة","بيض"]],' +
  '"steps":["خطوة 1","خطوة 2"],"secrets":["سر صغير"]}' +
  " والمكون غير الأساسي (تزيين/نكهة/إضافة ذوق) علّمه اختياريًا هكذا: " +
  '[50,"غ","فستق للتزيين",{"optional":true,"note":"للتزيين برك، الوصفة تنجح بلاه"}]';
// ===== موسمية وبوكسات وتنبيهات وكرونو ومزامنة (منطق نقي) =====
const SEASON_LABELS = { ramadan: "🌙 رمضان", eid: "🎉 عيد", wedding: "💍 أعراس" };
const SEASONAL_BOXES = [
  { id: "box-ramadan", name: "بوكس رمضان", season: "ramadan",
    desc: "تشكيلة سهرة رمضانية: قطايف وزلابية وصامصة وقلب اللوز.",
    items: [["qatayef", 12], ["zlabia", 10], ["samsa", 12], ["kalb-ellouz", 8]] },
  { id: "box-eid", name: "بوكس عيد", season: "eid",
    desc: "تشكيلة عيد للضيوف: معمول وتشاراك وغريبية وصابلي وحلوة الطابع.",
    items: [["maamoul", 16], ["tcharak", 10], ["ghribia", 12], ["sable", 14], ["halwat-ettaba", 12]] },
  { id: "box-wedding", name: "بوكس عرس بريستيج", season: "wedding",
    desc: "قطع بريستيج للأعراس: بقلاوة وعرايش ومخبز ودزيريات وكعب غزال.",
    items: [["baklawa", 12], ["arayech", 10], ["mkhabez", 10], ["dziriyat", 12], ["kaab-el-ghazal", 12]] }
];
function boxPlan(box, recipes, costs) {
  const byId = {}; (recipes || []).forEach(r => { byId[r.id] = r; });
  let totalPieces = 0, knownCost = 0, knownSell = 0, missingCost = [];
  const lines = (box.items || []).map(([id, pieces]) => {
    const r = byId[id];
    if (!r) return { id, pieces, missingRecipe: true };
    const perBatch = (r.yield && r.yield.pieces) || r.servings || 1;
    const batches = Math.ceil(pieces / perBatch);
    totalPieces += pieces;
    const c = costs && costs[id];
    let lineCost = null, lineSell = null;
    if (c) {
      const res = calcCost(includedCostPrices(r, c), c.extra, c.margin, c.pieces);
      if (res.batch > 0) {
        // تكلفة الحبة من الحاسبة × حبات البوكس، لا دفعات كاملة زائدة
        lineCost = res.perPiece * pieces; lineSell = res.sellPerPiece * pieces;
        knownCost += lineCost; knownSell += lineSell;
      }
    }
    if (lineCost === null) missingCost.push(r.name);
    return { id, name: r.name, pieces, batches, perBatch, lineCost, lineSell };
  });
  return { lines, totalPieces, knownCost, knownSell, missingCost,
    completeCost: missingCost.length === 0 && knownCost > 0 };
}
// تواريخ موسمية تقريبية (الهلال يحسم) — تُحدّث من المصادر في SOURCES.md
const SEASON_DATES = [
  { id: "ramadan-2027", season: "ramadan", name: "رمضان", date: "2027-02-08" },
  { id: "eid-fitr-2027", season: "eid", name: "عيد الفطر", date: "2027-03-09" },
  { id: "eid-adha-2027", season: "eid", name: "عيد الأضحى", date: "2027-05-16" }
];
function daysBetweenISO(fromISO, toISO) {
  const a = Date.parse(fromISO + "T00:00:00Z"), b = Date.parse(toISO + "T00:00:00Z");
  if (isNaN(a) || isNaN(b)) return NaN;
  return Math.round((b - a) / 86400000);
}
function upcomingSeasons(todayISO, prepDays) {
  const prep = Math.max(0, parseInt(prepDays) || 21);
  return SEASON_DATES.map(s => Object.assign({}, s, { daysLeft: daysBetweenISO(todayISO, s.date) }))
    .filter(s => s.daysLeft >= -3 && s.daysLeft <= prep)
    .sort((a, b) => a.daysLeft - b.daysLeft);
}
const DEFAULT_ALERT_SETTINGS = {
  orders: true, late: true, stock: true, backup: true, seasons: true,
  browserNotify: false, expiry: true, expiryWarnDays: 3, reminderTime: "08:00", seasonPrepDays: 21, stockWarnFactor: 1.5
};
function smartAlerts(input) {
  const o = input || {}, settings = Object.assign({}, DEFAULT_ALERT_SETTINGS, o.settings || {});
  const orders = asArray(o.orders), inventory = asArray(o.inventory), readyProducts = asArray(o.readyProducts);
  const today = o.today, tomorrow = o.tomorrow, out = [];
  const open = orders.filter(x => x.status !== "تم التسليم");
  if (settings.late) {
    const late = open.filter(x => x.date && x.date < today);
    if (late.length) out.push({ id: "late", kind: "urgent", tab: "orders",
      title: `⏰ ${late.length} طلب فات تاريخ تسليمه`,
      text: late.slice(0, 4).map(x => `${x.customer} — ${x.recipe} (${x.date})`).join("، ") });
  }
  if (settings.orders) {
    const dueToday = open.filter(x => x.date === today);
    const dueTomorrow = open.filter(x => x.date === tomorrow);
    if (dueToday.length) out.push({ id: "due-today", kind: "urgent", tab: "orders",
      title: `📦 ${dueToday.length} طلب تسليمه اليوم`,
      text: dueToday.map(x => `${x.customer} — ${x.recipe}`).join("، ") });
    if (dueTomorrow.length) out.push({ id: "due-tomorrow", kind: "info", tab: "orders",
      title: `📅 ${dueTomorrow.length} طلب تسليمه غدًا`,
      text: dueTomorrow.map(x => `${x.customer} — ${x.recipe}`).join("، ") + ". جهّزي المكونات من اليوم." });
  }
  if (settings.stock) {
    const factor = Math.max(1, parseFloat(settings.stockWarnFactor) || 1.5);
    const low = inventory.filter(i => (parseFloat(i.qty) || 0) <= (parseFloat(i.alertAt) || 0));
    const near = inventory.filter(i => {
      const q = parseFloat(i.qty) || 0, a = parseFloat(i.alertAt) || 0;
      return a > 0 && q > a && q <= a * factor;
    });
    if (low.length) out.push({ id: "stock-low", kind: "warn", tab: "business",
      title: "⚠️ مخزون وصل لحد التنبيه",
      text: low.map(i => `${i.name} (${i.qty} ${i.unit})`).join("، ") });
    if (near.length) out.push({ id: "stock-near", kind: "info", tab: "business",
      title: "🧺 مخزون قارب يخلص",
      text: near.map(i => `${i.name} (${i.qty} ${i.unit})`).join("، ") + ". زيديهم لقائمة التسوق." });
  }
  if (settings.expiry !== false) {
    const expiring = inventory.concat(readyProducts).map(i => ({ item: i, st: expiryStatus(i, today, settings.expiryWarnDays) }))
      .filter(x => ["expired", "today", "soon"].includes(x.st.state));
    if (expiring.length) out.push({ id: "expiry", kind: expiring.some(x => x.st.state === "expired") ? "urgent" : "warn", tab: "business",
      title: "📅 صلاحية قريبة أو فاتت",
      text: expiring.slice(0, 6).map(x => `${x.item.name} (${x.st.label})`).join("، ") });
  }
  if (settings.backup) {
    const last = o.lastBackupISO ? Date.parse(o.lastBackupISO) : NaN;
    const now = o.now ? o.now.getTime() : Date.now();
    const days = isNaN(last) ? Infinity : Math.floor((now - last) / 86400000);
    if (days >= 14) out.push({ id: "backup", kind: "info", tab: "more",
      title: "💾 النسخة الاحتياطية قديمة",
      text: isNaN(last) ? "ما درتيش نسخة احتياطية بعد. نزّلي وحدة من «المزيد» باش تحفظي وصفاتك وطلباتك."
        : `فاتو ${days} يوم على آخر نسخة احتياطية. نزّلي نسخة جديدة من «المزيد».` });
  }
  if (settings.seasons) {
    upcomingSeasons(today, settings.seasonPrepDays).forEach(s => {
      out.push({ id: "season-" + s.id, kind: s.daysLeft <= 7 ? "warn" : "info", tab: "seasonal",
        title: s.daysLeft > 0 ? `${SEASON_LABELS[s.season] || "🌙"} ${s.name} قرب: بقاو نحو ${s.daysLeft} يوم`
          : s.daysLeft === 0 ? `${SEASON_LABELS[s.season] || "🌙"} ${s.name} اليوم تقريبًا`
          : `${SEASON_LABELS[s.season] || "🌙"} ${s.name} بدا تقريبًا`,
        text: `التاريخ المتوقع نحو ${s.date}، والهلال هو اللي يحسم. شوفي وصفات الموسم والبوكسات وجهّزي مكوناتك وأسعارك من دروك.` });
    });
  }
  const rank = { urgent: 0, warn: 1, info: 2 };
  return out.sort((a, b) => (rank[a.kind] ?? 3) - (rank[b.kind] ?? 3));
}
// استخراج أوقات خطوة الطبخ: دقائق/ساعات/ثواني ونطاقات ونصف/ربع ساعة
function extractStepTimers(text) {
  const s = String(text || "").replace(/[٠-٩]/g, d => "٠١٢٣٤٥٦٧٨٩".indexOf(d));
  const out = [], seen = new Set();
  const add = (seconds, label) => {
    seconds = Math.round(seconds);
    if (seconds > 0 && seconds <= 12 * 3600 && !seen.has(seconds)) {
      seen.add(seconds); out.push({ seconds, label });
    }
  };
  if (/ساعة ونصف|ساعه ونصف/.test(s)) add(5400, "ساعة ونصف");
  if (/نصف ساعة|نص ساعة/.test(s)) add(1800, "نصف ساعة");
  if (/ربع ساعة/.test(s)) add(900, "ربع ساعة");
  if (/ثلاثة أرباع الساعة|ثلاث ارباع الساعة/.test(s)) add(2700, "ثلاثة أرباع الساعة");
  const range = /(\d+(?:[.,]\d+)?)\s*(?:-|–|إلى|الى|حتى)\s*(\d+(?:[.,]\d+)?)\s*(ساعة|ساعات|دقيقة|دقائق|دقايق|ثانية|ثواني)/g;
  let m;
  while ((m = range.exec(s))) {
    const unit = /ساعة|ساعات/.test(m[3]) ? 3600 : /ثانية|ثواني/.test(m[3]) ? 1 : 60;
    const hi = parseFloat(m[2].replace(",", ".")) * unit;
    add(hi, m[0].trim() + " (نأخذ الأطول)");
  }
  const single = /(\d+(?:[.,]\d+)?)\s*(ساعة|ساعات|دقيقة|دقائق|دقايق|ثانية|ثواني)/g;
  while ((m = single.exec(s))) {
    const unit = /ساعة|ساعات/.test(m[2]) ? 3600 : /ثانية|ثواني/.test(m[2]) ? 1 : 60;
    add(parseFloat(m[1].replace(",", ".")) * unit, m[0].trim());
  }
  if (/(^|\s)ساعة(\s|$|[.،])/.test(s) && !/\d\s*ساعة/.test(s) &&
      !/(نصف|نص|ربع|أرباع|ارباع)\s+(ال)?ساعة/.test(s) && !/ساعة ونصف/.test(s))
    add(3600, "ساعة");
  return out.slice(0, 4);
}
function formatClock(seconds, tenths) {
  const total = Math.max(0, Math.floor(seconds));
  const h = Math.floor(total / 3600), m = Math.floor((total % 3600) / 60), sec = total % 60;
  const base = (h ? String(h).padStart(2, "0") + ":" : "") +
    String(m).padStart(2, "0") + ":" + String(sec).padStart(2, "0");
  return tenths ? base + "." + Math.floor((seconds - total) * 10) : base;
}
// محولات مطبخ
const KITCHEN_CUP_GRAMS = { "g-flour": ["دقيق", 120], "g-semolina": ["سميد", 160],
  "g-sugar": ["سكر", 200], "g-butter": ["زبدة/سمن", 220] };
function kitchenConvert(qty, from) {
  const q = parseFloat(qty) || 0;
  if (q <= 0) return "اكتبي كمية أكبر من صفر.";
  if (KITCHEN_CUP_GRAMS[from]) {
    const [name, perCup] = KITCHEN_CUP_GRAMS[from];
    return `${formatQty(q, "غ")} غ ${name} ≈ ${formatQty(q / perCup, "كوب")} كوب ≈ ${formatQty(q / (perCup / 16), "ملعقة")} ملعقة كبيرة.`;
  }
  if (from === "ml") return `${formatQty(q, "مل")} مل ≈ ${formatQty(q / 240, "كوب")} كوب ≈ ${formatQty(q / 15, "ملعقة")} ملعقة كبيرة ≈ ${formatQty(q / 5, "ملعقة")} ملعقة صغيرة.`;
  if (from === "cup") return `${formatQty(q, "كوب")} كوب = ${formatQty(q * 240, "مل")} مل = ${formatQty(q * 16, "ملعقة")} ملعقة كبيرة. بالغرام يتبدل حسب المكون: دقيق ${formatQty(q * 120, "غ")} غ، سميد ${formatQty(q * 160, "غ")} غ، سكر ${formatQty(q * 200, "غ")} غ.`;
  if (from === "tbsp") return `${formatQty(q, "ملعقة")} ملعقة كبيرة = ${formatQty(q * 15, "مل")} مل = ${formatQty(q * 3, "ملعقة")} ملعقة صغيرة.`;
  return "";
}
function ovenConvert(celsius) {
  const c = parseFloat(celsius);
  if (isNaN(c)) return "";
  const fan = c - 20;
  const gasTable = [[120, "½"], [140, "1"], [150, "2"], [160, "3"], [180, "4"], [190, "5"], [200, "6"], [220, "7"], [230, "8"], [250, "9"]];
  let gas = gasTable[0][1], best = Infinity;
  gasTable.forEach(([t, g]) => { if (Math.abs(t - c) < best) { best = Math.abs(t - c); gas = g; } });
  return `فور عادي ${Math.round(c)}° = فور بالمروحة نحو ${Math.round(fan)}° = غاز مارك ${gas} تقريبًا.`;
}
function panArea(a, b) {
  const x = parseFloat(a) || 0, y = parseFloat(b) || 0;
  if (x <= 0) return 0;
  return y > 0 ? x * y : Math.PI * Math.pow(x / 2, 2);
}
function panScale(fromA, fromB, toA, toB) {
  const from = panArea(fromA, fromB), to = panArea(toA, toB);
  if (!from || !to) return null;
  return { ratio: to / from, fromArea: from, toArea: to };
}
// ===== مزامنة مشفرة (Supabase اختياري) — منطق قابل للاختبار =====
function syncBundle(data, updatedAt) {
  return { app: "dar-mouh", version: 2, updatedAt: updatedAt || new Date().toISOString(), data: data || {} };
}
function chooseSync(localUpdatedAt, remoteUpdatedAt, lastSyncedAt) {
  const local = Date.parse(localUpdatedAt || "") || 0;
  const remote = Date.parse(remoteUpdatedAt || "") || 0;
  const last = Date.parse(lastSyncedAt || "") || 0;
  if (!remote) return { action: "upload", conflict: false };
  if (!local) return { action: "download", conflict: false };
  const localChanged = local > last, remoteChanged = remote > last;
  if (localChanged && remoteChanged && local !== remote)
    return { action: local > remote ? "upload" : "download", conflict: true };
  if (remote > local) return { action: "download", conflict: false };
  if (local > remote) return { action: "upload", conflict: false };
  return { action: "none", conflict: false };
}
function bytesToBase64(bytes) {
  let bin = "";
  bytes.forEach(b => { bin += String.fromCharCode(b); });
  return btoa(bin);
}
function base64ToBytes(text) {
  const bin = atob(String(text || ""));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
async function deriveSyncKey(secret, saltBytes) {
  const material = await crypto.subtle.importKey("raw",
    new TextEncoder().encode(String(secret || "")), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt: saltBytes, iterations: 150000, hash: "SHA-256" },
    material, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}
async function encryptSyncBundle(bundle, secret) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveSyncKey(secret, salt);
  const cipher = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key,
    new TextEncoder().encode(JSON.stringify(bundle)));
  return { v: 1, alg: "AES-GCM", updatedAt: bundle.updatedAt,
    salt: bytesToBase64(salt), iv: bytesToBase64(iv),
    cipher: bytesToBase64(new Uint8Array(cipher)) };
}
async function decryptSyncBundle(envelope, secret) {
  if (!envelope || envelope.alg !== "AES-GCM" || !envelope.cipher)
    throw new Error("بيانات المزامنة غير مفهومة.");
  const key = await deriveSyncKey(secret, base64ToBytes(envelope.salt));
  let plain;
  try {
    plain = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: base64ToBytes(envelope.iv) }, key, base64ToBytes(envelope.cipher));
  } catch (e) {
    throw new Error("رمز المزامنة غير صحيح، ما قدرناش نفكو التشفير.");
  }
  const bundle = JSON.parse(new TextDecoder().decode(plain));
  if (!bundle || bundle.app !== "dar-mouh" || !bundle.data)
    throw new Error("حزمة المزامنة ليست من دار موح.");
  return bundle;
}
async function syncRowId(secret) {
  const buf = await crypto.subtle.digest("SHA-256",
    new TextEncoder().encode("dar-mouh-sync:" + String(secret || "")));
  return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, "0")).join("");
}
function supabaseSyncUrl(projectUrl, rowId) {
  const base = String(projectUrl || "").trim().replace(/\/+$/, "");
  return base + "/rest/v1/dar_mouh_sync" +
    (rowId ? "?id=eq." + encodeURIComponent(rowId) + "&select=payload,updated_at" : "?on_conflict=id");
}

// ===== تطبيع آمن للبيانات القديمة/التالفة =====
function asArray(v){ return Array.isArray(v)?v:[]; }
function asObject(v){ return v&&typeof v==='object'&&!Array.isArray(v)?v:{}; }
function asText(v,d=''){ return v==null?d:String(v); }
function asNum(v,d=0){ const n=parseFloat(v); return Number.isFinite(n)?n:d; }
function normalizeIngredient(ing){
  if(Array.isArray(ing)) return [asNum(ing[0],0),asText(ing[1],'غ')||'غ',asText(ing[2],'مكون')||'مكون',...(ing[3]&&typeof ing[3]==='object'?[ing[3]]:[])];
  if(ing&&typeof ing==='object') return [asNum(ing.qty??ing.quantity,0),asText(ing.unit,'غ')||'غ',asText(ing.name,'مكون')||'مكون',...(ing.optional?[{optional:true,note:asText(ing.note,'')}]:[])];
  return [0,'غ',asText(ing,'مكون')||'مكون'];
}
function normalizeRecipe(raw,index){
  const r=asObject(raw);
  const textList=v=>asArray(v).map(x=>asText(x)).filter(Boolean);
  return Object.assign({},r,{
    id:asText(r.id,'family-'+(index||0))||('family-'+(index||0)),
    name:asText(r.name,'وصفة بلا اسم')||'وصفة بلا اسم',
    category:['dz','world','savory','family'].includes(r.category)?r.category:(r.family?'family':'dz'),
    time:Math.max(1,Math.round(asNum(r.time,45))||45),
    difficulty:asText(r.difficulty,'متوسطة')||'متوسطة',
    servings:Math.max(1,Math.round(asNum(r.servings,6))||6),
    desc:asText(r.desc,'وصفة من وصفات العائلة.'),
    ingredients:asArray(r.ingredients).map(normalizeIngredient),
    steps:textList(r.steps).length?textList(r.steps):['ما زال ما تكتبتش الطريقة. عدّلي الوصفة وزيدي الخطوات.'],
    tools:textList(r.tools),decoration:textList(r.decoration),checks:textList(r.checks),secrets:textList(r.secrets),qualityWarnings:textList(r.qualityWarnings),
    seasons:textList(r.seasons),family:!!r.family,
    yield:r.yield&&typeof r.yield==='object'?{pieces:Math.max(1,Math.round(asNum(r.yield.pieces,r.servings||6))||6),unit:asText(r.yield.unit,'حبة'),weight:asText(r.yield.weight,'')}:undefined,
    art:r.art&&typeof r.art==='object'?r.art:{shape:'round',bg:'#f7e3c3',main:'#d99a3d',accent:'#7a4a21'}
  });
}
function normalizeRecordList(v,defaults){
  return asArray(v).filter(x=>x&&typeof x==='object').map((x,i)=>Object.assign({},defaults||{},x,{id:asText(x.id,'item-'+i)||('item-'+i)}));
}
function weeklyProductionPlan(orders,startISO,days){
  const start=Date.parse(String(startISO||'')+'T00:00:00Z');
  const count=Math.min(14,Math.max(1,parseInt(days)||7));
  if(Number.isNaN(start)) return [];
  return Array.from({length:count},(_,i)=>{
    const date=new Date(start+i*86400000).toISOString().slice(0,10);
    const due=asArray(orders).filter(o=>o&&o.date===date&&o.status!=='تم التسليم');
    const prepDate=new Date(start+(i-1)*86400000).toISOString().slice(0,10);
    return {date,prepDate,orders:due,total:due.reduce((sum,o)=>sum+asNum(o.price),0),
      tasks:due.map(o=>({customer:asText(o.customer),recipe:asText(o.recipe),qty:asText(o.qty),status:asText(o.status,'جديد')}))};
  });
}
function expiryStatus(item,todayISO,warnDays){
  const exp=asText(item&&item.expiry);
  if(!exp) return {state:'none',daysLeft:null,label:'بلا تاريخ صلاحية'};
  const days=daysBetweenISO(todayISO,exp);
  if(Number.isNaN(days)) return {state:'invalid',daysLeft:null,label:'تاريخ صلاحية غير صحيح'};
  const warn=Math.max(0,parseInt(warnDays)||3);
  if(days<0) return {state:'expired',daysLeft:days,label:'فاتت الصلاحية من '+Math.abs(days)+' يوم'};
  if(days===0) return {state:'today',daysLeft:0,label:'تخلص اليوم'};
  if(days<=warn) return {state:'soon',daysLeft:days,label:'بقاو '+days+' يوم للصلاحية'};
  return {state:'ok',daysLeft:days,label:'صالحة، بقاو '+days+' يوم'};
}
function marginPricing(cost,marginPct,competitorPrice,pieces){
  const c=Math.max(0,asNum(cost)),m=Math.max(0,asNum(marginPct,40)),n=Math.max(1,parseInt(pieces)||1);
  const round50=v=>Math.max(50,Math.round(v/50)*50);
  const target=round50(c*(1+m/100)), competitor=asNum(competitorPrice);
  const suggested=competitor>0?round50(Math.max(c*1.15,Math.min(target,competitor*0.98))):target;
  return {cost:c,target,suggested,perPiece:suggested/n,profit:suggested-c,
    marginOnPrice:suggested?Math.round((suggested-c)/suggested*100):0,
    competitor:competitor||null,
    note:competitor>0?(suggested<competitor?'السعر المقترح أقل شوية من المنافس مع الحفاظ على هامش فوق التكلفة.':'السعر المقترح قريب من المنافس أو أعلى؛ برّريه بالجودة والتغليف.'):'ما كانش سعر منافس، الحساب بالهامش برك.'};
}
function catalogQrText(shop,items,url){
  const lines=[asText(shop&&shop.name,'دار موح')+' — قائمة الأسعار'];
  asArray(items).forEach(i=>lines.push(asText(i.name)+(i.price?' — '+i.price+' دج':'')));
  if(shop&&shop.phone) lines.push('للطلب: '+shop.phone);
  if(url) lines.push(url);
  return lines.join('\n');
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = { searchSuggestions, pushRecent, FONT_LEVELS, ingOptional, ingNote, copyIngredient, includedCostPrices, normalizeArabic, scaleQty, formatQty, parseIngredientLine, recipeMatches, convertApprox, calcCost, sortOrders, deliveredTotal, applyFilters, recipeOfDay, ordersStats, catalogText, makeBackup, validateBackup, imageSizePlan, cloneToFamily, monthlySales, topEntries, invoiceTotals, isValidPin, lowStockItems, suggestByIngredients, bigOrderPlan, productionPlan, substitutesFor, smartPrice, remindersList, SUBSTITUTES, GEMINI_MODELS, buildGeminiRequest, aiErrorMessage, parseRecipeJSON, geminiFetch, detectPlatform, extractSharedUrl, searchVideos, RECIPE_JSON_INSTRUCTION, SEASON_LABELS, SEASONAL_BOXES, boxPlan, SEASON_DATES, daysBetweenISO, upcomingSeasons, DEFAULT_ALERT_SETTINGS, smartAlerts, extractStepTimers, formatClock, kitchenConvert, ovenConvert, panArea, panScale, syncBundle, chooseSync, encryptSyncBundle, decryptSyncBundle, syncRowId, supabaseSyncUrl, isQuotaError, isDataImage, isPhotoRef, photoRefFor, familyForStorage, compactNotified, storageBytes, formatBytes, asArray, asObject, normalizeIngredient, normalizeRecipe, normalizeRecordList, weeklyProductionPlan, expiryStatus, marginPricing, catalogQrText };
}

// ===== رسم SVG توضيحي لكل وصفة (بدون صور خارجية) =====
function artSVG(recipe) {
  const a = recipe.art || { shape: "round", bg: "#f7e3c3", main: "#d99a3d", accent: "#7a4a21" };
  const piece = (x, y, s, r) => {
    const t = `transform="translate(${x},${y}) rotate(${r}) scale(${s})"`;
    switch (a.shape) {
      case "diamond": return `<g ${t}><path d="M0,-34 L26,0 L0,34 L-26,0 Z" fill="${a.main}" stroke="${a.accent}" stroke-width="3"/><circle r="6" fill="${a.accent}"/></g>`;
      case "triangle": return `<g ${t}><path d="M0,-32 L30,24 L-30,24 Z" fill="${a.main}" stroke="${a.accent}" stroke-width="3" stroke-linejoin="round"/><circle cy="6" r="5" fill="${a.accent}"/></g>`;
      case "crescent": return `<g ${t}><path d="M-34,14 Q0,-38 34,14 Q16,-6 0,-6 Q-16,-6 -34,14 Z" fill="${a.main}" stroke="${a.accent}" stroke-width="3"/></g>`;
      case "braid": return `<g ${t}><rect x="-14" y="-36" width="28" height="72" rx="14" fill="${a.main}" stroke="${a.accent}" stroke-width="3"/><path d="M-14,-18 L14,-6 M-14,2 L14,14 M-14,22 L14,32" stroke="${a.accent}" stroke-width="4" fill="none"/></g>`;
      case "drop": return `<g ${t}><path d="M0,-38 Q26,-6 22,16 Q18,36 0,36 Q-18,36 -22,16 Q-26,-6 0,-38 Z" fill="${a.main}" stroke="${a.accent}" stroke-width="3"/><circle cy="8" r="6" fill="${a.accent}"/></g>`;
      case "flower": return `<g ${t}>${[0,72,144,216,288].map(d => `<ellipse cx="0" cy="-20" rx="13" ry="20" fill="${a.main}" stroke="${a.accent}" stroke-width="2.5" transform="rotate(${d})"/>`).join("")}<circle r="9" fill="${a.accent}"/></g>`;
      case "slice": return `<g ${t}><path d="M-36,26 L36,26 L0,-34 Z" fill="${a.main}" stroke="${a.accent}" stroke-width="3" stroke-linejoin="round"/><path d="M-20,-2 L20,-2" stroke="${a.accent}" stroke-width="5"/><circle cy="-16" r="8" fill="${a.accent}"/></g>`;
      case "bowl": return `<g ${t}><path d="M-42,-8 A42,30 0 0 0 42,-8 Z" fill="${a.accent}"/><ellipse cy="-8" rx="42" ry="11" fill="${a.main}"/><circle cx="-16" cy="-13" r="5" fill="${a.accent}"/><circle cx="4" cy="-16" r="5" fill="${a.accent}"/><circle cx="20" cy="-12" r="5" fill="${a.accent}"/></g>`;
      case "square": return `<g ${t}><rect x="-30" y="-30" width="60" height="60" rx="9" fill="${a.main}" stroke="${a.accent}" stroke-width="3"/><circle r="7" fill="${a.accent}"/><circle cx="-16" cy="-16" r="4" fill="${a.accent}"/><circle cx="16" cy="16" r="4" fill="${a.accent}"/></g>`;
      default: return `<g ${t}><circle r="34" fill="${a.main}" stroke="${a.accent}" stroke-width="3"/><circle cx="-13" cy="-10" r="5" fill="${a.accent}"/><circle cx="12" cy="-16" r="5" fill="${a.accent}"/><circle cx="4" cy="12" r="5" fill="${a.accent}"/><circle cx="-18" cy="14" r="4" fill="${a.accent}"/></g>`;
    }
  };
  return `<svg viewBox="0 0 400 200" preserveAspectRatio="xMidYMid slice" role="img" aria-label="${recipe.name}">
    <rect width="400" height="200" fill="${a.bg}"/>
    <circle cx="52" cy="36" r="26" fill="#ffffff" opacity=".35"/><circle cx="356" cy="164" r="34" fill="#ffffff" opacity=".3"/>
    <ellipse cx="200" cy="158" rx="150" ry="26" fill="#ffffff" opacity=".75"/>
    <ellipse cx="200" cy="152" rx="132" ry="21" fill="#fdf3e3" stroke="#e5cfa8" stroke-width="2"/>
    ${piece(118, 104, .92, -10)}${piece(200, 88, 1.08, 4)}${piece(282, 104, .92, 12)}
  </svg>`;
}

// صورة حقيقية إن وجدت، وإلا رسم SVG احتياطي
function recipeArtHTML(r) {
  if (r.image && !isPhotoRef(r.image)) return `<img class="recipe-photo" src="${r.image}" alt="${r.name}" loading="lazy" decoding="async" data-art-fallback="${r.id}">`;
  return artSVG(r);
}

// ===== التطبيق =====
if (typeof document !== "undefined") {
  const LS = {
    fav: "halawiyat_favorites", family: "halawiyat_family",
    shopping: "halawiyat_shopping", orders: "halawiyat_orders",
    costs: "halawiyat_costs", notes: "halawiyat_notes",
    theme: "halawiyat_theme", catalog: "halawiyat_catalog",
    customers: "halawiyat_customers", inventory: "halawiyat_inventory",
    shop: "halawiyat_shop", pin: "halawiyat_pin",
    production: "halawiyat_production_done", lastBackup: "halawiyat_last_backup",
    pantry: "halawiyat_pantry", videos: "halawiyat_videos",
    font: "halawiyat_font_level",
    recentSearches: "halawiyat_recent_searches", recentRecipes: "halawiyat_recent_recipes",
    alertSettings: "dar_mouh_alert_settings", notified: "dar_mouh_notified_alerts",
    syncConfig: "dar_mouh_sync_config", syncMeta: "dar_mouh_sync_meta", readyProducts: "dar_mouh_ready_products"
  };
  // طبقة تخزين: لا كتابة عند الفتح، لا تنبيه إلا لحفظ مهم فشل فعلًا.
  // أخطاء الخلفية (بحث أخير/شوهد/إشعارات/حالة مزامنة) صامتة دائمًا،
  // لأن بعض المتصفحات داخل التطبيقات تمنع localStorage أصلًا فترمي خطأ
  // ليس امتلاءً؛ عرض ذلك كـ«امتلأت الذاكرة» عند الفتح كان الخلل.
  const BACKGROUND_KEYS = new Set([LS.recentSearches, LS.recentRecipes, LS.notified,
    LS.syncMeta, LS.lastBackup, LS.theme, LS.font, LS.production,
    "halawiyat_gemini_model"]);
  const NONESSENTIAL_KEYS = [LS.recentSearches, LS.recentRecipes, LS.notified, LS.production];
  const storageCache = new Map();
  const storageLog = [];
  let lastStorageToastAt = 0;
  let syncApplying = false;
  function rawGet(k) {
    if (storageCache.has(k)) return storageCache.get(k);
    let v = null;
    try { v = localStorage.getItem(k); } catch (e) { storageLog.push({ k, op: "get", error: String(e && e.name || e) }); }
    storageCache.set(k, v);
    return v;
  }
  const load = (k, d) => {
    try { const raw = rawGet(k); const v = raw == null ? null : JSON.parse(raw); return v ?? d; }
    catch { return d; }
  };
  function removeStored(k) {
    storageCache.set(k, null);
    try { localStorage.removeItem(k); return true; }
    catch (e) { storageLog.push({ k, op: "remove", error: String(e && e.name || e) }); return false; }
  }
  function compactForKey(k, v) {
    if ((k === LS.recentSearches || k === LS.recentRecipes) && Array.isArray(v)) return v.slice(0, 5);
    if (k === LS.notified && v && typeof v === "object")
      return compactNotified(v, new Date().toISOString().slice(0, 10), 30);
    if (k === LS.production && v && typeof v === "object") {
      const cutoff = new Date(Date.now() - 14 * 86400000).toISOString().slice(0, 10);
      return Object.fromEntries(Object.entries(v).filter(([, d]) => String(d) >= cutoff));
    }
    return v;
  }
  function pruneNonEssential(exceptKey) {
    let freed = 0;
    NONESSENTIAL_KEYS.forEach(k => {
      if (k === exceptKey) return;
      const raw = rawGet(k);
      if (raw) { freed += raw.length; removeStored(k); }
    });
    return freed;
  }
  function storageToast(quota) {
    const now = Date.now();
    if (now - lastStorageToastAt < 30000) return;
    lastStorageToastAt = now;
    const msg = quota
      ? "ما قدرناش نحفظو هذي المرة: ذاكرة المتصفح عامرة. نزّلي نسخة احتياطية من «المزيد» ثم احذفي ما لا تحتاجينه."
      : "ما قدرناش نحفظو هذي المرة: المتصفح منع الحفظ. جرّبي فتح التطبيق في سفاري/كروم مباشرة، أو نزّلي نسخة احتياطية من «المزيد».";
    try { toast(msg, "error"); } catch (e) { console.warn(msg); }
  }
  const save = (k, v, opts) => {
    opts = opts || {};
    const important = opts.important !== undefined ? !!opts.important : !BACKGROUND_KEYS.has(k);
    let serialized;
    try { serialized = JSON.stringify(compactForKey(k, v)); }
    catch (e) {
      storageLog.push({ k, op: "serialize", error: String(e && e.name || e) });
      if (important) storageToast(false);
      return false;
    }
    if (rawGet(k) === serialized) return true; // لا تغير فعلي = لا كتابة
    const attempt = () => { localStorage.setItem(k, serialized); storageCache.set(k, serialized); };
    try { attempt(); }
    catch (e) {
      storageLog.push({ k, op: "set", error: String(e && e.name || e) });
      let recovered = false;
      if (isQuotaError(e)) {
        pruneNonEssential(k);
        try { attempt(); recovered = true; }
        catch (e2) { storageLog.push({ k, op: "retry", error: String(e2 && e2.name || e2) }); }
      }
      if (!recovered) {
        if (important) storageToast(isQuotaError(e));
        return false;
      }
    }
    const noSync = [LS.syncConfig, LS.syncMeta, LS.pin, LS.theme, LS.font,
      LS.recentSearches, LS.recentRecipes, LS.notified, LS.lastBackup, LS.production];
    if (!syncApplying && !noSync.includes(k) && typeof markSyncDirty === "function") markSyncDirty();
    return true;
  };
  // كتابات خلفية ممهّلة: تجمع التكرار ولا تكتب إلا عند تغير فعلي (داخل save)
  const pendingSaves = new Map();
  function saveSoon(k, v, opts) {
    const old = pendingSaves.get(k);
    if (old) clearTimeout(old.timer);
    const saveOpts = opts || { important: false };
    pendingSaves.set(k, { v, opts: saveOpts, timer: setTimeout(() => {
      pendingSaves.delete(k); save(k, v, saveOpts);
    }, 600) });
  }
  function flushPendingSaves() {
    pendingSaves.forEach(({ v, opts, timer }, k) => { clearTimeout(timer); save(k, v, opts); });
    pendingSaves.clear();
  }
  window.addEventListener("pagehide", flushPendingSaves);
  document.addEventListener("visibilitychange", () => { if (document.hidden) flushPendingSaves(); });

  // صور وصفات العائلة في IndexedDB (أوسع بكثير من localStorage)
  let photoDbPromise = null, photoDbUnavailable = false;
  function openPhotoDb() {
    if (photoDbUnavailable || !window.indexedDB) return Promise.resolve(null);
    if (!photoDbPromise) {
      photoDbPromise = new Promise(resolve => {
        let req;
        try { req = indexedDB.open("dar-mouh", 1); }
        catch (e) { photoDbUnavailable = true; resolve(null); return; }
        req.onupgradeneeded = () => {
          if (!req.result.objectStoreNames.contains("photos"))
            req.result.createObjectStore("photos");
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => { photoDbUnavailable = true; resolve(null); };
        req.onblocked = () => resolve(null);
      });
    }
    return photoDbPromise;
  }
  async function idbPhoto(op, id, value) {
    const db = await openPhotoDb();
    if (!db) return op === "get" ? null : false;
    return new Promise(resolve => {
      try {
        const tx = db.transaction("photos", op === "get" ? "readonly" : "readwrite");
        const store = tx.objectStore("photos");
        const req = op === "get" ? store.get(id) : op === "put" ? store.put(value, id) : store.delete(id);
        req.onsuccess = () => resolve(op === "get" ? (req.result || null) : true);
        req.onerror = () => resolve(op === "get" ? null : false);
        tx.onerror = () => resolve(op === "get" ? null : false);
      } catch (e) { resolve(op === "get" ? null : false); }
    });
  }
  // حفظ وصفات العائلة: الصورة تذهب إلى IndexedDB أولًا، ولا يُكتب المرجع
  // في localStorage إلا بعد نجاحها؛ إن تعذّر IndexedDB تبقى الصورة المضغوطة
  // في localStorage كبديل رجوع آمن.
  async function saveFamily(recipes, opts) {
    opts = opts || {};
    const prepared = familyForStorage(recipes);
    if (!prepared.photos.length) return save(LS.family, prepared.recipes, opts);
    let allStored = true;
    for (const photo of prepared.photos) {
      if (!(await idbPhoto("put", photo.id, photo.dataUrl))) { allStored = false; break; }
    }
    if (!allStored) return save(LS.family, recipes, opts);
    return save(LS.family, prepared.recipes, opts);
  }
  async function hydrateFamilyPhotos() {
    let changed = false;
    for (const r of familyRecipes) {
      if (r && isPhotoRef(r.image)) {
        const dataUrl = await idbPhoto("get", r.image.slice(4));
        if (dataUrl) { r.image = dataUrl; changed = true; }
      }
    }
    // ترحيل آمن لصور قديمة base64 ما زالت في localStorage
    if (familyRecipes.some(r => r && isDataImage(r.image))) {
      await saveFamily(familyRecipes, { important: false });
    }
    if (changed && typeof render === "function") render();
    return changed;
  }
  function localStorageUsage() {
    const entries = [];
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k) entries.push([k, localStorage.getItem(k) || ""]);
      }
    } catch (e) { /* متصفح يمنع الوصول */ }
    return { bytes: storageBytes(entries), keys: entries.length };
  }
  async function renderStorageUsage() {
    const box = document.getElementById("storage-usage");
    if (!box) return;
    const local = localStorageUsage();
    let estimate = "";
    try {
      if (navigator.storage && navigator.storage.estimate) {
        const est = await navigator.storage.estimate();
        if (est && est.usage != null)
          estimate = ` مجموع ما يستعمله التطبيق على الجهاز (مع الصور والكاش): نحو ${formatBytes(est.usage)}` +
            (est.quota ? ` من أصل ${formatBytes(est.quota)} متاحة للمتصفح.` : ".");
      }
    } catch (e) { /* اختياري */ }
    box.textContent = `بياناتك النصية في ذاكرة المتصفح: نحو ${formatBytes(local.bytes)} (${local.keys} مفتاحًا).` +
      ` صور وصفاتك تُحفظ في قاعدة صور أوسع (IndexedDB) حتى لا تمتلئ الذاكرة بسرعة.${estimate}`;
  }

  let favorites = asArray(load(LS.fav, [])).map(String);
  let familyRecipes = asArray(load(LS.family, [])).map((r,i)=>normalizeRecipe(Object.assign({},asObject(r),{family:true}),i));
  let shopping = normalizeRecordList(load(LS.shopping, []), {name:"",qty:"",unit:"",done:false});
  let orders = normalizeRecordList(load(LS.orders, []), {customer:"",recipe:"",qty:"",date:"",price:"",deposit:"",status:"جديد"});
  let costs = asObject(load(LS.costs, {}));
  let notes = asObject(load(LS.notes, {}));
  let catalog = asObject(load(LS.catalog, {})); // {recipeId:{selected,price,note}}
  let customers = normalizeRecordList(load(LS.customers, []), {name:"",phone:"",notes:""});
  let inventory = normalizeRecordList(load(LS.inventory, []), {name:"",qty:"0",unit:"غ",alertAt:"0",expiry:""});
  let readyProducts = normalizeRecordList(load(LS.readyProducts, []), {name:"",qty:"",expiry:"",price:""});
  let shop = asObject(load(LS.shop, { name: "دار موح", phone: "" }));
  shop = { name: asText(shop.name,"دار موح") || "دار موح", phone: asText(shop.phone,"") };
  if (!shop.name || shop.name === "حلويات أمي") shop.name = "دار موح"; // ترحيل بالذاكرة فقط، بلا كتابة عند الفتح
  let alertSettings = Object.assign({}, DEFAULT_ALERT_SETTINGS, asObject(load(LS.alertSettings, {})));
  let seasonFilter = "";
  const money = v => formatQty(Math.round(v), "دج") + " دج";
  let tab = "all", query = "";
  let filters = { time: "", difficulty: "", sale: "", sort: "" };
  let current = null, currentServings = 1;
  let cookStep = 0, timer = { left: 0, handle: null };

  const $ = id => document.getElementById(id);
  const allRecipes = () => asArray(typeof RECIPES!=='undefined'?RECIPES:[]).map((r,i)=>normalizeRecipe(r,i)).concat(familyRecipes);
  const catLabel = r => r.family ? "وصفات العائلة 👨‍👩‍👧" : (r.category === "savory" ? "مالحات جزائرية 🍕" : r.category === "dz" ? "جزائرية 🇩🇿" : "عالمية 🌍");
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  // شارة المكون الاختياري (غير الأساسي) مع توضيحه بالدارجة
  const optionalBadgeHTML = ing => ingOptional(ing)
    ? ` <span class="optional-badge" title="${esc(ingNote(ing) || "ماشي لازم")}">اختياري</span>` +
      (ingNote(ing) ? `<small class="ing-note">${esc(ingNote(ing))}</small>` : "")
    : "";

  // --- تنبيهات أنيقة + اهتزاز خفيف + تكبير الخط ---
  const buzz = () => { try { if (navigator.vibrate) navigator.vibrate(15); } catch (e) {} };
  let toastTimer = null;
  function toast(msg, kind) {
    const box = $("toast"); if (!box) { console.warn(msg); return; }
    box.textContent = msg;
    box.className = "toast show" + (kind ? " " + kind : "");
    if (!kind || kind === "success") buzz();
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => box.classList.remove("show"), kind === "error" ? 5200 : 3400);
  }
  let fontLevel = Math.min(2, Math.max(0, parseInt(load(LS.font, 0)) || 0));
  function applyFont() {
    document.documentElement.style.fontSize = FONT_LEVELS[fontLevel] + "px";
    document.documentElement.dataset.fontLevel = String(fontLevel);
    document.querySelectorAll("[data-font-level]").forEach(b =>
      b.classList.toggle("active", parseInt(b.dataset.fontLevel) === fontLevel));
    const fb = $("font-toggle");
    if (fb) fb.textContent = ["🔤 خط عادي", "🔤 خط كبير", "🔤 خط أكبر"][fontLevel];
  }
  function setFontLevel(n) {
    fontLevel = Math.min(2, Math.max(0, n));
    save(LS.font, fontLevel); applyFont();
  }
  $("font-toggle").addEventListener("click", () => {
    setFontLevel((fontLevel + 1) % 3);
    toast("حجم الخط: " + ["عادي", "كبير", "أكبر"][fontLevel] + " 🔤");
  });
  document.querySelectorAll("[data-font-level]").forEach(b =>
    b.addEventListener("click", () => setFontLevel(parseInt(b.dataset.fontLevel))));
  applyFont();

  // --- التنقل ---
  function setTab(next) {
    tab = next;
    document.querySelectorAll(".tab").forEach(t => { const on = t.dataset.tab === tab; t.classList.toggle("active", on); if (on) t.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" }); });
    document.querySelectorAll("#bottom-nav [data-nav]").forEach(b =>
      b.classList.toggle("active", b.dataset.nav === tab));
    render();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  // --- وصفة اليوم ---
  function currentAlerts() {
    return smartAlerts({ orders, inventory, readyProducts, lastBackupISO: load(LS.lastBackup, ""),
      today: new Date().toISOString().slice(0, 10),
      tomorrow: new Date(Date.now() + 86400000).toISOString().slice(0, 10),
      now: new Date(), settings: alertSettings });
  }
  function renderReminders() {
    const list = currentAlerts();
    $("reminders").innerHTML = list.slice(0, 4).map(r =>
      `<button class="reminder ${r.kind}" data-alert-tab="${r.tab || "alerts"}"><b>${esc(r.title)}</b><span>${esc(r.text)}</span></button>`).join("");
    const badge = $("alerts-count");
    if (badge) { badge.textContent = String(list.length); badge.classList.toggle("hidden", !list.length); }
    maybeBrowserNotify(list);
  }
  let recentRecipes = asArray(load(LS.recentRecipes, [])).map(String).slice(0, 5);
  function renderRecentViewed() {
    const box = $("recent-viewed");
    const list = recentRecipes.map(id => allRecipes().find(r => r.id === id)).filter(Boolean).slice(0, 5);
    if (!list.length) { box.classList.add("hidden"); box.innerHTML = ""; return; }
    box.innerHTML = `<h3 class="recent-title">👀 شفتيهم مؤخرًا</h3>
      <div class="recent-row">${list.map(r => `
        <button class="recent-chip" data-recent-open="${r.id}">
          ${r.image && !isPhotoRef(r.image) ? `<img src="${r.image}" alt="" loading="lazy" decoding="async">` : `<span class="recent-emoji">🧁</span>`}
          <span>${esc(r.name)}</span>
        </button>`).join("")}</div>`;
    box.classList.remove("hidden");
  }
  $("recent-viewed").addEventListener("click", e => {
    const b = e.target.closest("[data-recent-open]"); if (!b) return;
    openDetail(allRecipes().find(r => r.id === b.dataset.recentOpen));
  });
  let rodCacheKey = "";
  function renderRecipeOfDay() {
    renderReminders();
    renderRecentViewed();
    const r = recipeOfDay(allRecipes(), new Date());
    if (!r) { $("recipe-of-day").innerHTML = ""; return; }
    const rodKey = r.id + "|" + new Date().toDateString();
    if (rodKey === rodCacheKey && $("recipe-of-day").innerHTML) return;
    rodCacheKey = rodKey;
    $("recipe-of-day").innerHTML = `
      <div class="rod-art">${recipeArtHTML(r)}</div>
      <div class="rod-body">
        <span class="rod-label">🌟 وصفة اليوم</span>
        <h2>${esc(r.name)}</h2>
        <p>${esc(r.desc || "وصفة من وصفات العائلة، محفوظة بحب.")}</p>
        <div class="meta"><span>⏱ ${r.time} دقيقة</span><span>📊 ${esc(r.difficulty)}</span></div>
        <button class="btn-primary" data-open="${r.id}">افتحي وصفة اليوم</button>
      </div>`;
  }

  // --- الشبكة ---
  function render() {
    const isPanel = ["shopping", "orders", "secrets", "catalog", "more", "business", "pantry", "bigorder", "ai", "videos", "kitchen", "alerts"].includes(tab);
    $("shopping-view").classList.toggle("hidden", tab !== "shopping");
    $("orders-view").classList.toggle("hidden", tab !== "orders");
    $("secrets-view").classList.toggle("hidden", tab !== "secrets");
    $("catalog-view").classList.toggle("hidden", tab !== "catalog");
    $("business-view").classList.toggle("hidden", tab !== "business");
    $("pantry-view").classList.toggle("hidden", tab !== "pantry");
    $("bigorder-view").classList.toggle("hidden", tab !== "bigorder");
    $("ai-view").classList.toggle("hidden", tab !== "ai");
    $("videos-view").classList.toggle("hidden", tab !== "videos");
    $("more-view").classList.toggle("hidden", tab !== "more");
    $("seasonal-view").classList.toggle("hidden", tab !== "seasonal");
    $("kitchen-view").classList.toggle("hidden", tab !== "kitchen");
    $("alerts-view").classList.toggle("hidden", tab !== "alerts");
    $("grid").classList.toggle("hidden", isPanel);
    document.querySelector(".search-row").classList.toggle("hidden", isPanel);
    $("filters").classList.toggle("hidden", isPanel);
    $("hero").classList.toggle("hidden", isPanel || tab !== "all" || !!query);
    if (tab === "all" && !query) renderRecipeOfDay();
    if (tab === "shopping") { renderShopping(); $("empty").classList.add("hidden"); return; }
    if (tab === "orders") { renderOrders(); $("empty").classList.add("hidden"); return; }
    if (tab === "secrets") { renderSecrets(); $("empty").classList.add("hidden"); return; }
    if (tab === "catalog") { renderCatalog(); $("empty").classList.add("hidden"); return; }
    if (tab === "business") { renderBusiness(); $("empty").classList.add("hidden"); return; }
    if (tab === "pantry") { renderPantry(); $("empty").classList.add("hidden"); return; }
    if (tab === "bigorder") { renderBigOrder(); $("empty").classList.add("hidden"); return; }
    if (tab === "ai") { renderAI(); $("empty").classList.add("hidden"); return; }
    if (tab === "videos") { renderVideos(); $("empty").classList.add("hidden"); return; }
    if (tab === "more") { renderSyncUI(); renderStorageUsage(); $("empty").classList.add("hidden"); return; }
    if (tab === "kitchen") { $("empty").classList.add("hidden"); return; }
    if (tab === "alerts") { renderAlertsCenter(); $("empty").classList.add("hidden"); return; }
    if (tab === "seasonal") renderSeasonalBoxes();
    let list = applyFilters(allRecipes().filter(r => recipeMatches(r, tab, query, favorites)), filters);
    if (tab === "seasonal" && seasonFilter) list = list.filter(r => (r.seasons || []).includes(seasonFilter));
    $("grid").innerHTML = list.map(r => `
      <article class="card">
        <div class="art" data-open="${r.id}" role="button" tabindex="0" aria-label="افتحي ${esc(r.name)}">${recipeArtHTML(r)}${r.secretBadge ? `<span class="secret-badge">🤫 وصفة سرية</span>` : ""}${r.trending ? `<span class="trending-badge">🔥 رائجة</span>` : ""}${(r.seasons || []).length ? `<span class="season-badge">${r.seasons.map(x => SEASON_LABELS[x] || x).join(" · ")}</span>` : ""}</div>
        <div class="card-body">
          <h3 data-open="${r.id}" role="button" tabindex="0">${esc(r.name)}</h3>
          <p class="desc">${esc(r.desc || "وصفة من وصفات العائلة، محفوظة بحب.")}</p>
          <div class="meta">
            <span>${catLabel(r)}</span><span>⏱ ${r.time} دقيقة</span>
            <span>📊 ${esc(r.difficulty)}</span><span>👥 ${r.servings}</span>
            ${r.yield ? `<span>🧁 المردود ${r.yield.pieces} ${esc(r.yield.unit)}</span>` : ""}
          </div>
          <div class="card-actions">
            <button class="btn-primary open" data-open="${r.id}">افتحي الوصفة</button>
            <button class="fav-btn ${favorites.includes(r.id) ? "on" : ""}" data-fav="${r.id}"
              aria-label="المفضلة" title="المفضلة">${favorites.includes(r.id) ? "❤️" : "🤍"}</button>
            ${r.family ? `<button class="del-btn" data-edit="${r.id}" aria-label="تعديل" title="عدّلي وصفتك">✏️</button>
            <button class="del-btn" data-del="${r.id}" aria-label="حذف" title="حذف الوصفة">🗑</button>` : ""}
          </div>
        </div>
      </article>`).join("");
    const empty = $("empty");
    if (!list.length) {
      empty.classList.remove("hidden");
      empty.innerHTML = tab === "family"
        ? `<div class="empty-box"><div class="empty-icon">👨‍👩‍👧</div><p>لا توجد وصفات عائلة بعد 🌸<br>أضيفي أول وصفة من وصفاتك الخاصة.</p><button class="btn-primary big" data-add-family>➕ أضيفي وصفة</button></div>`
        : tab === "fav"
        ? `<div class="empty-box"><div class="empty-icon">❤️</div><p>لا توجد وصفات مفضلة بعد ❤️<br>اضغطي القلب على أي وصفة تعجبك وتلقايها هنا.</p><button class="btn-primary" data-goto="dz">تصفحي الوصفات 🧁</button></div>`
        : `<div class="empty-box"><div class="empty-icon">🔍</div><p>ما لقينا حتى وصفة بهذا الاسم 🔍<br>جرّبي كلمة أخرى ولا امسحي البحث والفلاتر.</p><button class="btn-primary" data-clear-search>امسحي البحث والفلاتر</button></div>`;
    } else empty.classList.add("hidden");
  }

  $("tabs").addEventListener("click", e => {
    const b = e.target.closest("[data-tab]"); if (!b) return;
    setTab(b.dataset.tab);
  });
  $("bottom-nav").addEventListener("click", e => {
    const b = e.target.closest("[data-nav]"); if (!b) return;
    setTab(b.dataset.nav);
  });
  let recentSearches = asArray(load(LS.recentSearches, [])).map(String).slice(0, 5);
  function rememberSearch(text) {
    const v = String(text || "").trim();
    if (v.length < 2) return;
    recentSearches = pushRecent(recentSearches, v, 5);
    saveSoon(LS.recentSearches, recentSearches);
  }
  function renderSuggestions() {
    const box = $("search-suggestions");
    const items = searchSuggestions(allRecipes(), query, recentSearches, 6);
    if (!items.length) { box.classList.add("hidden"); box.innerHTML = ""; return; }
    box.innerHTML =
      (!query.trim() ? `<div class="suggest-head">🕐 آخر عمليات بحث
        <button type="button" class="suggest-clear" data-clear-recent>مسح</button></div>` : "") +
      items.map(it => `<button type="button" class="suggest-item" role="option"
        data-suggest="${esc(it.text)}" ${it.id ? `data-suggest-open="${it.id}"` : ""}>
        <span>${it.kind === "recent" ? "🕐" : it.kind === "recipe" ? "🧁" : "🥄"}</span>${esc(it.text)}
        ${it.kind === "ingredient" ? `<small>مكون</small>` : ""}</button>`).join("");
    box.classList.remove("hidden");
  }
  function hideSuggestions() { $("search-suggestions").classList.add("hidden"); }
  let searchTimer = null;
  $("search").addEventListener("input", e => {
    query = e.target.value;
    renderSuggestions();
    clearTimeout(searchTimer);
    searchTimer = setTimeout(render, 120); // تقليل إعادة الرسم أثناء الكتابة
  });
  $("search").addEventListener("focus", renderSuggestions);
  $("search").addEventListener("keydown", e => {
    if (e.key === "Enter") { rememberSearch(query); hideSuggestions(); render(); }
    if (e.key === "Escape") hideSuggestions();
  });
  document.addEventListener("click", e => {
    if (!e.target.closest(".search-wrap")) hideSuggestions();
  });
  $("search-suggestions").addEventListener("click", e => {
    if (e.target.closest("[data-clear-recent]")) {
      recentSearches = []; removeStored(LS.recentSearches); hideSuggestions(); return;
    }
    const b = e.target.closest("[data-suggest]"); if (!b) return;
    query = b.dataset.suggest; $("search").value = query;
    rememberSearch(query); hideSuggestions(); render();
    if (b.dataset.suggestOpen) {
      const r = allRecipes().find(x => x.id === b.dataset.suggestOpen);
      if (r) openDetail(r);
    }
  });
  $("filter-time").addEventListener("change", e => { filters.time = e.target.value; render(); });
  $("filter-diff").addEventListener("change", e => { filters.difficulty = e.target.value; render(); });
  $("filter-sale").addEventListener("change", e => { filters.sale = e.target.value; render(); });
  $("filter-sort").addEventListener("change", e => { filters.sort = e.target.value; render(); });
  $("empty").addEventListener("click", e => {
    if (e.target.closest("[data-add-family]")) openWizard(null);
    else if (e.target.closest("[data-clear-search]")) {
      query = ""; $("search").value = "";
      filters = { time: "", difficulty: "", sale: "", sort: "" };
      ["filter-time", "filter-diff", "filter-sale", "filter-sort"].forEach(id => { $(id).value = ""; });
      render();
    }
  });
  document.addEventListener("click", e => {
    const open = e.target.closest("[data-open]");
    if (open && !e.target.closest("#grid,#recipe-of-day")) {
      const r = allRecipes().find(x => x.id === open.dataset.open);
      if (r) openDetail(r); else toast("ما لقيناش هذي الوصفة.", "warn");
    }
  });
  // أزرار الحالات الفارغة في اللوحات
  document.addEventListener("click", e => {
    const goto = e.target.closest("[data-goto]");
    if (goto) { setTab(goto.dataset.goto); return; }
    if (e.target.closest("[data-focus-order]")) {
      const el = document.querySelector('#order-form [name="customer"]');
      if (el) { el.scrollIntoView({ behavior: "smooth", block: "center" }); el.focus(); }
    }
    if (e.target.closest("[data-focus-video]")) {
      const el = $("video-url");
      if (el) { el.scrollIntoView({ behavior: "smooth", block: "center" }); el.focus(); }
    }
  });
  document.querySelector(".shortcuts").addEventListener("click", e => {
    const b = e.target.closest("[data-shortcut]"); if (!b) return;
    if (b.dataset.shortcut === "wizard") openWizard(null);
    else setTab(b.dataset.shortcut);
  });
  $("recipe-of-day").addEventListener("click", e => {
    const open = e.target.closest("[data-open]"); if (!open) return;
    openDetail(allRecipes().find(r => r.id === open.dataset.open));
  });

  document.addEventListener("keydown", e => {
    if ((e.key === "Enter" || e.key === " ") && e.target.matches && e.target.matches("[data-open]")) {
      e.preventDefault();
      const r = allRecipes().find(x => x.id === e.target.dataset.open);
      if (r) openDetail(r);
    }
    if (e.key === "Escape") ["detail","cook","addform","labelform"].forEach(id => { const el=$(id); if(el) el.classList.add("hidden"); });
  });
  $("grid").addEventListener("click", e => {
    const open = e.target.closest("[data-open]"), fav = e.target.closest("[data-fav]"),
      del = e.target.closest("[data-del]"), edit = e.target.closest("[data-edit]");
    if (fav) {
      const id = fav.dataset.fav;
      favorites = favorites.includes(id) ? favorites.filter(f => f !== id) : favorites.concat(id);
      save(LS.fav, favorites); render();
    } else if (del) {
      const r = familyRecipes.find(x => x.id === del.dataset.del);
      if (r && confirm(`حذف وصفة «${r.name}» نهائيًا؟`)) {
        familyRecipes = familyRecipes.filter(x => x.id !== r.id);
        favorites = favorites.filter(f => f !== r.id);
        saveFamily(familyRecipes); save(LS.fav, favorites);
        idbPhoto("delete", r.id);
        render();
      }
    } else if (edit) {
      openWizard(familyRecipes.find(x => x.id === edit.dataset.edit));
    } else if (open) {
      openDetail(allRecipes().find(r => r.id === open.dataset.open));
    }
  });

  // --- التفاصيل والتحجيم ---
  function ingredientsHTML(r, servings) {
    return r.ingredients.map(ing => {
      const [qty, unit, name] = ing;
      const q = scaleQty(qty, r.servings, servings);
      const conv = convertApprox(q, unit, name);
      return `<li class="${ingOptional(ing) ? "ing-optional" : ""}"><span>${esc(name)}${optionalBadgeHTML(ing)}</span><span class="qty">${formatQty(q, unit)} ${esc(unit)}${conv ? `<small>${conv}</small>` : ""}</span></li>`;
    }).join("");
  }
  // --- الطريقة والتزيين بالصور خطوة بخطوة (7 وصفات رائدة) ---
  const STEP_PHOTOS = {
    makrout: [
      "افركي السميد المتوسط مع السمن الدافي (ماشي سخون) بكفيك حتى كل حبة تتغلف: كمشة مضغوطة تتماسك وتتفتت بلمسة، وغطيه يرتاح ساعة.",
      "اعجني التمر مع القرفة وماء الزهر وشكليه صبعان طوال ورقاق.",
      "رشي الماء وماء الزهر ملعقة ملعقة ولمّي بالكف بلا عجن حتى تولي طرية ما تلصقش وما تتشققش، من بعد حليها مستطيل 1 سم، لفي على صبع التمر وقطعي معينات مايلين.",
      "زيّني كل حبة بـ pince à décorer — ملقط التزيين، قرصات صغيرة على الوجه.",
      "اقلي في زيت سخون على نار متوسطة حتى تولي الحبات ذهبية من الجهتين.",
      "غطسي وهي سخونة في العسل الدافي، رشي سمسم محمص وقدميها تلمع."
    ],
    baklawa: [
      "خلطي اللوز والجوز مع السكر والقرفة وماء الزهر حتى يترطب شوية برك.",
      "حطي أوراق الفيلو ورقة بورقة في الصينية، وكل ورقة ادهنيها بالسمن.",
      "فرقي الحشو بالتساوي وغطيه بباقي الأوراق مدهونة وحدة بوحدة.",
      "قطعي معينات بموس حاد قبل الفور، واغرسي حبة لوز في وسط كل قطعة.",
      "طيبي على 170° حتى تولي ذهبية ومقرمشة، الطبقات باينة ومورقة.",
      "اسقي بالعسل الدافي غير تخرج، وخليها تشرب وتبرد قبل التقديم في العلبة."
    ],
    "kalb-ellouz": [
      "وجدي الشربات في الأول وخليه يبرد، والسميد والسكر واجدين بجنبو.",
      "افركي السميد مع السمن، زيدي اللبن ولمّي بلا عجن، وخليه يشرب ساعة.",
      "حطي نصف الخليط، طبقة اللوز المرحي، ومن بعد النصف الثاني وسوي السطح.",
      "قطعي مربعات بموس مبلول، وحطي حبة لوز في وسط كل مربع.",
      "طيبي على 180° حتى يحمر الوجه مليح ويولي ذهبي غامق.",
      "اسقي بالشربات البارد على مراحل وهي سخونة، وخليها تشرب ساعات."
    ],
    tcharak: [
      "لمّي الفرينة والسكر والسمن وصفار البيض بماء الزهر، بلا ما تعجني بقوة.",
      "خلطي اللوز والسكر وماء الزهر وشكلي الحشو صبعان صغار.",
      "حلي العجينة، حطي الحشو ولفي، وقوسيها هلال وسكري الطرفين مليح.",
      "رتّبي الهلالات في الصينية كلها مقوسة في نفس الاتجاه، كيما موجة وحدة.",
      "طيبي على 170° وخليه فاتح تقريبًا، ما لازمش يتحمر.",
      "فوتيه وهو دافي في ماء زهر خفيف، وغلفيه بسخاء بالسكر الناعم."
    ],
    arayech: [
      "اعجني الفرينة والسمن بماء الزهر حتى تولي عجينة طرية وملساء، وخليها ترتاح.",
      "خلطي اللوز والسكر وماء الزهر وشكلي الحشوة كويرات صغار.",
      "حلي العجينة رقيقة، قطعي دوائر، وغلقي على الكويرة بثلاثة أطراف مدببة.",
      "قرصي الأطراف الثلاثة بصبعيك باش يبان الشكل، ورتّبي الحبات بمسافة بيناتهم.",
      "طيبي على 170° بلا ما تتلون، وضربي طلاء السكر وبياض البيض حتى يلمع.",
      "غطسي الحبة باردة في الطلاء، وزيّني بوردة صغيرة ولؤلؤة في الوسط."
    ],
    mkhabez: [
      "خلطي اللوز والسكر الناعم والبيض وماء الزهر حتى تولي عجينة لوز طرية.",
      "حليها بسماكة 1.5 سم وقطعي بقوالب الأشكال: معين ووردة وهلال.",
      "رتّبي الأشكال في الصينية بمسافة صغيرة، واجمعي البقايا وعاودي حليها.",
      "طيبي على 160° وقت قصير برك، باش يبقى طري وفاتح.",
      "غطسي الحبات وهم باردين في طلاء السكر والليمون، وخلي الزايد يقطر.",
      "زيّني بوردة عجينة سكر ولؤلؤة في الوسط، ورتّبي في قوالب ورقية داخل العلبة."
    ],
    dziriyat: [
      "اعجني الفرينة والسمن والبيض بماء الزهر حتى تولي عجينة طرية وملسة.",
      "خلطي اللوز والسكر والقرفة وماء الزهر والبيض حتى تولي حشوة شادة روحها.",
      "لبسي قوالب التارت الصغار بالعجينة، وجعدي الحواف بـ pince à décorer — ملقط التزيين بتلات منتظمة.",
      "عمري كل سلة حتى ثلاثة أرباعها، ارسمي خطوط شعاعية وحطي لوزة واقفة في القلب.",
      "طيبي على 170° حتى يوليو الحواف ذهبيين والحشوة تشد روحها.",
      "ادهني الوجه بالعسل الدافي للمعان، ورتّبي في قوالب ورقية بيضاء وذهبية."
    ]
  };
  function stepPhotosHTML(r) {
    const caps = STEP_PHOTOS[r.id];
    if (!caps) return "";
    return `<div class="pro-box step-photos-box"><h3>📸 الطريقة والتزيين بالصور خطوة بخطوة</h3>
      <p class="hint">اضغطي على أي صورة باش تكبر وتشوفي التفاصيل مليح.</p>
      <div class="step-photos">${caps.map((c, i) => `
        <figure class="step-photo">
          <button type="button" class="step-photo-btn" data-step-photo="${i}" aria-label="تكبير صورة الخطوة ${i + 1}">
            <img src="images/steps/${r.id}-${i + 1}.jpg" alt="${esc(r.name)} — الخطوة ${i + 1}" loading="lazy" decoding="async">
            <span class="step-photo-num">${i + 1}</span>
          </button>
          <figcaption><b>الخطوة ${i + 1}:</b> ${esc(c)}</figcaption>
        </figure>`).join("")}</div></div>`;
  }
  function openStepPhoto(r, idx) {
    const caps = STEP_PHOTOS[r.id] || [];
    let lb = $("photo-lightbox");
    if (!lb) {
      lb = document.createElement("div");
      lb.id = "photo-lightbox"; lb.className = "photo-lightbox hidden";
      lb.setAttribute("role", "dialog"); lb.setAttribute("aria-modal", "true");
      document.body.appendChild(lb);
    }
    const show = (i) => {
      i = Math.max(0, Math.min(caps.length - 1, i));
      lb.innerHTML = `<button class="photo-lb-close" aria-label="إغلاق">✕</button>
        <figure><img src="images/steps/${r.id}-${i + 1}.jpg" alt="${esc(r.name)} — الخطوة ${i + 1}">
        <figcaption><b>الخطوة ${i + 1} من ${caps.length}:</b> ${esc(caps[i])}</figcaption></figure>
        <div class="photo-lb-nav">
          <button class="btn-soft" data-lb="-1" ${i === 0 ? "disabled" : ""}>⬅ السابق</button>
          <button class="btn-primary" data-lb="1" ${i === caps.length - 1 ? "disabled" : ""}>التالي ➡</button>
        </div>`;
      lb.querySelector(".photo-lb-close").addEventListener("click", () => lb.classList.add("hidden"));
      lb.querySelectorAll("[data-lb]").forEach(b => b.addEventListener("click", () => show(i + Number(b.dataset.lb))));
    };
    lb.onclick = (e) => { if (e.target === lb) lb.classList.add("hidden"); };
    show(idx);
    lb.classList.remove("hidden");
  }
  function openDetail(rawRecipe) {
    const r = rawRecipe ? normalizeRecipe(rawRecipe, 0) : null;
    if (!r) { toast("ما لقيناش هذي الوصفة، يمكن تحذفت. ارجعي للقائمة وجرّبي أخرى.", "warn"); return; }
    try { openDetailUnsafe(r); }
    catch (err) {
      console.error("openDetail", err);
      const box = $("detail-content");
      if (box) box.innerHTML = `<button class="btn-soft back-btn" id="detail-error-back">⬅ رجوع للوصفات</button>
        <div class="empty-box"><div class="empty-icon">🌸</div>
        <h2>${esc(r.name)}</h2><p>صرا خلل صغير كي فتحنا الوصفة، بصح بياناتك ما ضاعتش. ارجعي للقائمة وافتحيها مرة أخرى، وإلا عدّليها من وصفات العائلة.</p>
        <h3>المواد</h3><ul class="ingredients">${r.ingredients.map(i=>`<li><span>${esc(i[2])}</span><span class="qty">${esc(i[0])} ${esc(i[1])}</span></li>`).join("")}</ul>
        <h3>الطريقة</h3><ol class="steps">${r.steps.map(x=>`<li>${esc(x)}</li>`).join("")}</ol></div>`;
      $("detail").classList.remove("hidden"); $("detail").scrollTop = 0;
      const back = $("detail-error-back");
      if (back) back.addEventListener("click", () => $("detail").classList.add("hidden"));
    }
  }
  function openDetailUnsafe(r) {
    current = r; currentServings = r.servings;
    recentRecipes = pushRecent(recentRecipes, r.id, 5);
    saveSoon(LS.recentRecipes, recentRecipes);
    $("detail-content").innerHTML = `
      <button class="btn-soft back-btn" id="detail-back">⬅ رجوع للوصفات</button>
      <div class="detail-art">${recipeArtHTML(r)}${r.secretBadge ? `<span class="secret-badge">🤫 وصفة سرية</span>` : ""}${r.trending ? `<span class="trending-badge">🔥 رائجة</span>` : ""}</div>
      <h2>${esc(r.name)}</h2>
      <p class="desc" style="color:var(--muted);line-height:1.8">${esc(r.desc || "وصفة من وصفات العائلة.")}</p>
      <div class="meta"><span>${catLabel(r)}</span><span>⏱ ${r.time} دقيقة</span><span>📊 ${esc(r.difficulty)}</span>${(r.seasons || []).map(x => `<span>${SEASON_LABELS[x] || esc(x)}</span>`).join("")}</div>
      <div class="servings-row">
        <strong>👥 عدد الأشخاص:</strong>
        <button class="stepper" id="srv-minus" aria-label="إنقاص">−</button>
        <span class="num" id="srv-num">${currentServings}</span>
        <button class="stepper" id="srv-plus" aria-label="زيادة">+</button>
        <span class="hint">المقادير تتعدل وحدها</span>
      </div>
      <h3>🧾 المواد (المكونات والأدوات)</h3>
      <p class="hint">المقادير بالأوزان الدقيقة للدفعة الأساسية${r.yield ? ` — المردود: ${r.yield.pieces} ${esc(r.yield.unit)} (${esc(r.yield.weight)})` : ""}. البيضة نحو 50 غ، الصفار 18 غ، البياض 30 غ.${r.ingredients.some(ingOptional) ? ` اللي عليه شارة <span class="optional-badge">اختياري</span> ماشي لازم: الوصفة تنجح بلاه.` : ""}</p>
      <ul class="ingredients" id="ing-list">${ingredientsHTML(r, currentServings)}</ul>
      ${r.tools && r.tools.length ? `<div class="pro-box"><h3>🔧 الأدوات اللازمة</h3>
        <ul class="secrets-list">${r.tools.map(t => `<li>${esc(t)}</li>`).join("")}</ul></div>` : ""}
      <h3>👩‍🍳 الطريقة</h3>
      <ol class="steps">${r.steps.map(s => `<li>${esc(s)}</li>`).join("")}</ol>
      ${r.decoration && r.decoration.length ? `<div class="pro-box decoration-box"><h3>🎀 التزيين والتقديم</h3>
        <ol class="steps decoration-steps">${r.decoration.map(d => `<li>${esc(d)}</li>`).join("")}</ol></div>` : ""}
      ${stepPhotosHTML(r)}
      ${r.checks && r.checks.length ? `<div class="pro-box"><h3>🎯 ضبط الجودة وأخطاء شائعة</h3>
        <ul class="secrets-list">${r.checks.map(c => `<li>${esc(c)}</li>`).join("")}</ul></div>` : ""}
      ${r.qualityWarnings && r.qualityWarnings.length ? `<div class="pro-box quality-box"><h3>⚠️ ردي بالك: أخطاء تخسّر الجودة</h3>
        <ul class="secrets-list">${r.qualityWarnings.map(c => `<li>${esc(c)}</li>`).join("")}</ul></div>` : ""}
      ${r.result ? `<div class="pro-box result-box"><h3>🏆 النتيجة</h3>
        <p style="line-height:1.9">${esc(r.result)}</p>
        ${r.yield ? `<p><b>المردود:</b> ${r.yield.pieces} ${esc(r.yield.unit)} — ${esc(r.yield.weight)}</p>` : ""}
        ${r.shelfLife ? `<p><b>الحفظ:</b> ${esc(r.shelfLife)}</p>` : ""}
      </div>` : ""}
      ${r.video ? `<div class="video-box">
        <h3>🎬 شاهدي الطريقة بالفيديو</h3>
        <div class="video-frame"><iframe src="https://www.youtube-nocookie.com/embed/${r.video}" title="فيديو ${esc(r.name)}" loading="lazy" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe></div>
        <a class="btn-soft video-link" href="https://www.youtube.com/watch?v=${r.video}" target="_blank" rel="noopener">▶ شاهد الفيديو على يوتيوب</a>
      </div>` : ""}
      ${r.secrets && r.secrets.length ? `<div class="pro-box secrets-box">
        <h3>🤫 سر المحترفين</h3>
        <ul class="secrets-list">${r.secrets.map(s => `<li>${esc(s)}</li>`).join("")}</ul>
      </div>` : ""}
      ${r.videoUrl ? `<div class="pro-box"><h3>🎬 فيديو هذه الوصفة</h3>
        <a class="btn-soft video-link" href="${esc(r.videoUrl)}" target="_blank" rel="noopener">افتحي الفيديو ↗</a></div>` : ""}
      ${substitutesFor(r).length ? `<details class="pro-box fold">
        <summary>🔄 بدائل المكونات</summary>
        <ul class="secrets-list">${substitutesFor(r).map(s => `<li>${esc(s)}</li>`).join("")}</ul>
      </details>` : ""}
      <div class="detail-actions">
        <button class="btn-primary" id="start-cook">👩‍🍳 ابدئي وضع الطبخ</button>
        <button class="btn-soft" id="detail-fav">${favorites.includes(r.id) ? "❤️ في المفضلة" : "🤍 أضيفي للمفضلة"}</button>
        <button class="btn-soft" id="detail-shopping">🛒 أضيفي المكونات لقائمة التسوق</button>
        <button class="btn-soft" id="detail-print">🖨 طباعة الوصفة</button>
        <button class="btn-soft" id="detail-share">📤 مشاركة</button>
        <button class="btn-soft" id="detail-label">🏷 ملصق للعلبة</button>
        ${r.family
          ? `<button class="btn-soft" id="detail-edit">✏️ عدّلي وصفتك</button>`
          : `<button class="btn-soft" id="detail-copy">👨‍👩‍👧 انسخيها وعدّليها على ذوقك</button>`}
      </div>

      <div class="pro-box" id="pan-scaler-box">
        <h3>📐 تحويل مقادير بين قوالب/صواني</h3>
        <p class="hint">اكتبي أبعاد قالب الوصفة والقالب الجديد بالسم. إلا خليتي العرض 0، الحساب دائري بالقطر.</p>
        <div class="form-row">
          <label>قالب الوصفة — قطر/طول<input id="detail-pan-from-a" type="number" min="1" step="any" class="wiz-input" value="22"></label>
          <label>عرضه<input id="detail-pan-from-b" type="number" min="0" step="any" class="wiz-input" value="0"></label>
          <label>القالب الجديد — قطر/طول<input id="detail-pan-to-a" type="number" min="1" step="any" class="wiz-input" value="26"></label>
          <label>عرضه<input id="detail-pan-to-b" type="number" min="0" step="any" class="wiz-input" value="0"></label>
        </div>
        <div id="detail-pan-result" class="conv-result" aria-live="polite"></div>
      </div>
      <div class="pro-box" id="cost-box"></div>

      <div class="pro-box">
        <h3>⭐ التقييم والملاحظات</h3>
        <div class="stars" id="stars">${[1,2,3,4,5].map(n =>
          `<button data-star="${n}" aria-label="${n} نجوم">★</button>`).join("")}</div>
        <textarea class="note-area" id="recipe-note" rows="3"
          placeholder="اكتبي ملاحظاتك…"></textarea>
        <button class="btn-soft" id="save-note" style="margin-top:10px">💾 حفظ الملاحظة</button>
      </div>

      <details class="pro-box fold">
        <summary>🥄 تحويلات سريعة</summary>
        <table class="convert-table">
          <tr><td>1 كوب دقيق</td><td>≈ 120 غ</td><td>1 كوب سكر</td><td>≈ 200 غ</td></tr>
          <tr><td>1 كوب سميد</td><td>≈ 160 غ</td><td>1 كوب زبدة/سمن</td><td>≈ 220 غ</td></tr>
          <tr><td>1 كوب لوز مطحون</td><td>≈ 100 غ</td><td>1 كوب حليب/ماء</td><td>= 240 مل</td></tr>
          <tr><td>ملعقة كبيرة</td><td>= 15 مل</td><td>ملعقة صغيرة</td><td>= 5 مل</td></tr>
        </table>
      </details>`;
    $("detail").classList.remove("hidden");
    $("detail").scrollTop = 0;
    $("detail-back").addEventListener("click", () => {
      $("detail").classList.add("hidden");
      renderRecentViewed();
    });
    document.querySelectorAll("[data-step-photo]").forEach(b =>
      b.addEventListener("click", () => openStepPhoto(r, Number(b.dataset.stepPhoto))));
    const upd = () => { $("srv-num").textContent = currentServings; $("ing-list").innerHTML = ingredientsHTML(r, currentServings); };
    $("srv-plus").addEventListener("click", () => { currentServings = Math.min(100, currentServings + 1); upd(); });
    $("srv-minus").addEventListener("click", () => { currentServings = Math.max(1, currentServings - 1); upd(); });
    $("start-cook").addEventListener("click", () => openCook(r));
    $("detail-fav").addEventListener("click", e => {
      favorites = favorites.includes(r.id) ? favorites.filter(f => f !== r.id) : favorites.concat(r.id);
      save(LS.fav, favorites); render();
      e.target.textContent = favorites.includes(r.id) ? "❤️ في المفضلة" : "🤍 أضيفي للمفضلة";
    });
    $("detail-shopping").addEventListener("click", () => {
      r.ingredients.forEach(ing => {
        const [qty, unit, name] = ing;
        shopping.push({
          id: "shop-" + Date.now() + "-" + Math.random().toString(36).slice(2, 7),
          name, qty: formatQty(scaleQty(qty, r.servings, currentServings), unit), unit,
          from: r.name, done: false, optional: ingOptional(ing)
        });
      });
      save(LS.shopping, shopping);
      toast(`أُضيفت مكونات «${r.name}» لقائمة التسوق 🛒`);
    });
    $("detail-print").addEventListener("click", () => printRecipe(r));
    $("detail-share").addEventListener("click", () => shareRecipe(r));
    $("detail-label").addEventListener("click", () => openLabel(r));
    const editBtn = $("detail-edit"), copyBtn = $("detail-copy");
    if (editBtn) editBtn.addEventListener("click", () => { $("detail").classList.add("hidden"); openWizard(r); });
    if (copyBtn) copyBtn.addEventListener("click", async () => {
      const copy = cloneToFamily(r, "family-" + Date.now());
      copy.name = r.name + " (نسختي)";
      familyRecipes.push(copy);
      if (!(await saveFamily(familyRecipes))) { familyRecipes.pop(); return; }
      $("detail").classList.add("hidden");
      toast(`نُسخت «${r.name}» إلى وصفات العائلة 🌸 عدّليها الآن على ذوقك.`);
      openWizard(copy);
    });
    renderCostBox(r);
    const drawDetailPan = () => {
      const pan = panScale($("detail-pan-from-a").value,$("detail-pan-from-b").value,$("detail-pan-to-a").value,$("detail-pan-to-b").value);
      $("detail-pan-result").innerHTML = pan ? `<b>اضربي المقادير في ${formatQty(pan.ratio,"مرة")}</b> باش يبقى نفس السمك.<ul class="ingredients">${r.ingredients.map(ing=>`<li><span>${esc(ing[2])}</span><span class="qty">${formatQty(asNum(ing[0])*pan.ratio*(currentServings/r.servings),ing[1])} ${esc(ing[1])}</span></li>`).join("")}</ul>` : "اكتبي أبعاد صحيحة أكبر من صفر.";
    };
    ["detail-pan-from-a","detail-pan-from-b","detail-pan-to-a","detail-pan-to-b"].forEach(id=>$(id).addEventListener("input",drawDetailPan));
    drawDetailPan();
    // النجوم والملاحظة
    const myNote = notes[r.id] || { stars: 0, note: "" };
    const paintStars = () => document.querySelectorAll("#stars button").forEach(b =>
      b.classList.toggle("on", parseInt(b.dataset.star) <= (notes[r.id]?.stars || 0)));
    paintStars();
    $("recipe-note").value = myNote.note || "";
    $("stars").addEventListener("click", e => {
      const b = e.target.closest("[data-star]"); if (!b) return;
      notes[r.id] = { stars: parseInt(b.dataset.star), note: $("recipe-note").value };
      save(LS.notes, notes); paintStars();
    });
    $("save-note").addEventListener("click", () => {
      notes[r.id] = { stars: notes[r.id]?.stars || 0, note: $("recipe-note").value };
      save(LS.notes, notes);
      toast("حُفظت ملاحظتك 🌸");
    });
  }

  // --- أسرار الشيف ---
  function renderSecrets() {
    const list = (typeof CHEF_SECRETS !== "undefined") ? CHEF_SECRETS : [];
    $("secrets-list").innerHTML = list.map(s => `
      <article class="secret-card"><h3>${esc(s.title)}</h3><p>${esc(s.text)}</p></article>`).join("");
  }
  // إن تعذّر تحميل صورة حقيقية، ارجع لرسم SVG
  document.addEventListener("error", e => {
    const img = e.target;
    if (img && img.matches && img.matches("img[data-art-fallback]")) {
      const r = allRecipes().find(x => x.id === img.dataset.artFallback);
      if (r) img.outerHTML = artSVG(r);
    }
  }, true);

  // --- حاسبة التكلفة وسعر البيع ---
  function renderCostBox(r) {
    const c = costs[r.id] || { prices: {}, extra: "", margin: 40, pieces: (r.yield && r.yield.pieces) || r.servings };
    $("cost-box").innerHTML = `
      <h3>💰 حاسبة التكلفة وسعر البيع (بالدينار)</h3>
      <p class="hint">اكتبي سعر كل مكون كما اشتريتِه لهذه الكمية، واتركي ما لا تعرفينه فارغًا. الأسعار تُحفظ وحدها.${r.ingredients.some(ingOptional) ? ` المكون <span class="optional-badge">اختياري</span> تقدري تطفيه من الحساب إلا ما درتيهش.` : ""}</p>
      ${r.ingredients.map(ing => {
        const name = ing[2], opt = ingOptional(ing);
        const excluded = opt && c.excludedOptional && c.excludedOptional[name];
        return `
        <div class="cost-row ${opt ? "ing-optional" : ""}"><span>${esc(name)}${opt ? ` <span class="optional-badge">اختياري</span>` : ""}</span>
          ${opt ? `<label class="cost-opt-toggle" title="احسبي هذا المكون الاختياري في التكلفة">
            <input type="checkbox" data-cost-opt="${esc(name)}" ${excluded ? "" : "checked"}> احسبيه</label>` : ""}
          <input type="number" min="0" step="any" inputmode="decimal" placeholder="دج"
            data-cost-ing="${esc(name)}" value="${c.prices[name] ?? ""}"></div>`;
      }).join("")}
      <div class="cost-row"><span>تعبئة + غاز/كهرباء + نقل</span>
        <input type="number" min="0" step="any" inputmode="decimal" id="cost-extra" placeholder="دج" value="${c.extra ?? ""}"></div>
      <div class="cost-row"><span>عدد الحبات في الدفعة</span>
        <input type="number" min="1" id="cost-pieces" value="${c.pieces || (r.yield && r.yield.pieces) || r.servings}"></div>
      <div class="cost-row"><span>هامش الربح ٪</span>
        <input type="number" min="0" step="any" id="cost-margin" value="${c.margin ?? 40}"></div>
      <div class="cost-results" id="cost-results"></div>`;
    const update = (persist) => {
      const prices = {};
      document.querySelectorAll("[data-cost-ing]").forEach(i => { if (i.value !== "") prices[i.dataset.costIng] = parseFloat(i.value) || 0; });
      const excludedOptional = {};
      document.querySelectorAll("[data-cost-opt]").forEach(i => { if (!i.checked) excludedOptional[i.dataset.costOpt] = true; });
      const saved = { prices, excludedOptional, extra: $("cost-extra").value, margin: $("cost-margin").value, pieces: $("cost-pieces").value };
      // العرض الأول لا يكتب شيئًا؛ الحفظ فقط عند إدخال فعلي من المستخدمة
      if (persist) { costs[r.id] = saved; saveSoon(LS.costs, costs, { important: true }); }
      const res = calcCost(includedCostPrices(r, saved), saved.extra, saved.margin, saved.pieces);
      $("cost-results").innerHTML = `
        <div class="box">تكلفة الدفعة<b>${money(res.batch)}</b></div>
        <div class="box">تكلفة الحبة<b>${money(res.perPiece)}</b></div>
        <div class="box">سعر بيع الحبة المقترح<b>${money(res.sellPerPiece)}</b></div>
        <div class="box">سعر بيع الدفعة<b>${money(res.sellBatch)}</b></div>
        <div class="box">الربح المتوقع<b>${money(res.profit)}</b></div>`;
      if (res.batch > 0) {
        const sp = smartPrice(res.batch, saved.margin);
        $("cost-results").innerHTML += `
          <div class="smart-price">
            <b>💡 اقتراح سعر ذكي للدفعة:</b>
            بيع منزلي (هامش 50٪) ≈ ${money(sp.home)} ·
            أعراس/بريستيج (هامش 80٪) ≈ ${money(sp.wedding)} ·
            بهامشك الحالي ≈ ${money(sp.current)} (مقرّب لأقرب 50 دج)
            <br><span class="hint">${esc(sp.marketNote)}</span>
          </div>`;
      }
    };
    $("cost-box").addEventListener("input", () => update(true));
    $("cost-box").addEventListener("change", () => update(true));
    update(false);
  }

  // --- طباعة ومشاركة ---
  function recipeText(r) {
    const ings = r.ingredients.map(ing => {
      const [q, u, n] = ing;
      return `- ${n}: ${formatQty(scaleQty(q, r.servings, currentServings), u)} ${u}` +
        (ingOptional(ing) ? ` (اختياري${ingNote(ing) ? ": " + ingNote(ing) : "، ماشي لازم"})` : "");
    }).join("\n");
    const steps = r.steps.map((s, i) => `${i + 1}. ${s}`).join("\n");
    const tools = r.tools && r.tools.length ? `\nالأدوات: ${r.tools.join("، ")}` : "";
    const decoration = r.decoration && r.decoration.length ? `\n\nالتزيين والتقديم:\n${r.decoration.map((d, i) => `${i + 1}. ${d}`).join("\n")}` : "";
    const quality = r.qualityWarnings && r.qualityWarnings.length ? `\n\n⚠️ ردي بالك: أخطاء تخسّر الجودة:\n${r.qualityWarnings.map((d, i) => `${i + 1}. ${d}`).join("\n")}` : "";
    const result = r.result ? `\n\nالنتيجة:\n${r.result}${r.yield ? `\nالمردود: ${r.yield.pieces} ${r.yield.unit} (${r.yield.weight})` : ""}${r.shelfLife ? `\nالحفظ: ${r.shelfLife}` : ""}` : "";
    return `${r.name} 🧁\nالوقت: ${r.time} دقيقة | الصعوبة: ${r.difficulty} | لعدد ${currentServings} أشخاص\n\nالمواد:\n${ings}${tools}\n\nالطريقة:\n${steps}${decoration}${quality}${result}`;
  }
  function printRecipe(r) {
    $("print-area").innerHTML = `
      <div class="print-head">
        <div class="print-shop">🍰 ${esc(shop.name || "دار موح")}</div>
        ${shop.phone ? `<div class="print-phone">📞 ${esc(shop.phone)}</div>` : ""}
      </div>
      <h1>${esc(r.name)} 🧁</h1>
      <p class="meta">الوقت: ${r.time} دقيقة | الصعوبة: ${esc(r.difficulty)} | لعدد ${currentServings} أشخاص</p>
      ${r.image && !isPhotoRef(r.image) ? `<img class="print-main-photo" src="${esc(r.image)}" alt="${esc(r.name)}">` : ""}
      <h2>المواد (المكونات والأدوات)</h2>
      <ul>${r.ingredients.map(ing => {
        const [q, u, n] = ing;
        return `<li>${esc(n)}${ingOptional(ing) ? ` <b>(اختياري${ingNote(ing) ? ": " + esc(ingNote(ing)) : ""})</b>` : ""}: ${formatQty(scaleQty(q, r.servings, currentServings), u)} ${esc(u)}</li>`;
      }).join("")}</ul>
      ${r.tools && r.tools.length ? `<p><b>الأدوات:</b> ${r.tools.map(esc).join("، ")}</p>` : ""}
      <h2>الطريقة</h2>
      <ol>${r.steps.map(s => `<li>${esc(s)}</li>`).join("")}</ol>
      ${r.decoration && r.decoration.length ? `<h2>التزيين والتقديم</h2><ol>${r.decoration.map(d => `<li>${esc(d)}</li>`).join("")}</ol>` : ""}
      ${r.qualityWarnings && r.qualityWarnings.length ? `<h2>⚠️ ردي بالك: أخطاء تخسّر الجودة</h2><ul>${r.qualityWarnings.map(d => `<li>${esc(d)}</li>`).join("")}</ul>` : ""}
      ${r.result ? `<h2>النتيجة</h2><p>${esc(r.result)}</p>
      ${r.yield ? `<p><b>المردود:</b> ${r.yield.pieces} ${esc(r.yield.unit)} (${esc(r.yield.weight)})</p>` : ""}
      ${r.shelfLife ? `<p><b>الحفظ:</b> ${esc(r.shelfLife)}</p>` : ""}` : ""}
      ${STEP_PHOTOS[r.id] ? `<h2>📸 الطريقة والتزيين بالصور خطوة بخطوة</h2>
      <div class="print-step-photos">${STEP_PHOTOS[r.id].map((c, i) => `
        <figure class="print-step-photo">
          <img src="images/steps/${r.id}-${i + 1}.jpg" alt="${esc(r.name)} — الخطوة ${i + 1}">
          <figcaption><b>الخطوة ${i + 1}:</b> ${esc(c)}</figcaption>
        </figure>`).join("")}</div>` : ""}
      <p class="meta">من تطبيق «دار موح»</p>`;
    window.print();
  }
  async function shareRecipe(r) {
    const text = recipeText(r);
    if (navigator.share) { try { await navigator.share({ title: r.name, text }); return; } catch (e) { /* أُلغيت المشاركة */ return; } }
    try { await navigator.clipboard.writeText(text); toast("نُسخت الوصفة، الصقيها أين تشائين 📋"); }
    catch (e) { alert(text); }
  }

  // --- قائمة التسوق ---
  function renderShopping() {
    $("shopping-empty").classList.toggle("hidden", shopping.length > 0);
    $("shopping-list").innerHTML = shopping.map(it => `
      <li>
        <input type="checkbox" data-shop-toggle="${it.id}" ${it.done ? "checked" : ""} aria-label="اشتريت">
        <span class="${it.done ? "done-text" : ""}"><b>${esc(it.qty)} ${esc(it.unit)}</b> ${esc(it.name)}${it.optional ? ` <span class="optional-badge">اختياري</span>` : ""}
          <span class="from">(${esc(it.from)})</span></span>
        <span class="spacer"></span>
        <button class="icon-btn" data-shop-del="${it.id}" aria-label="حذف">🗑</button>
      </li>`).join("");
  }
  $("shopping-list").addEventListener("click", e => {
    const t = e.target.closest("[data-shop-toggle]"), d = e.target.closest("[data-shop-del]");
    if (t) { const it = shopping.find(x => x.id === t.dataset.shopToggle); if (it) it.done = t.checked; }
    else if (d) shopping = shopping.filter(x => x.id !== d.dataset.shopDel);
    else return;
    save(LS.shopping, shopping); renderShopping();
  });
  $("shopping-clear-done").addEventListener("click", () => {
    shopping = shopping.filter(x => !x.done); save(LS.shopping, shopping); renderShopping();
  });
  $("shopping-clear-all").addEventListener("click", () => {
    if (shopping.length && confirm("مسح قائمة التسوق كلها؟")) {
      shopping = []; save(LS.shopping, shopping); renderShopping();
    }
  });
  $("shopping-print").addEventListener("click", () => {
    if (!shopping.length) { toast("قائمة التسوق فارغة.", "warn"); return; }
    $("print-area").innerHTML = `
      <div class="print-head">
        <div class="print-shop">🍰 ${esc(shop.name || "دار موح")}</div>
        ${shop.phone ? `<div class="print-phone">📞 ${esc(shop.phone)}</div>` : ""}
      </div>
      <h1>🛒 قائمة التسوق</h1>
      <ul>${shopping.map(it => `<li>${it.done ? "✔" : "☐"} <b>${esc(it.qty)} ${esc(it.unit)}</b> ${esc(it.name)}${it.optional ? " (اختياري)" : ""}${it.from ? ` <span class="meta">(${esc(it.from)})</span>` : ""}</li>`).join("")}</ul>`;
    window.print();
  });

  // --- طلبات الزبائن ---
  const STATUS_CLASS = { "جديد": "status-new", "قيد التحضير": "status-prep", "جاهز": "status-ready", "تم التسليم": "status-done" };
  function fillOrderRecipes() {
    $("order-recipe").innerHTML = allRecipes().map(r => `<option>${esc(r.name)}</option>`).join("") +
      `<option>أخرى…</option>`;
  }
  function renderOrders() {
    fillOrderRecipes();
    const pending = orders.filter(o => o.status !== "تم التسليم").length;
    const stats = ordersStats(orders, new Date());
    $("sales-summary").innerHTML = `
      <div class="box">مبيعات تم تسليمها<b>${money(deliveredTotal(orders))}</b></div>
      <div class="box">مبيعات هذا الشهر<b>${money(stats.monthSales)}</b></div>
      <div class="box">أكثر وصفة مطلوبة<b>${stats.topRecipe ? esc(stats.topRecipe) + " (" + stats.topCount + ")" : "—"}</b></div>
      <div class="box">طلبات قيد الانتظار<b>${pending}</b></div>
      <div class="box">مجموع الطلبات<b>${orders.length}</b></div>`;
    $("orders-empty").classList.toggle("hidden", orders.length > 0);
    $("orders-list").innerHTML = sortOrders(orders).map(o => `
      <div class="order-card">
        <div class="info">
          <b>${esc(o.customer)}</b> — ${esc(o.recipe)}${o.qty ? " (" + esc(o.qty) + ")" : ""}<br>
          📅 التسليم: ${esc(o.date)} &nbsp; <span class="price">${o.price ? money(parseFloat(o.price)) : "السعر غير محدد"}</span>
          ${o.deposit ? `<br><span class="hint">العربون: ${money(parseFloat(o.deposit))} · المتبقي: ${money(invoiceTotals(o).remaining)}</span>` : ""}
          <div class="order-actions">
            <button class="btn-soft small" data-order-invoice="${o.id}">🧾 فاتورة</button>
            <button class="btn-soft small" data-order-invoice-wa="${o.id}">💬 فاتورة واتساب</button>
            ${o.deducted ? `<span class="hint">✔ خُصمت المكونات من المخزون</span>`
              : `<button class="btn-soft small" data-order-deduct="${o.id}">🧺 خصم المكونات من المخزون</button>`}
          </div>
        </div>
        <select data-order-status="${o.id}" class="${STATUS_CLASS[o.status] || ""}" aria-label="حالة الطلب">
          ${Object.keys(STATUS_CLASS).map(s => `<option ${s === o.status ? "selected" : ""}>${s}</option>`).join("")}
        </select>
        <button class="icon-btn" data-order-del="${o.id}" aria-label="حذف الطلب">🗑</button>
      </div>`).join("");
  }
  $("order-form").addEventListener("submit", e => {
    e.preventDefault();
    const f = new FormData(e.target);
    const customerName = String(f.get("customer")).trim();
    let cust = customers.find(c => normalizeArabic(c.name) === normalizeArabic(customerName));
    if (!cust) {
      cust = { id: "cust-" + Date.now(), name: customerName, phone: "", notes: "" };
      customers.push(cust); save(LS.customers, customers);
    }
    orders.push({
      id: "order-" + Date.now(),
      customer: customerName, customerId: cust.id,
      recipe: String(f.get("recipe")),
      qty: String(f.get("qty") || "").trim(),
      date: String(f.get("date")),
      price: String(f.get("price") || ""),
      deposit: String(f.get("deposit") || ""),
      status: String(f.get("status"))
    });
    if (!save(LS.orders, orders)) { orders.pop(); renderOrders(); return; }
    e.target.reset(); renderOrders();
    toast("سُجّل الطلب 📦");
  });
  $("orders-list").addEventListener("change", e => {
    const s = e.target.closest("[data-order-status]"); if (!s) return;
    const o = orders.find(x => x.id === s.dataset.orderStatus);
    if (o) { o.status = s.value; save(LS.orders, orders); renderOrders();
      if (s.value === "تم التسليم") toast("تم تسليم الطلب 🎉");
      else if (s.value === "جاهز") toast("الطلب جاهز 🌸"); }
  });
  $("orders-list").addEventListener("click", e => {
    const inv = e.target.closest("[data-order-invoice]"),
      invWa = e.target.closest("[data-order-invoice-wa]"),
      ded = e.target.closest("[data-order-deduct]");
    if (inv || invWa || ded) {
      const id = (inv || invWa || ded).dataset.orderInvoice || (inv || invWa || ded).dataset.orderInvoiceWa || (inv || invWa || ded).dataset.orderDeduct;
      const o = orders.find(x => x.id === id); if (!o) return;
      if (inv) printInvoice(o);
      else if (invWa) {
        const cust = customers.find(c => c.id === o.customerId || c.name === o.customer);
        const url = cust && cust.phone
          ? waLink(cust.phone, invoiceText(o))
          : "https://wa.me/?text=" + encodeURIComponent(invoiceText(o));
        window.open(url, "_blank", "noopener");
      } else deductInventoryForOrder(o);
      return;
    }
    const d = e.target.closest("[data-order-del]"); if (!d) return;
    const o = orders.find(x => x.id === d.dataset.orderDel);
    if (o && confirm(`حذف طلب «${o.customer}»؟`)) {
      orders = orders.filter(x => x.id !== o.id); save(LS.orders, orders); renderOrders();
    }
  });

  // --- وضع الطبخ والمؤقت ---
  function beep(kind) {
    const freq = kind === "soft" ? 620 : kind === "alarm" ? 1180 : 880;
    const hits = kind === "soft" ? [0, .5] : kind === "alarm" ? [0, .3, .6, .9, 1.2] : [0, .45, .9];
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      hits.forEach(t => {
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.frequency.value = freq; o.connect(g); g.connect(ctx.destination);
        g.gain.setValueAtTime(.25, ctx.currentTime + t);
        g.gain.exponentialRampToValueAtTime(.001, ctx.currentTime + t + .4);
        o.start(ctx.currentTime + t); o.stop(ctx.currentTime + t + .42);
      });
    } catch (e) { /* الصوت اختياري */ }
    if (navigator.vibrate) navigator.vibrate([300, 150, 300]);
  }
  function fmtTime(sec) {
    return String(Math.floor(sec / 60)).padStart(2, "0") + ":" + String(sec % 60).padStart(2, "0");
  }
  function stopTimer() { if (timer.handle) clearInterval(timer.handle); timer.handle = null; }
  let wakeLock = null;
  async function keepScreenOn() {
    try { if ("wakeLock" in navigator) wakeLock = await navigator.wakeLock.request("screen"); }
    catch (e) { /* غير مدعوم */ }
  }
  function releaseScreen() {
    if (wakeLock) { wakeLock.release().catch(() => {}); wakeLock = null; }
    if ("speechSynthesis" in window) speechSynthesis.cancel();
  }
  function speakStep(text) {
    if (!("speechSynthesis" in window)) { alert("القراءة الصوتية غير مدعومة في هذا المتصفح."); return; }
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = "ar-DZ"; u.rate = 0.92;
    const arVoice = speechSynthesis.getVoices().find(v => /^ar/i.test(v.lang));
    if (arVoice) u.voice = arVoice;
    speechSynthesis.speak(u);
  }
  function openCook(r) {
    r = normalizeRecipe(r,0); const cookSteps = r.steps.concat(r.decoration.map(d => "🎀 التزيين والتقديم: " + d)).concat((r.qualityWarnings||[]).map(d => "⚠️ ردي بالك: " + d));
    cookStep = 0; stopTimer(); timer.left = 0;
    keepScreenOn();
    $("cook-content").innerHTML = `
      <h2>👩‍🍳 ${esc(r.name)} — وضع الطبخ</h2>
      <div class="cook-step-num" id="cook-num"></div>
      <div class="cook-progress" aria-hidden="true"><span id="cook-progress-bar"></span></div>
      <div id="cook-photo"></div>
      <div class="cook-step" id="cook-step"></div>
      <div id="cook-step-timers" class="cook-step-timers"></div>
      <div class="cook-nav">
        <button class="btn-soft" id="cook-prev">⬅ السابق</button>
        <button class="btn-soft" id="cook-speak">🔊 اقرئي لي الخطوة</button><button class="btn-soft" id="cook-speak-pause">⏸ وقّفي القراءة</button>
        <button class="btn-primary" id="cook-next" style="padding:12px 22px">التالي ➡</button>
      </div>
      <p class="hint">💡 الشاشة ستبقى مضيئة أثناء الطبخ إن دعم جوالك ذلك.</p>
      <div class="timer-box">
        <div>⏲ مؤقت الفرن أو الراحة</div>
        <div class="timer-display" id="timer-display">00:00</div>
        <div class="timer-controls">
          <input id="timer-min" type="number" min="1" max="600" value="20" aria-label="الدقائق">
          <span>دقيقة</span>
          <button class="btn-primary" id="timer-start">▶ ابدئي</button>
          <button class="btn-soft" id="timer-pause">⏸ إيقاف مؤقت</button>
          <button class="btn-soft" id="timer-reset">↺ تصفير</button>
        </div>
        <div class="multi-timers">
          <h4>⏲ مؤقتات إضافية بأسماء</h4>
          <div class="timer-controls">
            <input id="mt-name" placeholder="اسم المؤقت" aria-label="اسم المؤقت">
            <input id="mt-min" type="number" min="1" max="600" value="10" aria-label="الدقائق">
            <span>دقيقة</span>
            <button class="btn-soft" id="mt-add">➕ أضيفي مؤقتًا</button>
          </div>
          <div id="mt-list"></div>
        </div>
      </div>`;
    $("cook").classList.remove("hidden");
    const show = () => {
      $("cook-num").textContent = `الخطوة ${cookStep + 1} من ${cookSteps.length}`;
      $("cook-step").textContent = cookSteps[cookStep];
      const caps = STEP_PHOTOS[r.id];
      $("cook-photo").innerHTML = caps ? (() => {
        const pi = Math.min(caps.length - 1, Math.floor(cookStep / cookSteps.length * caps.length));
        return `<figure class="cook-step-photo"><img src="images/steps/${r.id}-${pi + 1}.jpg" alt="${esc(r.name)} — صورة الخطوة ${pi + 1}" loading="lazy">
          <figcaption>📸 ${esc(caps[pi])}</figcaption></figure>`;
      })() : "";
      $("cook-prev").disabled = cookStep === 0;
      $("cook-progress-bar").style.width = Math.round((cookStep + 1) / cookSteps.length * 100) + "%";
      const found = extractStepTimers(cookSteps[cookStep]);
      $("cook-step-timers").innerHTML = found.map(t =>
        `<button class="btn-primary" data-step-timer="${t.seconds}" data-step-label="${esc(t.label)}">⏲ شغّلي مؤقت هذي الخطوة (${esc(t.label)})</button>`).join("");
      $("cook-step-timers").querySelectorAll("[data-step-timer]").forEach(b =>
        b.addEventListener("click", () =>
          startKitchenTimer("خطوة " + (cookStep + 1) + " — " + r.name, parseInt(b.dataset.stepTimer), "bell", $("mt-list"))));
      $("cook-next").textContent = cookStep === cookSteps.length - 1 ? "🎉 بالهناء والشفاء!" : "التالي ➡";
    };
    show();
    $("cook-prev").addEventListener("click", () => { if (cookStep > 0) { cookStep--; show(); } });
    $("cook-speak").addEventListener("click", () =>
      speakStep(`الخطوة ${cookStep + 1} من ${cookSteps.length}. ${cookSteps[cookStep]}`));
    $("cook-speak-pause").addEventListener("click", e => {
      if (!("speechSynthesis" in window)) return;
      if (speechSynthesis.paused) { speechSynthesis.resume(); e.target.textContent="⏸ وقّفي القراءة"; }
      else if (speechSynthesis.speaking) { speechSynthesis.pause(); e.target.textContent="▶ كمّلي القراءة"; }
    });
    $("cook-next").addEventListener("click", () => {
      if (cookStep < cookSteps.length - 1) { cookStep++; show(); }
      else { $("cook").classList.add("hidden"); stopTimer(); releaseScreen(); }
    });
    // مؤقتات متعددة
    const multi = [];
    $("mt-add").addEventListener("click", () => {
      const name = $("mt-name").value.trim() || "مؤقت";
      const mins = Math.max(1, parseInt($("mt-min").value) || 1);
      const item = { name, left: mins * 60, handle: null };
      const row = document.createElement("div");
      row.className = "mt-row";
      row.innerHTML = `<span>⏲ ${esc(name)}</span><b class="mt-time">${fmtTime(item.left)}</b>
        <button class="btn-soft small">إلغاء</button>`;
      $("mt-list").appendChild(row);
      const timeEl = row.querySelector(".mt-time");
      item.handle = setInterval(() => {
        item.left--; timeEl.textContent = fmtTime(Math.max(0, item.left));
        if (item.left <= 0) {
          clearInterval(item.handle); row.classList.add("done");
          timeEl.textContent = "انتهى! 🎉"; beep();
          speakStep(`انتهى مؤقت ${name}`);
        }
      }, 1000);
      multi.push(item);
      row.querySelector("button").addEventListener("click", () => {
        clearInterval(item.handle); row.remove();
      });
      $("mt-name").value = "";
    });
    const disp = $("timer-display");
    const draw = () => { disp.textContent = fmtTime(timer.left); };
    $("timer-start").addEventListener("click", () => {
      if (!timer.handle && timer.left === 0) timer.left = Math.max(1, parseInt($("timer-min").value) || 1) * 60;
      disp.classList.remove("done"); draw(); stopTimer();
      timer.handle = setInterval(() => {
        timer.left--; draw();
        if (timer.left <= 0) { stopTimer(); timer.left = 0; draw(); disp.classList.add("done"); beep(); }
      }, 1000);
    });
    $("timer-pause").addEventListener("click", stopTimer);
    $("timer-reset").addEventListener("click", () => { stopTimer(); timer.left = 0; disp.classList.remove("done"); draw(); });
  }

  // --- إملاء وبحث صوتي ---
  const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
  function dictateInto(el, append) {
    if (!SpeechRec || !el) return;
    const rec = new SpeechRec();
    rec.lang = "ar-DZ"; rec.interimResults = false; rec.maxAlternatives = 1;
    rec.onresult = e => {
      const text = e.results[0][0].transcript.trim();
      el.value = append && el.value.trim() ? el.value.trim() + " " + text : text;
      el.dispatchEvent(new Event("input", { bubbles: true }));
    };
    rec.onerror = () => toast("لم أسمعك جيدًا 🎤 قرّبي الجوال وحاولي مرة أخرى، أو اكتبي بيدك.", "warn");
    try { rec.start(); } catch (e) { /* يعمل بالفعل */ }
  }
  const micBtnHTML = target =>
    SpeechRec ? `<button type="button" class="mic-btn" data-mic="${target}" title="املي بصوتك" aria-label="إملاء صوتي">🎤</button>` : "";
  if (SpeechRec) {
    const sm = $("search-mic");
    sm.classList.remove("hidden");
    sm.addEventListener("click", () => dictateInto($("search"), false));
  }

  // --- معالج إضافة / تعديل وصفة الأم ---
  const UNITS = ["غ", "كغ", "مل", "لتر", "كوب", "ملعقة كبيرة", "ملعقة صغيرة", "حبة", "ورقة", "رشة", "علبة"];
  let wiz = null; // {step, draft}
  function blankDraft() {
    return { id: null, name: "", image: "", category: "dz", time: 45, difficulty: "متوسطة",
      servings: 6, desc: "", ingredients: [[500, "غ", ""], [100, "غ", ""], [2, "حبة", ""]],
      steps: [""], secrets: [""] };
  }
  function openWizard(existing) {
    const d = existing ? cloneToFamily(existing, existing.id) : blankDraft();
    if (existing) { d.desc = existing.desc || ""; }
    wiz = { step: 0, draft: d, editing: !!existing };
    $("addform").classList.remove("hidden");
    renderWizard();
  }
  function wizCollect() {
    if (!wiz) return;
    const d = wiz.draft, q = s => document.querySelector(s);
    if (q("#wiz-name")) d.name = q("#wiz-name").value.trim();
    if (q("#wiz-category")) {
      d.category = q("#wiz-category").value;
      d.time = Math.max(1, parseInt(q("#wiz-time").value) || 45);
      d.difficulty = q("#wiz-difficulty").value;
      d.servings = Math.max(1, parseInt(q("#wiz-servings").value) || 6);
      d.desc = q("#wiz-desc").value.trim();
    }
    const ingRows = document.querySelectorAll(".wiz-ing-row");
    if (ingRows.length) d.ingredients = Array.from(ingRows).map(row => {
      const ing = [
        parseFloat(row.querySelector(".wiz-ing-qty").value) || 0,
        row.querySelector(".wiz-ing-unit").value,
        row.querySelector(".wiz-ing-name").value.trim()
      ];
      const optBox = row.querySelector(".wiz-ing-optional");
      if (optBox && optBox.checked) {
        const noteEl = row.querySelector(".wiz-ing-note");
        ing.push({ optional: true, note: noteEl ? noteEl.value.trim() : "" });
      }
      return ing;
    });
    const stepEls = document.querySelectorAll(".wiz-step-text");
    if (stepEls.length) d.steps = Array.from(stepEls).map(t => t.value.trim());
    if (q("#wiz-secret")) d.secrets = q("#wiz-secret").value.trim() ? [q("#wiz-secret").value.trim()] : [];
  }
  function wizValid(step) {
    const d = wiz.draft;
    if (step === 0 && !d.name) { toast("اكتبي اسم الوصفة أولًا 🌸", "warn"); return false; }
    if (step === 3 && !d.ingredients.some(i => i[0] > 0 && i[2])) {
      toast("أضيفي مكونًا واحدًا على الأقل: كمية ووحدة واسم.", "warn"); return false;
    }
    if (step === 4 && !d.steps.some(s => s)) { toast("اكتبي خطوة واحدة على الأقل.", "warn"); return false; }
    return true;
  }
  function renderWizard() {
    const d = wiz.draft, step = wiz.step;
    const titles = ["اسم الوصفة", "صورة الوصفة", "معلومات الوصفة", "المكونات", "الخطوات", "سرّك الخاص", "المعاينة والحفظ"];
    let body = "";
    if (step === 0) body = `
      <p class="wiz-q">ما اسم الوصفة؟ 🧁</p>
      <div class="wiz-field"><input id="wiz-name" class="wiz-input big-input" value="${esc(d.name)}"
        >${micBtnHTML("wiz-name")}</div>
      <p class="hint">اضغطي 🎤 واملي الاسم بصوتك إن أردت.</p>`;
    else if (step === 1) body = `
      <p class="wiz-q">صوّري حلوياتك أو اختاري صورة من جوالك 📸</p>
      <div class="wiz-photo">${d.image
        ? `<img src="${d.image}" alt="صورة الوصفة">`
        : `<div class="wiz-photo-empty">🍰<br>لا صورة بعد — الصورة اختيارية</div>`}</div>
      <label class="btn-primary big file-label">📸 اختاري صورة
        <input id="wiz-photo-input" type="file" accept="image/*" hidden></label>
      ${d.image ? `<button type="button" class="btn-soft" id="wiz-photo-remove">حذف الصورة</button>` : ""}
      <p class="hint">تُصغّر الصورة وحدها قبل الحفظ حتى لا تملأ ذاكرة الجوال.</p>`;
    else if (step === 2) body = `
      <p class="wiz-q">معلومات سريعة عن الوصفة</p>
      <div class="form-row">
        <label>القسم<select id="wiz-category" class="wiz-input">
          <option value="dz" ${d.category === "dz" ? "selected" : ""}>🇩🇿 جزائرية</option>
          <option value="world" ${d.category === "world" ? "selected" : ""}>🌍 عالمية</option>
          <option value="savory" ${d.category === "savory" ? "selected" : ""}>🍕 مالحات</option></select></label>
        <label>الوقت (دقيقة)<input id="wiz-time" type="number" min="1" class="wiz-input" value="${d.time}"></label>
        <label>الصعوبة<select id="wiz-difficulty" class="wiz-input">
          ${["سهلة", "متوسطة", "صعبة"].map(x => `<option ${d.difficulty === x ? "selected" : ""}>${x}</option>`).join("")}
          </select></label>
        <label>عدد الأشخاص<input id="wiz-servings" type="number" min="1" class="wiz-input" value="${d.servings}"></label>
      </div>
      <label class="wiz-label">وصف قصير (اختياري)</label>
      <div class="wiz-field"><input id="wiz-desc" class="wiz-input" value="${esc(d.desc || "")}"
        >${micBtnHTML("wiz-desc")}</div>`;
    else if (step === 3) body = `
      <p class="wiz-q">المكونات 🧾</p>
      <p class="hint">كل سطر: الكمية، الوحدة، ثم اسم المكون. والمكون اللي ماشي لازم (تزيين ولا بنة برك) علّمي عليه «اختياري».</p>
      <div id="wiz-ings">${d.ingredients.map(ing => {
        const [q, u, n] = ing, opt = ingOptional(ing);
        return `
        <div class="wiz-ing-row">
          <input class="wiz-input wiz-ing-qty" type="number" min="0" step="any" inputmode="decimal" value="${q || ""}" aria-label="الكمية">
          <select class="wiz-input wiz-ing-unit" aria-label="الوحدة">
            ${UNITS.map(x => `<option ${u === x ? "selected" : ""}>${x}</option>`).join("")}
            ${UNITS.includes(u) ? "" : `<option selected>${esc(u)}</option>`}
          </select>
          <input class="wiz-input wiz-ing-name" value="${esc(n)}" placeholder="اسم المكون" aria-label="اسم المكون">
          <button type="button" class="icon-btn wiz-ing-del" aria-label="حذف المكون">🗑</button>
          <label class="wiz-ing-opt-label">
            <input type="checkbox" class="wiz-ing-optional" ${opt ? "checked" : ""}>
            <span class="optional-badge">اختياري</span> هذا المكون ماشي لازم
          </label>
          <input class="wiz-input wiz-ing-note" value="${esc(ingNote(ing))}"
            placeholder="علاش اختياري؟" aria-label="توضيح الاختياري">
        </div>`;
      }).join("")}</div>
      <button type="button" class="btn-soft" id="wiz-ing-add">➕ أضيفي مكونًا</button>`;
    else if (step === 4) body = `
      <p class="wiz-q">الخطوات 👩‍🍳</p>
      <p class="hint">خطوة في كل مربع، وامليها بصوتك إن أردت 🎤</p>
      <div id="wiz-steps">${d.steps.map((s, i) => `
        <div class="wiz-step-row">
          <span class="wiz-step-num">${i + 1}</span>
          <textarea class="wiz-input wiz-step-text" rows="2" id="wiz-step-${i}"
            placeholder="اكتبي الخطوة…">${esc(s)}</textarea>
          ${micBtnHTML("wiz-step-" + i)}
          <button type="button" class="icon-btn wiz-step-del" aria-label="حذف الخطوة">🗑</button>
        </div>`).join("")}</div>
      <button type="button" class="btn-soft" id="wiz-step-add">➕ أضيفي خطوة</button>`;
    else if (step === 5) body = `
      <p class="wiz-q">ما سرّك الخاص في هذه الوصفة؟ 🤫</p>
      <p class="hint">اختياري — لمسة صغيرة تجعلها ألذ، تبقى محفوظة عندك.</p>
      <div class="wiz-field"><textarea id="wiz-secret" class="wiz-input" rows="3"
        >${esc((d.secrets || [])[0] || "")}</textarea>
        ${micBtnHTML("wiz-secret")}</div>`;
    else {
      const ings = d.ingredients.filter(i => i[0] > 0 && i[2]);
      const steps = d.steps.filter(Boolean);
      body = `
      <p class="wiz-q">هكذا ستبدو وصفتك 🌸</p>
      <div class="wiz-preview">
        ${d.image ? `<img src="${d.image}" alt="">` : ""}
        <h3>${esc(d.name)}</h3>
        <div class="meta"><span>${d.category === "savory" ? "مالحات جزائرية 🍕" : d.category === "dz" ? "جزائرية 🇩🇿" : "عالمية 🌍"}</span>
          <span>⏱ ${d.time} دقيقة</span><span>📊 ${esc(d.difficulty)}</span><span>👥 ${d.servings}</span></div>
        <h4>المكونات</h4>
        <ul>${ings.map(ing => {
          const [q, u, n] = ing;
          return `<li>${esc(n)}${optionalBadgeHTML(ing)}: ${formatQty(q, u)} ${esc(u)}</li>`;
        }).join("")}</ul>
        <h4>الخطوات</h4>
        <ol>${steps.map(s => `<li>${esc(s)}</li>`).join("")}</ol>
        ${d.secrets && d.secrets[0] ? `<p>🤫 ${esc(d.secrets[0])}</p>` : ""}
      </div>`;
    }
    $("wizard-content").innerHTML = `
      <h2>${wiz.editing ? "✏️ تعديل الوصفة" : "➕ أضيفي وصفة"}</h2>
      <div class="wiz-progress" aria-label="تقدم الإضافة">
        ${titles.map((t, i) => `<span class="wiz-dot ${i === step ? "on" : i < step ? "done" : ""}" title="${t}"></span>`).join("")}
      </div>
      <p class="wiz-step-label">الخطوة ${step + 1} من ${titles.length}: ${titles[step]}</p>
      ${body}
      <div class="wiz-nav">
        ${step > 0 ? `<button type="button" class="btn-soft" id="wiz-prev">⬅ السابق</button>` : ""}
        ${step < titles.length - 1
          ? `<button type="button" class="btn-primary wiz-next" id="wiz-next">التالي ➡</button>`
          : `<button type="button" class="btn-primary wiz-next" id="wiz-save">💾 احفظي وصفتي</button>`}
      </div>`;
    // ربط الأحداث
    document.querySelectorAll("#wizard-content [data-mic]").forEach(b =>
      b.addEventListener("click", () => dictateInto(document.getElementById(b.dataset.mic), true)));
    const next = $("wiz-next"), prev = $("wiz-prev"), saveBtn = $("wiz-save");
    if (next) next.addEventListener("click", () => {
      wizCollect(); if (!wizValid(step)) return; wiz.step++; renderWizard();
    });
    if (prev) prev.addEventListener("click", () => { wizCollect(); wiz.step--; renderWizard(); });
    if (saveBtn) saveBtn.addEventListener("click", saveWizard);
    const photo = $("wiz-photo-input");
    if (photo) photo.addEventListener("change", () => {
      const file = photo.files && photo.files[0]; if (!file) return;
      compressImage(file, dataUrl => {
        if (!dataUrl) { toast("تعذّر قراءة الصورة، جرّبي صورة أخرى.", "warn"); return; }
        wiz.draft.image = dataUrl; renderWizard();
      });
    });
    const photoRemove = $("wiz-photo-remove");
    if (photoRemove) photoRemove.addEventListener("click", () => { wiz.draft.image = ""; renderWizard(); });
    const ingAdd = $("wiz-ing-add");
    if (ingAdd) ingAdd.addEventListener("click", () => {
      wizCollect(); wiz.draft.ingredients.push([0, "غ", ""]); renderWizard();
    });
    document.querySelectorAll(".wiz-ing-del").forEach((b, i) =>
      b.addEventListener("click", () => {
        wizCollect(); wiz.draft.ingredients.splice(i, 1);
        if (!wiz.draft.ingredients.length) wiz.draft.ingredients = [[0, "غ", ""]];
        renderWizard();
      }));
    const stepAdd = $("wiz-step-add");
    if (stepAdd) stepAdd.addEventListener("click", () => {
      wizCollect(); wiz.draft.steps.push(""); renderWizard();
    });
    document.querySelectorAll(".wiz-step-del").forEach((b, i) =>
      b.addEventListener("click", () => {
        wizCollect(); wiz.draft.steps.splice(i, 1);
        if (!wiz.draft.steps.length) wiz.draft.steps = [""];
        renderWizard();
      }));
  }
  function compressImage(file, done) {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        const plan = imageSizePlan(img.naturalWidth, img.naturalHeight, 640);
        const canvas = document.createElement("canvas");
        canvas.width = plan.width; canvas.height = plan.height;
        canvas.getContext("2d").drawImage(img, 0, 0, plan.width, plan.height);
        let dataUrl = canvas.toDataURL("image/jpeg", 0.68);
        for (const q of [0.55, 0.42, 0.32]) {
          if (dataUrl.length <= 180000) break;
          dataUrl = canvas.toDataURL("image/jpeg", q);
        }
        URL.revokeObjectURL(url); done(dataUrl);
      } catch (e) { URL.revokeObjectURL(url); done(null); }
    };
    img.onerror = () => { URL.revokeObjectURL(url); done(null); };
    img.src = url;
  }
  async function saveWizard() {
    wizCollect();
    const d = wiz.draft;
    const recipe = {
      id: d.id || "family-" + Date.now(), name: d.name, category: d.category, family: true,
      time: d.time, difficulty: d.difficulty, servings: d.servings,
      desc: d.desc || "وصفة من وصفات العائلة، محفوظة بحب.",
      image: d.image || "",
      art: d.art || { shape: "flower", bg: "#f9e8e8", main: "#f3d9c8", accent: "#b0526b" },
      ingredients: d.ingredients.filter(i => i[0] > 0 && i[2]),
      steps: d.steps.filter(Boolean),
      secrets: (d.secrets || []).filter(Boolean), videoUrl: d.videoUrl || "",
      tools: (d.tools || []).slice(), yield: d.yield || null,
      shelfLife: d.shelfLife || "", result: d.result || "",
      checks: (d.checks || []).slice(), decoration: (d.decoration || []).slice(),
      qualityWarnings: (d.qualityWarnings || []).slice()
    };
    if (!recipe.name || !recipe.ingredients.length || !recipe.steps.length) {
      toast("الوصفة ناقصة: الاسم والمكونات والخطوات ضرورية.", "warn"); return;
    }
    const idx = familyRecipes.findIndex(r => r.id === recipe.id);
    const backup = familyRecipes.slice();
    if (idx >= 0) familyRecipes[idx] = recipe; else familyRecipes.push(recipe);
    if (!(await saveFamily(familyRecipes))) { familyRecipes = backup; return; }
    $("addform").classList.add("hidden");
    setTab("family");
    toast(`تم حفظ «${recipe.name}» في وصفات العائلة 🌸`);
  }
  $("add-recipe-btn").addEventListener("click", () => openWizard(null));

  // --- كتالوج الأسعار ---
  function suggestedPrice(r) {
    const c = costs[r.id];
    if (!c) return "";
    const res = calcCost(includedCostPrices(r, c), c.extra, c.margin, c.pieces);
    return res.sellBatch > 0 ? String(Math.round(res.sellBatch)) : "";
  }
  function catalogItems() {
    return allRecipes()
      .filter(r => catalog[r.id] && catalog[r.id].selected)
      .map(r => ({ name: r.name, price: catalog[r.id].price || suggestedPrice(r), note: catalog[r.id].note || "" }));
  }
  function renderCatalog() {
    $("catalog-list").innerHTML = allRecipes().map(r => {
      const c = catalog[r.id] || {};
      return `<div class="catalog-row">
        <label class="catalog-check">
          <input type="checkbox" data-cat-sel="${r.id}" ${c.selected ? "checked" : ""}>
          <span>${esc(r.name)}${r.family ? " 👨‍👩‍👧" : ""}</span>
        </label>
        <input type="number" min="0" step="any" inputmode="decimal" class="catalog-price"
          data-cat-price="${r.id}" placeholder="السعر دج" value="${esc(c.price || suggestedPrice(r))}" aria-label="سعر ${esc(r.name)}">
        <input type="text" class="catalog-note" data-cat-note="${r.id}"
          placeholder="ملاحظة" value="${esc(c.note || "")}" aria-label="ملاحظة ${esc(r.name)}">
      </div>`;
    }).join("");
    renderCatalogPreview();
  }
  function catalogQrData() {
    return catalogQrText(shop, catalogItems(), location.href.split("#")[0]);
  }
  function renderCatalogQr() {
    const box = $("catalog-qr"); if (!box) return;
    const items = catalogItems();
    if (!items.length) { box.innerHTML = `<p class="empty">اختاري حلوى واحدة على الأقل باش يتولّد QR.</p>`; return; }
    const data = catalogQrData();
    const src = "https://api.qrserver.com/v1/create-qr-code/?size=320x320&margin=12&data=" + encodeURIComponent(data);
    box.innerHTML = `<img class="catalog-qr-img" src="${src}" alt="QR كتالوج ${esc(shop.name||"دار موح")}" width="220" height="220" loading="lazy">
      <p class="hint">امسحيه بجوالك للتجربة قبل الطباعة.</p>`;
  }
  function renderCatalogPreview() {
    const items = catalogItems();
    $("catalog-preview").innerHTML = items.length
      ? `<h3>🍰 ${esc(shop.name || "دار موح")} — قائمة الأسعار</h3>
         ${items.map(i => `<div class="catalog-preview-row"><span>🧁 ${esc(i.name)}${i.note ? " (" + esc(i.note) + ")" : ""}</span>
           <b>${i.price ? money(parseFloat(i.price)) : "—"}</b></div>`).join("")}
         ${shop.phone ? `<p class="hint">📞 للطلب: ${esc(shop.phone)}</p>` : ""}`
      : `<p class="empty">اختاري حلويات من القائمة أعلاه لتظهر هنا 🌸</p>`;
    renderCatalogQr();
  }
  $("catalog-list").addEventListener("change", e => {
    const sel = e.target.closest("[data-cat-sel]"); if (!sel) return;
    const id = sel.dataset.catSel;
    catalog[id] = Object.assign({}, catalog[id], { selected: sel.checked });
    save(LS.catalog, catalog); renderCatalogPreview();
  });
  $("catalog-list").addEventListener("input", e => {
    const p = e.target.closest("[data-cat-price]"), n = e.target.closest("[data-cat-note]");
    if (p) catalog[p.dataset.catPrice] = Object.assign({}, catalog[p.dataset.catPrice], { price: p.value });
    else if (n) catalog[n.dataset.catNote] = Object.assign({}, catalog[n.dataset.catNote], { note: n.value });
    else return;
    saveSoon(LS.catalog, catalog, { important: true }); renderCatalogPreview();
  });
  function catalogFullText() {
    let text = catalogText(catalogItems()).replace("دار موح", shop.name || "دار موح");
    if (shop.phone) text += "\n📞 للطلب: " + shop.phone;
    return text;
  }
  $("catalog-print").addEventListener("click", () => {
    const items = catalogItems();
    if (!items.length) { toast("اختاري حلوى واحدة على الأقل أولًا.", "warn"); return; }
    $("print-area").innerHTML = `
      <h1>🍰 ${esc(shop.name || "دار موح")}</h1>
      <p class="meta">قائمة الأسعار</p>
      <ul>${items.map(i => `<li>${esc(i.name)}${i.note ? " (" + esc(i.note) + ")" : ""} — <b>${i.price ? money(parseFloat(i.price)) : ""}</b></li>`).join("")}</ul>
      ${shop.phone ? `<p class="meta">📞 للطلب: ${esc(shop.phone)}</p>` : ""}
      <p class="meta">صُنع بحب ❤️</p>`;
    window.print();
  });
  $("catalog-whatsapp").addEventListener("click", () => {
    if (!catalogItems().length) { toast("اختاري حلوى واحدة على الأقل أولًا.", "warn"); return; }
    window.open("https://wa.me/?text=" + encodeURIComponent(catalogFullText()), "_blank", "noopener");
  });
  $("catalog-qr-copy").addEventListener("click", async () => {
    if (!catalogItems().length) { toast("اختاري حلوى واحدة على الأقل أولًا.", "warn"); return; }
    try { await navigator.clipboard.writeText(catalogQrData()); toast("نُسخ نص QR 📋"); }
    catch (e) { alert(catalogQrData()); }
  });
  $("catalog-qr-print").addEventListener("click", () => {
    const items = catalogItems();
    if (!items.length) { toast("اختاري حلوى واحدة على الأقل أولًا.", "warn"); return; }
    const src = "https://api.qrserver.com/v1/create-qr-code/?size=420x420&margin=12&data=" + encodeURIComponent(catalogQrData());
    $("print-area").innerHTML = `<h1>🍰 ${esc(shop.name || "دار موح")}</h1><p class="meta">قائمة الأسعار — امسحي QR</p>
      <img class="print-qr" src="${src}" alt="QR الكتالوج" width="300" height="300">
      <ul>${items.map(i => `<li>${esc(i.name)}${i.note ? " (" + esc(i.note) + ")" : ""} — <b>${i.price ? money(parseFloat(i.price)) : ""}</b></li>`).join("")}</ul>
      ${shop.phone ? `<p class="meta">📞 للطلب: ${esc(shop.phone)}</p>` : ""}`;
    window.print();
  });
  $("catalog-copy").addEventListener("click", async () => {
    if (!catalogItems().length) { toast("اختاري حلوى واحدة على الأقل أولًا.", "warn"); return; }
    try { await navigator.clipboard.writeText(catalogFullText()); toast("نُسخ الكتالوج 📋 الصقيه أين تشائين."); }
    catch (e) { alert(catalogFullText()); }
  });

  // --- ملصق المنتج ---
  function openLabel(r) {
    const today = new Date();
    const iso = d => d.toISOString().slice(0, 10);
    const expiry = new Date(today.getTime() + 7 * 86400000);
    const price = (catalog[r.id] && catalog[r.id].price) || suggestedPrice(r);
    $("label-content").innerHTML = `
      <div class="form-row">
        <label>اسم الحلوى<input id="label-name" class="wiz-input" value="${esc(r.name)}"></label>
        <label>السعر (دج)<input id="label-price" type="number" min="0" step="any" class="wiz-input" value="${esc(price)}"></label>
        <label>تاريخ الصنع<input id="label-made" type="date" class="wiz-input" value="${iso(today)}"></label>
        <label>يُستهلك قبل<input id="label-expiry" type="date" class="wiz-input" value="${iso(expiry)}"></label>
        <label>عدد الملصقات<input id="label-count" type="number" min="1" max="60" class="wiz-input" value="8"></label>
      </div>
      <div id="label-preview" class="label-preview"></div>
      <button class="btn-primary big" id="label-print">🖨 اطبعي الملصقات</button>`;
    $("labelform").classList.remove("hidden");
    const draw = () => {
      $("label-preview").innerHTML = labelHTML(
        $("label-name").value, $("label-price").value, $("label-made").value, $("label-expiry").value);
    };
    draw();
    $("label-content").addEventListener("input", draw);
    $("label-print").addEventListener("click", () => {
      const n = Math.min(60, Math.max(1, parseInt($("label-count").value) || 8));
      const one = labelHTML($("label-name").value, $("label-price").value,
        $("label-made").value, $("label-expiry").value);
      $("print-area").innerHTML = `<div class="labels-sheet">${one.repeat(n)}</div>`;
      window.print();
    });
  }
  function labelHTML(name, price, made, expiry) {
    return `<div class="product-label">
      <div class="pl-shop">🍰 ${esc(shop.name || "دار موح")}</div>
      <div class="pl-name">${esc(name)}</div>
      ${price ? `<div class="pl-price">${money(parseFloat(price))}</div>` : ""}
      <div class="pl-dates">صُنع: ${esc(made)}<br>يُستهلك قبل: ${esc(expiry)}</div>
      ${shop.phone ? `<div class="pl-phone">📞 ${esc(shop.phone)}</div>` : ""}
    </div>`;
  }

  const storageCleanBtn = $("storage-clean");
  if (storageCleanBtn) storageCleanBtn.addEventListener("click", () => {
    pruneNonEssential(null);
    recentSearches = []; recentRecipes = [];
    renderStorageUsage();
    toast("تنظّفت البيانات غير الأساسية 🧹 وصفاتك وطلباتك ما تمسّوش.");
  });

  // --- النسخة الاحتياطية ---
  $("backup-export").addEventListener("click", async () => {
    await hydrateFamilyPhotos();
    const data = makeBackup({ family: familyRecipes, favorites, orders, costs, notes, shopping, catalog, customers, inventory, readyProducts, shop, videos, alertSettings }, new Date());
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "halawiyat-ummi-backup-" + new Date().toISOString().slice(0, 10) + ".json";
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    save(LS.lastBackup, new Date().toISOString());
    $("backup-status").textContent = "نُزّلت النسخة الاحتياطية ✔ احتفظي بالملف في مكان آمن.";
  });
  $("backup-import").addEventListener("change", e => {
    const file = e.target.files && e.target.files[0]; if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      let obj;
      try { obj = JSON.parse(String(reader.result)); }
      catch (err) { alert("تعذّر قراءة الملف، تأكدي أنه ملف النسخة الاحتياطية."); return; }
      const problem = validateBackup(obj);
      if (problem) { alert(problem); return; }
      if (!confirm(`استيراد النسخة؟\nفيها ${obj.family.length} وصفة عائلة و${(obj.orders || []).length} طلب.\nستحل محل البيانات الحالية على هذا الجوال.`)) return;
      familyRecipes = asArray(obj.family).map((r,i)=>normalizeRecipe(Object.assign({},asObject(r),{family:true}),i));
      favorites = asArray(obj.favorites).map(String);
      orders = normalizeRecordList(obj.orders,{customer:"",recipe:"",qty:"",date:"",price:"",deposit:"",status:"جديد"});
      costs = asObject(obj.costs); notes = asObject(obj.notes);
      shopping = normalizeRecordList(obj.shopping,{name:"",qty:"",unit:"",done:false});
      catalog = asObject(obj.catalog);
      customers = normalizeRecordList(obj.customers,{name:"",phone:"",notes:""});
      inventory = normalizeRecordList(obj.inventory,{name:"",qty:"0",unit:"غ",alertAt:"0",expiry:""});
      readyProducts = normalizeRecordList(obj.readyProducts,{name:"",qty:"",expiry:"",price:""});
      videos = asArray(obj.videos);
      if (obj.shop) shop = {name:asText(asObject(obj.shop).name,"دار موح")||"دار موح",phone:asText(asObject(obj.shop).phone,"")};
      if (obj.alertSettings) alertSettings = Object.assign({}, DEFAULT_ALERT_SETTINGS, obj.alertSettings);
      const familyOk = await saveFamily(familyRecipes);
      save(LS.fav, favorites); save(LS.orders, orders);
      save(LS.costs, costs); save(LS.notes, notes); save(LS.shopping, shopping); save(LS.catalog, catalog);
      save(LS.customers, customers); save(LS.inventory, inventory); save(LS.readyProducts, readyProducts); save(LS.shop, shop); save(LS.videos, videos);
      save(LS.alertSettings, alertSettings);
      $("backup-status").textContent = familyOk
        ? "استُوردت النسخة بنجاح ✔"
        : "استُوردت البيانات، لكن تعذّر حفظ بعض الصور على هذا الجوال؛ النسخة الأصلية ما زالت عندك في الملف.";
      setTab("family");
      toast("رجعت بياناتك كلها 🌸");
    };
    reader.readAsText(file);
    e.target.value = "";
  });

  // --- الوضع الليلي ---
  function applyTheme() {
    const dark = load(LS.theme, "") === "dark";
    document.body.classList.toggle("dark", dark);
    $("theme-toggle").textContent = dark ? "☀️" : "🌙";
  }
  function toggleTheme() {
    save(LS.theme, load(LS.theme, "") === "dark" ? "light" : "dark");
    applyTheme();
  }
  $("theme-toggle").addEventListener("click", toggleTheme);
  $("theme-toggle-2").addEventListener("click", toggleTheme);
  applyTheme();

  // --- تثبيت التطبيق (PWA) ---
  let installPrompt = null;
  window.addEventListener("beforeinstallprompt", e => {
    e.preventDefault(); installPrompt = e;
    $("install-btn").classList.remove("hidden");
    $("install-btn-2").classList.remove("hidden");
  });
  async function doInstall() {
    if (!installPrompt) { setTab("more"); return; }
    installPrompt.prompt();
    try { await installPrompt.userChoice; } catch (e) { /* أُلغي */ }
    installPrompt = null;
    $("install-btn").classList.add("hidden");
    $("install-btn-2").classList.add("hidden");
  }
  $("install-btn").addEventListener("click", doInstall);
  $("install-btn-2").addEventListener("click", doInstall);
  window.addEventListener("appinstalled", () => {
    $("install-btn").classList.add("hidden");
    $("install-btn-2").classList.add("hidden");
    $("install-hint").textContent = "التطبيق مثبّت على جوالك ✔ يعمل حتى دون إنترنت.";
  });
  if ("serviceWorker" in navigator && /^https?:$/.test(location.protocol)) {
    let swReloaded = false;
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (swReloaded || sessionStorage.getItem("dar-mouh-sw-reloaded")) return;
      swReloaded = true; sessionStorage.setItem("dar-mouh-sw-reloaded","1");
      location.reload();
    });
    navigator.serviceWorker.register("sw.js", { updateViaCache: "none" })
      .then(reg => reg.update()).catch(() => { /* دون إنترنت اختياري */ });
  }

  // ===== قسم «شغلي» — لوحة أعمالها التجارية =====
  let bizView = "dashboard";
  const todayISO = () => new Date().toISOString().slice(0, 10);
  const tomorrowISO = () => new Date(Date.now() + 86400000).toISOString().slice(0, 10);
  function orderProfit(o) {
    const r = allRecipes().find(x => x.name === o.recipe);
    if (!r || !costs[r.id] || !o.price) return null;
    const c = costs[r.id];
    const batchCost = calcCost(includedCostPrices(r, c), c.extra, 0, 1).batch;
    if (!batchCost) return null;
    return (parseFloat(o.price) || 0) - batchCost;
  }
  function renderBusiness() {
    document.querySelectorAll("#biz-nav [data-biz]").forEach(b =>
      b.classList.toggle("active", b.dataset.biz === bizView));
    const box = $("biz-content");
    if (bizView === "dashboard") box.innerHTML = bizDashboardHTML();
    else if (bizView === "production") { box.innerHTML = bizProductionHTML(); bindProduction(); }
    else if (bizView === "planner") { box.innerHTML = bizPlannerHTML(); bindPlanner(); }
    else if (bizView === "pricing") { box.innerHTML = bizPricingHTML(); bindPricing(); }
    else if (bizView === "customers") { box.innerHTML = bizCustomersHTML(); bindCustomers(); }
    else if (bizView === "inventory") { box.innerHTML = bizInventoryHTML(); bindInventory(); }
    else if (bizView === "reports") box.innerHTML = bizReportsHTML();
    else if (bizView === "settings") { box.innerHTML = bizSettingsHTML(); bindSettings(); }
    box.querySelectorAll("[data-biz-goto]").forEach(b =>
      b.addEventListener("click", () => { bizView = b.dataset.bizGoto; renderBusiness(); }));
    box.querySelectorAll("[data-open-order]").forEach(b =>
      b.addEventListener("click", () => setTab("orders")));
  }
  $("biz-nav").addEventListener("click", e => {
    const b = e.target.closest("[data-biz]"); if (!b) return;
    bizView = b.dataset.biz; renderBusiness();
  });
  function bizDashboardHTML() {
    const today = todayISO(), tomorrow = tomorrowISO();
    const stats = ordersStats(orders, new Date());
    const salesToday = orders.filter(o => o.status === "تم التسليم" && o.date === today)
      .reduce((s, o) => s + (parseFloat(o.price) || 0), 0);
    const profits = orders.filter(o => o.status === "تم التسليم").map(orderProfit).filter(v => v !== null);
    const profitTotal = profits.reduce((s, v) => s + v, 0);
    const dueToday = orders.filter(o => o.date === today && o.status !== "تم التسليم");
    const dueTomorrow = orders.filter(o => o.date === tomorrow && o.status !== "تم التسليم");
    const upcoming = sortOrders(orders.filter(o => o.date >= today && o.status !== "تم التسليم")).slice(0, 6);
    const lowStock = inventory.filter(i => (parseFloat(i.qty) || 0) <= (parseFloat(i.alertAt) || 0));
    const orderLine = o => `<div class="biz-line"><span><b>${esc(o.customer)}</b> — ${esc(o.recipe)}${o.qty ? " (" + esc(o.qty) + ")" : ""}</span>
      <span class="biz-line-meta">📅 ${esc(o.date)} · ${esc(o.status)}</span></div>`;
    return `
      <div class="sales-summary">
        <div class="box">مبيعات اليوم<b>${money(salesToday)}</b></div>
        <div class="box">مبيعات هذا الشهر<b>${money(stats.monthSales)}</b></div>
        <div class="box">أرباح تقديرية (مسلّمة)<b>${profits.length ? money(profitTotal) : "—"}</b>
          <small>${profits.length ? "من " + profits.length + " طلب محسوب التكلفة" : "احسبي تكلفة وصفاتك أولًا"}</small></div>
        <div class="box">طلبات قيد الانتظار<b>${orders.filter(o => o.status !== "تم التسليم").length}</b></div>
      </div>
      ${dueToday.length ? `<div class="biz-alert urgent">⏰ عندك ${dueToday.length} طلب تسليمه <b>اليوم</b>!
        ${dueToday.map(orderLine).join("")}
        <button class="btn-primary" data-open-order>افتحي الطلبات</button></div>` : ""}
      ${dueTomorrow.length ? `<div class="biz-alert">📅 عندك ${dueTomorrow.length} طلب تسليمه <b>غدًا</b>، جهّزي مكوناته من اليوم.
        ${dueTomorrow.map(orderLine).join("")}</div>` : ""}
      ${lowStock.length ? `<div class="biz-alert">⚠️ مكونات قربت تخلص: ${lowStock.map(i => esc(i.name)).join("، ")}
        <button class="btn-soft" data-biz-goto="inventory">افتحي المخزون</button></div>` : ""}
      <h3>📦 الطلبات القادمة</h3>
      ${upcoming.length ? upcoming.map(orderLine).join("") : `<p class="empty">لا طلبات قادمة 🌸</p>`}
      <div class="panel-actions">
        <button class="btn-primary" data-open-order>➕ طلب جديد</button>
        <button class="btn-soft" data-biz-goto="customers">👩 الزبائن</button>
        <button class="btn-soft" data-biz-goto="inventory">🧺 المخزون</button>
        <button class="btn-soft" data-biz-goto="reports">📊 التقارير</button>
      </div>`;
  }
  // --- مخطط إنتاج أسبوعي ---
  function bizPlannerHTML() {
    const plan = weeklyProductionPlan(orders, todayISO(), 7);
    const dayName = iso => new Date(iso+"T12:00:00").toLocaleDateString("ar-DZ",{weekday:"long"});
    return `<h3>🗓️ مخطط إنتاج الأسبوع</h3>
      <p class="hint">من طلباتك غير المسلّمة: وش تحضّري كل يوم، ووش تجهّزيه من الليلة اللي قبلها.</p>
      <div class="panel-actions"><button class="btn-primary" id="planner-shopping">🛒 مكونات طلبات الأسبوع للتسوق</button>
      <button class="btn-soft" id="planner-print">🖨 طباعة المخطط</button></div>
      ${plan.map(d=>`<div class="order-card planner-day">
        <div class="info"><b>${dayName(d.date)} — ${esc(d.date)}</b>
        ${d.orders.length?`<br>${d.tasks.map(t=>`🧁 ${esc(t.recipe)}${t.qty?" ("+esc(t.qty)+")":""} — ${esc(t.customer)} · ${esc(t.status)}`).join("<br>")}
        <br><span class="hint">ليلة ${esc(d.prepDate)}: جهّزي المكونات والحشوات والعلب، وراجعي الصلاحية والمخزون.</span>
        <br><span class="hint">قيمة طلبات اليوم: ${money(d.total)}</span>`
        :`<br><span class="hint">ما كانش طلبات تسليم هذا اليوم 🌸 استغليه للتحضير أو تجربة وصفة.</span>`}</div>
      </div>`).join("")}`;
  }
  function bindPlanner() {
    const shopBtn=$("planner-shopping"), printBtn=$("planner-print");
    if (shopBtn) shopBtn.addEventListener("click",()=>{
      const plan=weeklyProductionPlan(orders,todayISO(),7);
      const names=new Set(plan.flatMap(d=>d.orders.map(o=>o.recipe)));
      let added=0;
      names.forEach(name=>{
        const r=allRecipes().find(x=>x.name===name); if(!r) return;
        r.ingredients.filter(i=>!ingOptional(i)).forEach(ing=>{
          shopping.push({id:"shop-"+Date.now()+"-"+Math.random().toString(36).slice(2,7),
            name:ing[2],qty:formatQty(ing[0],ing[1]),unit:ing[1],from:"مخطط الأسبوع — "+r.name,done:false,optional:false});
          added++;
        });
      });
      save(LS.shopping,shopping);
      toast(added?`تزيدت ${added} مكونات لقائمة التسوق 🛒`:"ما كانش طلبات هذا الأسبوع باش نزيدو مكوناتها.",added?"success":"warn");
    });
    if (printBtn) printBtn.addEventListener("click",()=>{
      const plan=weeklyProductionPlan(orders,todayISO(),7);
      $("print-area").innerHTML=`<h1>🗓️ مخطط إنتاج الأسبوع — ${esc(shop.name||"دار موح")}</h1>`+
        plan.map(d=>`<h2>${esc(d.date)}</h2>${d.orders.length?`<ul>${d.tasks.map(t=>`<li>${esc(t.recipe)} ${esc(t.qty)} — ${esc(t.customer)} (${esc(t.status)})</li>`).join("")}</ul><p>التحضير من ليلة ${esc(d.prepDate)}</p>`:"<p>لا طلبات.</p>"}`).join("");
      window.print();
    });
  }
  // --- هامش ربح وسعر سوق ---
  function bizPricingHTML() {
    const opts=allRecipes().map(r=>`<option value="${r.id}">${esc(r.name)}</option>`).join("");
    return `<h3>💹 حاسبة هامش الربح وسعر السوق</h3>
      <p class="hint">اكتبي تكلفة الدفعة كاملة، الهامش اللي تبغيه، وسعر المنافس إن تعرفيه. نقترحو سعرًا يحفظ ربحك وما يبعدش على السوق.</p>
      <div class="form-row">
        <label>الوصفة<select id="pricing-recipe" class="wiz-input">${opts}</select></label>
        <label>تكلفة الدفعة (دج)<input id="pricing-cost" type="number" min="0" step="any" class="wiz-input"></label>
        <label>هامش الربح على التكلفة %<input id="pricing-margin" type="number" min="0" step="any" class="wiz-input" value="50"></label>
        <label>سعر المنافس لنفس الدفعة (دج)<input id="pricing-competitor" type="number" min="0" step="any" class="wiz-input"></label>
        <label>عدد الحبات<input id="pricing-pieces" type="number" min="1" class="wiz-input" value="20"></label>
      </div>
      <div id="pricing-result" class="conv-result" aria-live="polite"></div>
      <div class="panel-actions"><button class="btn-primary" id="pricing-apply">✅ اعتمدي السعر المقترح في الكتالوج</button></div>`;
  }
  function bindPricing() {
    const draw=()=>{
      const r=allRecipes().find(x=>x.id===$("pricing-recipe").value);
      const res=marginPricing($("pricing-cost").value,$("pricing-margin").value,$("pricing-competitor").value,$("pricing-pieces").value);
      $("pricing-result").innerHTML=res.cost?`<div class="sales-summary">
        <div class="box">سعر الهامش المستهدف<b>${money(res.target)}</b></div>
        <div class="box">السعر المقترح<b>${money(res.suggested)}</b><small>${money(res.perPiece)} للحبة</small></div>
        <div class="box">الربح في الدفعة<b>${money(res.profit)}</b><small>هامش ${res.marginOnPrice}% من سعر البيع</small></div></div>
        <p>${esc(res.note)}</p>`:"اكتبي تكلفة الدفعة أولًا. إلا حسبتيها في صفحة الوصفة، اختاري الوصفة وتتعبّى وحدها.";
      return {r,res};
    };
    const fill=()=>{
      const r=allRecipes().find(x=>x.id===$("pricing-recipe").value); const c=r&&costs[r.id];
      if(c){ const calc=calcCost(includedCostPrices(r,c),c.extra,c.margin,c.pieces);
        if(calc.batch>0) $("pricing-cost").value=Math.round(calc.batch);
        $("pricing-margin").value=c.margin??50; $("pricing-pieces").value=c.pieces||((r.yield&&r.yield.pieces)||r.servings); }
      draw();
    };
    ["pricing-cost","pricing-margin","pricing-competitor","pricing-pieces"].forEach(id=>$(id).addEventListener("input",draw));
    $("pricing-recipe").addEventListener("change",fill); fill();
    $("pricing-apply").addEventListener("click",()=>{
      const {r,res}=draw(); if(!r||!res.cost){toast("اكتبي التكلفة أولًا 💹","warn");return;}
      catalog[r.id]=Object.assign({},catalog[r.id],{selected:true,price:String(Math.round(res.suggested))});
      save(LS.catalog,catalog); toast(`اعتمدنا ${money(res.suggested)} ل${r.name} في الكتالوج ✅`);
    });
  }
  // --- الزبائن ---
  function customerOrders(c) {
    return orders.filter(o => o.customerId === c.id || o.customer === c.name);
  }
  function waLink(phone, text) {
    let digits = String(phone || "").replace(/[^\d]/g, "");
    if (digits.startsWith("0")) digits = "213" + digits.slice(1);
    return "https://wa.me/" + digits + (text ? "?text=" + encodeURIComponent(text) : "");
  }
  function bizCustomersHTML() {
    return `
      <form id="customer-form" class="order-form">
        <h3>➕ زبونة جديدة</h3>
        <div class="form-row">
          <label>الاسم *<input name="name" required ></label>
          <label>رقم الهاتف / واتساب<input name="phone" inputmode="tel" ></label>
          <label>ملاحظات<input name="notes" ></label>
        </div>
        <button type="submit" class="btn-primary big">حفظ الزبونة 💾</button>
      </form>
      ${customers.length ? customers.map(c => {
        const mine = customerOrders(c);
        const spent = mine.filter(o => o.status === "تم التسليم")
          .reduce((s, o) => s + (parseFloat(o.price) || 0), 0);
        return `<div class="order-card">
          <div class="info"><b>👩 ${esc(c.name)}</b>${c.phone ? " · 📞 " + esc(c.phone) : ""}
            ${c.notes ? "<br><span class=\"hint\">" + esc(c.notes) + "</span>" : ""}
            <br><span class="hint">${mine.length} طلب · اشترت بـ ${money(spent)}</span>
            ${mine.length ? `<details><summary>سجل طلباتها</summary>
              ${sortOrders(mine).map(o => `<div class="biz-line"><span>${esc(o.recipe)}${o.qty ? " (" + esc(o.qty) + ")" : ""}</span>
                <span class="biz-line-meta">📅 ${esc(o.date)} · ${esc(o.status)}${o.price ? " · " + money(parseFloat(o.price)) : ""}</span></div>`).join("")}
              </details>` : ""}
          </div>
          ${c.phone ? `<a class="btn-soft" href="${waLink(c.phone, "السلام عليكم 🌸 معك " + (shop.name || "دار موح"))}" target="_blank" rel="noopener">💬 واتساب</a>` : ""}
          <button class="icon-btn" data-customer-del="${c.id}" aria-label="حذف الزبونة">🗑</button>
        </div>`;
      }).join("") : `<p class="empty">لا زبائن بعد 🌸 أضيفي أول زبونة، أو ستُضاف وحدها عند تسجيل طلب باسمها.</p>`}`;
  }
  function bindCustomers() {
    const form = $("customer-form");
    if (form) form.addEventListener("submit", e => {
      e.preventDefault();
      const f = new FormData(e.target);
      customers.push({ id: "cust-" + Date.now(), name: String(f.get("name")).trim(),
        phone: String(f.get("phone") || "").trim(), notes: String(f.get("notes") || "").trim() });
      save(LS.customers, customers); renderBusiness();
      toast("حُفظت الزبونة 👩");
    });
    document.querySelectorAll("[data-customer-del]").forEach(b =>
      b.addEventListener("click", () => {
        const c = customers.find(x => x.id === b.dataset.customerDel);
        if (c && confirm(`حذف الزبونة «${c.name}»؟ طلباتها القديمة تبقى.`)) {
          customers = customers.filter(x => x.id !== c.id);
          save(LS.customers, customers); renderBusiness();
        }
      }));
  }
  // --- المخزون ---
  function bizInventoryHTML() {
    const low = inventory.filter(i => (parseFloat(i.qty) || 0) <= (parseFloat(i.alertAt) || 0));
    return `
      ${low.length ? `<div class="biz-alert urgent">⚠️ انتبهي، قرب يخلص: ${low.map(i =>
        esc(i.name) + " (" + esc(i.qty) + " " + esc(i.unit) + ")").join("، ")}</div>` : ""}
      <form id="inventory-form" class="order-form">
        <h3>➕ مكون في المخزون</h3>
        <div class="form-row">
          <label>المكون *<input name="name" required ></label>
          <label>الكمية<input name="qty" type="number" min="0" step="any" inputmode="decimal" value="1000"></label>
          <label>الوحدة<select name="unit">${UNITS.map(u => `<option>${u}</option>`).join("")}</select></label>
          <label>نبّهيني إذا نقص عن<input name="alertAt" type="number" min="0" step="any" inputmode="decimal" value="200"></label>
          <label>تاريخ الصلاحية<input name="expiry" type="date"></label>
        </div>
        <button type="submit" class="btn-primary big">حفظ في المخزون 💾</button>
      </form>
      ${inventory.length ? inventory.map(i => {
        const isLow = (parseFloat(i.qty) || 0) <= (parseFloat(i.alertAt) || 0);
        const exp = expiryStatus(i, todayISO(), alertSettings.expiryWarnDays);
        return `<div class="order-card ${isLow || exp.state==="expired" ? "low-stock" : ""}">
          <div class="info"><b>${isLow ? "⚠️ " : "🧺 "}${esc(i.name)}</b> — ${esc(i.qty)} ${esc(i.unit)}
            <span class="hint">(تنبيه عند ${esc(i.alertAt)} ${esc(i.unit)})</span>
            ${i.expiry?`<br><span class="expiry-badge ${exp.state}">📅 ${esc(exp.label)} (${esc(i.expiry)})</span>`:""}</div>
          <label class="inv-expiry">الصلاحية<input type="date" data-inv-expiry="${i.id}" value="${esc(i.expiry||"")}"></label>
          <input type="number" min="0" step="any" inputmode="decimal" class="inv-qty"
            data-inv-qty="${i.id}" value="${esc(i.qty)}" aria-label="كمية ${esc(i.name)}">
          <button class="icon-btn" data-inv-del="${i.id}" aria-label="حذف">🗑</button>
        </div>`;
      }).join("") : `<p class="empty">المخزون فارغ 🧺 أضيفي مكوناتك لتنبيهك قبل أن تخلص.</p>`}
      <p class="hint">من صفحة أي طلب يمكنك خصم مكونات الوصفة من المخزون بضغطة واحدة.</p>
      <form id="ready-form" class="order-form">
        <h3>🧁 منتجات جاهزة وصلاحيتها</h3>
        <div class="form-row">
          <label>المنتج *<input name="name" required></label>
          <label>الكمية<input name="qty"></label>
          <label>يُستهلك قبل<input name="expiry" type="date"></label>
          <label>السعر (دج)<input name="price" type="number" min="0" step="any"></label>
        </div>
        <button type="submit" class="btn-primary big">حفظ المنتج الجاهز 💾</button>
      </form>
      ${readyProducts.length?readyProducts.map(i=>{const exp=expiryStatus(i,todayISO(),alertSettings.expiryWarnDays);
        return `<div class="order-card ${exp.state==="expired"?"low-stock":""}"><div class="info"><b>🧁 ${esc(i.name)}</b>${i.qty?" — "+esc(i.qty):""}${i.price?" · "+money(parseFloat(i.price)):""}
        ${i.expiry?`<br><span class="expiry-badge ${exp.state}">📅 ${esc(exp.label)} (${esc(i.expiry)})</span>`:""}</div>
        <button class="icon-btn" data-ready-del="${i.id}" aria-label="حذف المنتج">🗑</button></div>`;}).join("")
        :`<p class="empty">ما كانش منتجات جاهزة مسجلة 🧁 سجّليها باش ننبهوك قبل ما تخلص صلاحيتها.</p>`}`;
  }
  function bindInventory() {
    const form = $("inventory-form");
    if (form) form.addEventListener("submit", e => {
      e.preventDefault();
      const f = new FormData(e.target);
      inventory.push({ id: "inv-" + Date.now(), name: String(f.get("name")).trim(),
        qty: String(f.get("qty") || "0"), unit: String(f.get("unit")), alertAt: String(f.get("alertAt") || "0"),
        expiry: String(f.get("expiry") || "") });
      save(LS.inventory, inventory); renderBusiness();
    });
    document.querySelectorAll("[data-inv-qty]").forEach(inp =>
      inp.addEventListener("change", () => {
        const it = inventory.find(x => x.id === inp.dataset.invQty);
        if (it) { it.qty = inp.value; save(LS.inventory, inventory); renderBusiness(); }
      }));
    document.querySelectorAll("[data-inv-expiry]").forEach(inp =>
      inp.addEventListener("change", () => {
        const it = inventory.find(x => x.id === inp.dataset.invExpiry);
        if (it) { it.expiry = inp.value; save(LS.inventory, inventory); renderBusiness(); renderReminders(); }
      }));
    const readyForm = $("ready-form");
    if (readyForm) readyForm.addEventListener("submit", e => {
      e.preventDefault(); const f = new FormData(e.target);
      readyProducts.push({ id: "ready-" + Date.now(), name: String(f.get("name")).trim(),
        qty: String(f.get("qty") || "").trim(), expiry: String(f.get("expiry") || ""),
        price: String(f.get("price") || "") });
      save(LS.readyProducts, readyProducts); renderBusiness(); renderReminders();
      toast("حُفظ المنتج الجاهز 🧁");
    });
    document.querySelectorAll("[data-ready-del]").forEach(b =>
      b.addEventListener("click", () => {
        readyProducts = readyProducts.filter(x => x.id !== b.dataset.readyDel);
        save(LS.readyProducts, readyProducts); renderBusiness(); renderReminders();
      }));
    document.querySelectorAll("[data-inv-del]").forEach(b =>
      b.addEventListener("click", () => {
        inventory = inventory.filter(x => x.id !== b.dataset.invDel);
        save(LS.inventory, inventory); renderBusiness();
      }));
  }
  function deductInventoryForOrder(o) {
    const r = allRecipes().find(x => x.name === o.recipe);
    if (!r) { alert("هذه الوصفة غير موجودة في التطبيق، لا يمكن الخصم وحدها."); return; }
    let deducted = 0; const missing = [];
    r.ingredients.filter(ing => !ingOptional(ing)).forEach(([qty, unit, name]) => {
      const it = inventory.find(i => normalizeArabic(i.name) === normalizeArabic(name) && i.unit === unit)
        || inventory.find(i => normalizeArabic(name).includes(normalizeArabic(i.name)) && i.unit === unit);
      if (it) { it.qty = String(Math.max(0, (parseFloat(it.qty) || 0) - qty)); deducted++; }
      else missing.push(name);
    });
    o.deducted = true;
    save(LS.inventory, inventory); save(LS.orders, orders);
    alert(`خُصم ${deducted} مكون من المخزون 🧺` +
      (missing.length ? `\nغير موجودة في المخزون: ${missing.join("، ")}` : ""));
    renderOrders();
  }
  // --- فاتورة / إيصال ---
  function invoiceText(o) {
    const price = parseFloat(o.price) || 0, deposit = parseFloat(o.deposit) || 0;
    return `🧾 فاتورة — ${shop.name || "دار موح"}\n` +
      `الزبونة: ${o.customer}\n` +
      `🧁 ${o.recipe}${o.qty ? " (" + o.qty + ")" : ""} — ${price ? price + " دج" : "—"}\n` +
      `المجموع: ${price} دج\n` +
      (deposit ? `العربون المدفوع: ${deposit} دج\nالمتبقي: ${price - deposit} دج\n` : "") +
      `📅 تاريخ التسليم: ${o.date}\nشكرًا لثقتك، وبالهناء والشفاء ❤️` +
      (shop.phone ? `\n📞 ${shop.phone}` : "");
  }
  function printInvoice(o) {
    const price = parseFloat(o.price) || 0, deposit = parseFloat(o.deposit) || 0;
    $("print-area").innerHTML = `
      <h1>🧾 ${esc(shop.name || "دار موح")}</h1>
      <p class="meta">فاتورة بيع${shop.phone ? " · 📞 " + esc(shop.phone) : ""}</p>
      <p>الزبونة: <b>${esc(o.customer)}</b> &nbsp;|&nbsp; تاريخ التسليم: ${esc(o.date)}</p>
      <ul><li>${esc(o.recipe)}${o.qty ? " (" + esc(o.qty) + ")" : ""} — <b>${price ? money(price) : "—"}</b></li></ul>
      <p><b>المجموع: ${money(price)}</b></p>
      ${deposit ? `<p>العربون المدفوع: ${money(deposit)}<br><b>المتبقي: ${money(price - deposit)}</b></p>` : ""}
      <p class="meta">شكرًا لثقتك، وبالهناء والشفاء ❤️</p>`;
    window.print();
  }
  // --- التقارير ---
  function bizReportsHTML() {
    const delivered = orders.filter(o => o.status === "تم التسليم");
    const byMonth = {};
    delivered.forEach(o => {
      const ym = String(o.date || "").slice(0, 7); if (!ym) return;
      byMonth[ym] = (byMonth[ym] || 0) + (parseFloat(o.price) || 0);
    });
    const months = Object.keys(byMonth).sort().slice(-6);
    const maxMonth = Math.max(1, ...months.map(m => byMonth[m]));
    const byRecipe = {}, byCustomer = {};
    delivered.forEach(o => {
      byRecipe[o.recipe] = (byRecipe[o.recipe] || 0) + 1;
      byCustomer[o.customer] = (byCustomer[o.customer] || 0) + (parseFloat(o.price) || 0);
    });
    const topRecipes = Object.entries(byRecipe).sort((a, b) => b[1] - a[1]).slice(0, 5);
    const topCustomers = Object.entries(byCustomer).sort((a, b) => b[1] - a[1]).slice(0, 5);
    const bar = (label, value, max, suffix) => `
      <div class="report-row"><span class="report-label">${esc(label)}</span>
        <span class="report-bar"><span style="width:${Math.round(value / max * 100)}%"></span></span>
        <b>${suffix}</b></div>`;
    if (!delivered.length) return `<p class="empty">لا مبيعات مسلّمة بعد 📊<br>سلّمي أول طلب وستظهر تقاريرك هنا.</p>`;
    return `
      <h3>💰 المبيعات الشهرية</h3>
      ${months.map(m => bar(m, byMonth[m], maxMonth, money(byMonth[m]))).join("")}
      <h3>🧁 أكثر الوصفات مبيعًا</h3>
      ${topRecipes.map(([name, n]) => bar(name, n, topRecipes[0][1], n + " طلب")).join("")}
      <h3>👩 أفضل الزبائن</h3>
      ${topCustomers.map(([name, v]) => bar(name, v, Math.max(1, topCustomers[0][1]), money(v))).join("")}`;
  }
  // --- إعدادات المحل والقفل ---
  function bizSettingsHTML() {
    const pinOn = !!load(LS.pin, "");
    return `
      <form id="shop-form" class="order-form">
        <h3>🏪 محلّك</h3>
        <div class="form-row">
          <label>اسم مشروعك التجاري<input name="name" value="${esc(shop.name || "دار موح")}"
            ></label>
          <label>رقم هاتفك / واتساب للطلبات<input name="phone" inputmode="tel"
            value="${esc(shop.phone || "")}" ></label>
        </div>
        <p class="hint">يظهر الاسم والرقم في الفواتير والكتالوج والملصقات.</p>
        <button type="submit" class="btn-primary big">حفظ الإعدادات 💾</button>
      </form>
      <div class="more-block">
        <h3>🔒 قفل التطبيق برقم سري</h3>
        <p class="hint">بياناتك كلها محفوظة على هذا الجوال فقط، لا تذهب لأي مكان. القفل اختياري: إذا فعّلتِه سيطلب التطبيق رقمك السري عند كل فتح.</p>
        ${pinOn
          ? `<p>القفل مفعّل ✔</p><button class="btn-soft danger" id="pin-remove">إلغاء القفل</button>`
          : `<div class="form-row">
               <label>رقم سري من 4 أرقام<input id="pin-new" type="password" inputmode="numeric"
                 maxlength="4" pattern="[0-9]{4}" placeholder="••••"></label>
             </div>
             <button class="btn-primary" id="pin-set">تفعيل القفل 🔒</button>`}
      </div>`;
  }
  async function pinHash(pin) {
    try {
      const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("halawiyat:" + pin));
      return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, "0")).join("");
    } catch (e) {
      let h = 0; const s = "halawiyat:" + pin;
      for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
      return "h" + h.toString(16);
    }
  }
  function bindSettings() {
    const form = $("shop-form");
    if (form) form.addEventListener("submit", e => {
      e.preventDefault();
      const f = new FormData(e.target);
      shop = { name: String(f.get("name")).trim() || "دار موح", phone: String(f.get("phone") || "").trim() };
      if (!save(LS.shop, shop)) return;
      toast("حُفظت إعدادات محلّك 🏪");
      renderBusiness();
    });
    const setBtn = $("pin-set"), removeBtn = $("pin-remove");
    if (setBtn) setBtn.addEventListener("click", async () => {
      const pin = $("pin-new").value.trim();
      if (!/^\d{4}$/.test(pin)) { toast("الرقم السري يجب أن يكون 4 أرقام.", "warn"); return; }
      if (!save(LS.pin, await pinHash(pin))) return;
      alert("فُعّل القفل 🔒 احفظي رقمك السري جيدًا، فلا يمكن استرجاعه.");
      renderBusiness();
    });
    if (removeBtn) removeBtn.addEventListener("click", async () => {
      const pin = prompt("ادخلي رقمك السري الحالي لإلغاء القفل:");
      if (pin === null) return;
      if (await pinHash(pin.trim()) !== load(LS.pin, "")) { toast("الرقم السري غير صحيح.", "warn"); return; }
      removeStored(LS.pin);
      toast("أُلغي القفل.");
      renderBusiness();
    });
  }
  // شاشة القفل عند الفتح
  async function checkPinLock() {
    const stored = load(LS.pin, "");
    if (!stored) return;
    $("pin-lock").classList.remove("hidden");
    $("pin-unlock").addEventListener("click", async () => {
      const pin = $("pin-entry").value.trim();
      if (await pinHash(pin) === stored) {
        $("pin-lock").classList.add("hidden");
        $("pin-entry").value = "";
      } else {
        $("pin-error").textContent = "الرقم السري غير صحيح، حاولي مرة أخرى.";
        $("pin-entry").value = "";
      }
    });
    $("pin-entry").addEventListener("keydown", e => { if (e.key === "Enter") $("pin-unlock").click(); });
  }


  // ===== مساعدات متطورة =====
  // --- عندي مكونات ---
  const PANTRY_COMMON = ["سميد", "دقيق", "سكر", "سكر ناعم", "زبدة", "سمن", "بيض", "حليب",
    "لوز", "جوز", "كاوكاو", "تمر", "عسل", "شوكولاتة", "كاكاو", "جبن كريمي", "كريمة",
    "ماء زهر", "قرفة", "سمسم", "خميرة", "نشا", "فانيليا", "ليمون", "جوز هند", "بسكويت",
    "طماطم", "بصل", "فلفل", "زيتون", "جبن مبشور", "جبن مثلثات", "دجاج", "تونة",
    "لحم مفروم", "هريسة", "مارغرين", "ثوم", "معدنوس"];
  let pantryHave = asArray(load(LS.pantry, [])).map(String);
  function renderPantry() {
    $("pantry-chips").innerHTML = PANTRY_COMMON.map(name => `
      <button class="pantry-chip ${pantryHave.includes(name) ? "on" : ""}" data-pantry="${esc(name)}">
        ${pantryHave.includes(name) ? "✔ " : ""}${esc(name)}</button>`).join("") +
      pantryHave.filter(n => !PANTRY_COMMON.includes(n)).map(name => `
      <button class="pantry-chip on" data-pantry="${esc(name)}">✔ ${esc(name)}</button>`).join("");
    const results = suggestByIngredients(allRecipes(), pantryHave);
    $("pantry-results").innerHTML = !pantryHave.length
      ? `<p class="empty">علّمي على مكوناتك أعلاه أولًا 🧺</p>`
      : results.length ? `<h3>وصفات تقدرين تعملينها 🌸</h3>` + results.slice(0, 12).map(x => `
        <div class="order-card">
          <div class="info"><b>${esc(x.recipe.name)}</b>
            <span class="hint">عندك ${x.matched} من ${x.total} مكون</span>
            ${x.missing.length
              ? `<br><span class="hint">ينقصك: ${x.missing.map(esc).join("، ")}</span>`
              : `<br><span class="hint">✔ عندك كل شيء، ابدئي الآن!</span>`}
          </div>
          <button class="btn-primary" data-pantry-open="${x.recipe.id}">افتحيها</button>
        </div>`).join("")
      : `<p class="empty">لا وصفة تناسب هذه المكونات بعد، زيدي مكونات أخرى.</p>`;
  }
  $("pantry-chips").addEventListener("click", e => {
    const b = e.target.closest("[data-pantry]"); if (!b) return;
    const name = b.dataset.pantry;
    pantryHave = pantryHave.includes(name) ? pantryHave.filter(n => n !== name) : pantryHave.concat(name);
    save(LS.pantry, pantryHave); renderPantry();
  });
  $("pantry-add").addEventListener("click", () => {
    const v = $("pantry-custom").value.trim(); if (!v) return;
    if (!pantryHave.includes(v)) pantryHave.push(v);
    $("pantry-custom").value = "";
    save(LS.pantry, pantryHave); renderPantry();
  });
  $("pantry-results").addEventListener("click", e => {
    const b = e.target.closest("[data-pantry-open]"); if (!b) return;
    openDetail(allRecipes().find(r => r.id === b.dataset.pantryOpen));
  });

  // --- طلب كبير / عرس ---
  function renderBigOrder() {
    const sel = $("big-recipe");
    const prev = sel.value;
    sel.innerHTML = allRecipes().map(r => `<option value="${r.id}">${esc(r.name)}</option>`).join("");
    if (prev) sel.value = prev;
    updateBigOrder();
  }
  function currentBigPlan() {
    const r = allRecipes().find(x => x.id === $("big-recipe").value) || allRecipes()[0];
    const plan = bigOrderPlan(r, $("big-pieces").value, $("big-per-batch").value);
    return { r, plan };
  }
  function updateBigOrder() {
    if (!$("big-recipe").value) return;
    const { r, plan } = currentBigPlan();
    const c = costs[r.id];
    let costHTML = `<p class="hint">💡 احسبي تكلفة هذه الوصفة في صفحتها أولًا لتظهر هنا التكلفة وسعر البيع للطلب الكبير.</p>`;
    if (c) {
      const batch = calcCost(includedCostPrices(r, c), c.extra, c.margin, c.pieces);
      if (batch.batch > 0) costHTML = `
        <div class="sales-summary">
          <div class="box">تكلفة الطلب كله<b>${money(batch.batch * plan.batches)}</b></div>
          <div class="box">سعر البيع المقترح<b>${money(batch.sellBatch * plan.batches)}</b></div>
          <div class="box">الربح المتوقع<b>${money(batch.profit * plan.batches)}</b></div>
        </div>`;
    }
    $("big-results").innerHTML = `
      <div class="sales-summary">
        <div class="box">عدد الدفعات<b>${plan.batches}</b></div>
        <div class="box">مجموع الحبات<b>${plan.totalPieces}</b></div>
      </div>
      ${costHTML}
      <h3>🧾 المقادير الكاملة لـ ${plan.batches} دفعة من «${esc(r.name)}»</h3>
      <ul class="ingredients">${plan.ingredients.map(ing => {
        const [q, u, n] = ing;
        return `<li class="${ingOptional(ing) ? "ing-optional" : ""}"><span>${esc(n)}${optionalBadgeHTML(ing)}</span><span class="qty">${formatQty(q, u)} ${esc(u)}</span></li>`;
      }).join("")}</ul>`;
  }
  ["big-recipe", "big-pieces", "big-per-batch"].forEach(id =>
    $(id).addEventListener("input", updateBigOrder));
  $("big-recipe").addEventListener("change", () => {
    const r = allRecipes().find(x => x.id === $("big-recipe").value);
    const c = r && costs[r.id];
    $("big-per-batch").value = (c && c.pieces) || (r && r.yield && r.yield.pieces) || (r && r.servings) || 20;
    updateBigOrder();
  });
  $("big-shopping").addEventListener("click", () => {
    const { r, plan } = currentBigPlan();
    plan.ingredients.forEach(ing => {
      const [q, u, n] = ing;
      shopping.push({
        id: "shop-" + Date.now() + "-" + Math.random().toString(36).slice(2, 7),
        name: n, qty: formatQty(q, u), unit: u, from: "طلب كبير: " + r.name, done: false,
        optional: ingOptional(ing)
      });
    });
    save(LS.shopping, shopping);
    toast(`أُضيفت مقادير ${plan.batches} دفعة من «${r.name}» لقائمة التسوق 🛒`);
    setTab("shopping");
  });

  // --- خطة إنتاج اليوم (داخل شغلي) ---
  function bizProductionHTML() {
    const plan = productionPlan(orders, allRecipes(), todayISO(), tomorrowISO());
    const done = load(LS.production, {});
    if (!plan.length) return `<p class="empty">لا طلبات لليوم أو غدًا 👩‍🍳<br>لا إنتاج مجدول اليوم 🌸</p>`;
    const totalMinutes = plan.reduce((s, o) => s + o.prepMinutes, 0);
    return `
      <p class="hint">مرتبة بالأطول تحضيرًا أولًا. مجموع وقت التحضير التقريبي: ${totalMinutes} دقيقة.
      علّمي على ما أنجزتِه.</p>
      ${plan.map((o, i) => `
        <div class="order-card ${done[o.id] ? "prod-done" : ""}">
          <input type="checkbox" class="prod-check" data-prod-done="${o.id}" ${done[o.id] ? "checked" : ""}
            aria-label="أنجزت">
          <div class="info"><b>${i + 1}. ${esc(o.recipe)}</b>${o.qty ? " (" + esc(o.qty) + ")" : ""}
            — لزبونة ${esc(o.customer)}<br>
            <span class="hint">التسليم: ${o.dueLabel} ${esc(o.date)} · تحضير ≈ ${o.prepMinutes} دقيقة · ${esc(o.status)}</span>
          </div>
          <button class="btn-soft small" data-prod-open="${esc(o.recipe)}">افتحي الوصفة</button>
        </div>`).join("")}`;
  }
  function bindProduction() {
    document.querySelectorAll("[data-prod-done]").forEach(cb =>
      cb.addEventListener("change", () => {
        const done = load(LS.production, {});
        if (cb.checked) done[cb.dataset.prodDone] = todayISO();
        else delete done[cb.dataset.prodDone];
        save(LS.production, done); renderBusiness();
      }));
    document.querySelectorAll("[data-prod-open]").forEach(b =>
      b.addEventListener("click", () => {
        const r = allRecipes().find(x => x.name === b.dataset.prodOpen);
        if (r) openDetail(r);
      }));
  }

  // ===== مساعد الشيف الذكي (BYOK) =====
  const LS_AI_KEY = "halawiyat_gemini_key", LS_AI_MODEL = "halawiyat_gemini_model";
  let aiBusy = false, aiLastRecipe = null;
  function aiContext() {
    const familyNames = familyRecipes.map(r => r.name);
    const catalogNames = catalogItems().map(i => i.name + (i.price ? " (" + i.price + " دج)" : ""));
    const recent = sortOrders(orders).slice(-5).map(o => o.recipe);
    const lines = [];
    if (familyNames.length) lines.push("وصفاتها الخاصة: " + familyNames.join("، "));
    if (catalogNames.length) lines.push("ما تبيعه وأسعاره: " + catalogNames.join("، "));
    if (recent.length) lines.push("طلبات أخيرة (أصناف فقط): " + recent.join("، "));
    if (shop.name) lines.push("اسم مشروعها: " + shop.name);
    return lines.join("\n");
  }
  async function askGemini(prompt) {
    const key = load(LS_AI_KEY, "");
    if (!key) throw new Error("لا يوجد مفتاح بعد. ضعي مفتاحك في إعداد المساعد أولًا.");
    const result = await geminiFetch(fetch, key, prompt, aiContext(), load(LS_AI_MODEL, ""));
    save(LS_AI_MODEL, result.model);
    return result.text;
  }
  function aiAddMsg(text, who) {
    const box = $("ai-messages");
    const div = document.createElement("div");
    div.className = "ai-msg " + who;
    div.textContent = text;
    box.appendChild(div);
    div.scrollIntoView({ behavior: "smooth", block: "end" });
    return div;
  }
  async function aiAsk(prompt, expectRecipe) {
    if (aiBusy) return;
    const key = load(LS_AI_KEY, "");
    if (!key) { renderAI(); alert("ضعي مفتاح الذكاء الاصطناعي أولًا من شاشة الإعداد."); return; }
    aiBusy = true;
    aiAddMsg(prompt, "me");
    const thinking = aiAddMsg("🤔 المساعد يفكر…", "bot");
    try {
      const answer = await askGemini(expectRecipe ? prompt + RECIPE_JSON_INSTRUCTION : prompt);
      thinking.remove();
      if (expectRecipe) {
        const recipe = parseRecipeJSON(answer);
        if (recipe) {
          aiLastRecipe = recipe;
          aiAddMsg("🧁 " + recipe.name + "\n" + recipe.desc +
            "\n\nالمكونات:\n" + recipe.ingredients.map(ing => "- " + ing[2] + (ingOptional(ing) ? " (اختياري)" : "") + ": " + formatQty(ing[0], ing[1]) + " " + ing[1]).join("\n") +
            "\n\nالخطوات:\n" + recipe.steps.map((s, i) => (i + 1) + ". " + s).join("\n") +
            (recipe.secrets.length ? "\n\n🤫 " + recipe.secrets.join("\n🤫 ") : ""), "bot");
          const btn = document.createElement("button");
          btn.className = "btn-primary ai-save-recipe";
          btn.textContent = "💾 احفظها في وصفاتي";
          btn.addEventListener("click", async () => {
            if (!aiLastRecipe) return;
            const r = Object.assign({}, aiLastRecipe, {
              id: "family-" + Date.now(), family: true, image: "",
              art: { shape: "flower", bg: "#f9e8e8", main: "#f3d9c8", accent: "#b0526b" }
            });
            familyRecipes.push(r);
            if (!(await saveFamily(familyRecipes))) { familyRecipes.pop(); return; }
            btn.disabled = true; btn.textContent = "✔ حُفظت في وصفات العائلة";
            toast("حُفظت «" + r.name + "» في وصفاتك 🌸 جرّبيها وعدّليها على ذوقك.");
          });
          $("ai-messages").appendChild(btn);
        } else {
          aiAddMsg(answer, "bot");
          aiAddMsg("لم أستطع تحويلها لوصفة جاهزة للحفظ، لكن النص أعلاه كامل. انسخيه أو اطلبيها مرة أخرى.", "bot");
        }
      } else {
        aiAddMsg(answer, "bot");
        const btn = document.createElement("button");
        btn.className = "btn-soft ai-copy";
        btn.textContent = "📋 نسخ الرد";
        btn.addEventListener("click", async () => {
          try { await navigator.clipboard.writeText(answer); btn.textContent = "✔ نُسخ"; }
          catch (e) { alert(answer); }
        });
        $("ai-messages").appendChild(btn);
      }
    } catch (err) {
      thinking.remove();
      aiAddMsg("⚠️ " + err.message, "bot");
    } finally { aiBusy = false; }
  }
  function renderAI() {
    const key = load(LS_AI_KEY, "");
    $("ai-setup").classList.toggle("hidden", !!key);
    $("ai-chat").classList.toggle("hidden", !key);
    if (key && !$("ai-messages").children.length)
      aiAddMsg("السلام عليكم 🌸 أنا مساعد الشيف الذكي في دار موح. اسأليني عن وصفة، تسعير، إعلان لبيع حلوياتك، أو مشكلة واجهتك في المطبخ.", "bot");
  }
  $("ai-key-save").addEventListener("click", () => {
    const key = $("ai-key-input").value.trim();
    if (key.length < 10) { toast("المفتاح قصير جدًا، انسخيه كاملًا من Google AI Studio.", "warn"); return; }
    if (!save(LS_AI_KEY, key)) return;
    $("ai-key-input").value = "";
    renderAI();
    toast("حُفظ المفتاح على هذا الجوال فقط 🔒 جرّبي سؤال المساعد الآن.");
  });
  $("ai-key-remove").addEventListener("click", () => {
    if (!confirm("حذف مفتاح الذكاء الاصطناعي من هذا الجوال؟")) return;
    removeStored(LS_AI_KEY);
    removeStored(LS_AI_MODEL);
    $("ai-messages").innerHTML = "";
    renderAI();
  });
  document.querySelectorAll("[data-ai-preset]").forEach(b =>
    b.addEventListener("click", () => {
      const kind = b.dataset.aiPreset;
      if (kind === "ingredients") {
        const have = pantryHave.length ? pantryHave.join("، ") : "سميد، سكر، بيض، زبدة";
        aiAsk("عندي هذه المكونات: " + have + ". اقترح لي وصفة حلوى جزائرية أو سهلة أقدر أعملها الآن بها، ويفضل تصلح للبيع.", true);
      } else if (kind === "pricing") {
        aiAsk("ساعدني في تسعير حلوياتي للبيع المنزلي والأعراس في الجزائر: كيف أحسب السعر من التكلفة، وما هامش الربح المناسب، واقترح عروض بوكس مشكل وعروض أعراس بناءً على ما أبيعه.", false);
      } else if (kind === "ad") {
        const items = catalogItems();
        aiAsk("اكتب لي إعلانًا قصيرًا جذابًا لفيسبوك وواتساب لبيع حلوياتي" +
          (items.length ? "، وهذه أصنافي وأسعاري: " + items.map(i => i.name + (i.price ? " " + i.price + " دج" : "")).join("، ") : "") +
          ". اجعله بالدارجة الجزائرية الخفيفة مع دعوة للطلب.", false);
      } else if (kind === "problem") {
        const q = prompt("وش المشكلة اللي واجهتك في الوصفة؟");
        if (q && q.trim()) aiAsk("عندي مشكلة في وصفة: " + q.trim() + ". ما السبب وكيف أصلحها الآن، وكيف أتجنبها المرة القادمة؟", false);
      } else if (kind === "improve") {
        if (!familyRecipes.length) { alert("لا توجد وصفات خاصة بعد. أضيفي وصفتك أولًا ثم حسّنيها هنا."); return; }
        const names = familyRecipes.map((r, i) => (i + 1) + ". " + r.name).join("\n");
        const pick = prompt("أي وصفة نحسّنها؟ اكتبي رقمها:\n" + names, "1");
        const r = familyRecipes[parseInt(pick) - 1];
        if (!r) return;
        aiAsk("حسّن وصفتي «" + r.name + "» لتصبح ألذ وأصلح للبيع، وأعطني النسخة المحسنة كاملة. مكوناتي: " +
          r.ingredients.map(ing => ing[0] + " " + ing[1] + " " + ing[2] + (ingOptional(ing) ? " (اختياري)" : "")).join("، ") +
          ". خطواتي: " + r.steps.join(" ثم "), true);
      } else if (kind === "recipe") {
        const idea = prompt("وش الحلوى اللي تبغين وصفتها؟");
        if (idea && idea.trim()) aiAsk("أعطني وصفة كاملة مجرّبة الأسلوب لـ: " + idea.trim() + "، بمقادير دقيقة وتصلح للبيع.", true);
      }
    }));
  $("ai-send").addEventListener("click", () => {
    const q = $("ai-input").value.trim(); if (!q) return;
    $("ai-input").value = "";
    aiAsk(q, false);
  });
  $("ai-input").addEventListener("keydown", e => { if (e.key === "Enter") $("ai-send").click(); });
  if (SpeechRec) {
    const mic = $("ai-mic");
    mic.classList.remove("hidden");
    mic.addEventListener("click", () => dictateInto($("ai-input"), true));
  }


  // ===== مكتبة فيديوهاتي =====
  let videos = load(LS.videos, []);
  const PLATFORM_ART = { youtube: "▶️", tiktok: "🎵", facebook: "📘", instagram: "📸", web: "🌐" };
  async function fetchVideoMeta(detected, rawUrl) {
    const endpoints = {
      youtube: "https://www.youtube.com/oembed?format=json&url=" + encodeURIComponent(detected.canonical),
      tiktok: "https://www.tiktok.com/oembed?url=" + encodeURIComponent(rawUrl)
    };
    const endpoint = endpoints[detected.platform];
    if (!endpoint) return null;
    try {
      const res = await fetch(endpoint);
      if (!res.ok) return null;
      const data = await res.json();
      return { title: data.title || "", thumb: data.thumbnail_url || "" };
    } catch (e) { return null; }
  }
  function renderVideos() {
    const sel = $("video-recipe");
    const prev = sel.value;
    sel.innerHTML = `<option value="">بدون ربط</option>` +
      allRecipes().map(r => `<option value="${r.id}">${esc(r.name)}</option>`).join("");
    if (prev) sel.value = prev;
    const list = searchVideos(videos, $("video-search").value, $("video-filter-tag").value);
    $("videos-empty").classList.toggle("hidden", list.length > 0);
    $("videos-list").innerHTML = list.map(v => `
      <article class="video-card">
        <div class="video-thumb">
          ${v.thumb ? `<img src="${esc(v.thumb)}" alt="" loading="lazy" decoding="async">`
            : `<div class="video-thumb-empty">${PLATFORM_ART[v.platform] || "🎬"}</div>`}
          <span class="video-platform">${esc(v.platformLabel)}</span>
          <span class="video-tag">${esc(v.tag)}</span>
        </div>
        <div class="card-body">
          <h3>${esc(v.title || "فيديو محفوظ")}</h3>
          ${v.note ? `<p class="desc">${esc(v.note)}</p>` : ""}
          ${v.recipeName ? `<p class="hint">🔗 مرتبط بوصفة: ${esc(v.recipeName)}</p>` : ""}
          <div class="video-embed hidden" id="embed-${v.id}"></div>
          <div class="card-actions wrap">
            ${v.embedUrl ? `<button class="btn-primary" data-video-play="${v.id}">▶ شغّليه هنا</button>` : ""}
            <a class="btn-soft small" href="${esc(v.url)}" target="_blank" rel="noopener">افتحيه في تطبيقه ↗</a>
            <button class="btn-soft small" data-video-convert="${v.id}">🧁 حوّليه لوصفة</button>
            <button class="del-btn" data-video-del="${v.id}" aria-label="حذف" title="حذف الفيديو">🗑</button>
          </div>
        </div>
      </article>`).join("");
  }
  $("video-form").addEventListener("submit", async e => {
    e.preventDefault();
    const rawUrl = $("video-url").value.trim();
    const detected = detectPlatform(rawUrl);
    if (!detected) { toast("هذا ليس رابطًا صحيحًا. انسخي رابط الفيديو من زر المشاركة والصقيه هنا.", "warn"); return; }
    const btn = $("video-save");
    btn.disabled = true; btn.textContent = "⏳ نجلب عنوان الفيديو…";
    const meta = await fetchVideoMeta(detected, rawUrl);
    btn.disabled = false; btn.textContent = "🎬 احفظي الفيديو";
    const recipeId = $("video-recipe").value;
    const linked = recipeId ? allRecipes().find(r => r.id === recipeId) : null;
    const video = {
      id: "vid-" + Date.now(),
      url: detected.canonical, platform: detected.platform, platformLabel: detected.label,
      embedUrl: detected.embedUrl,
      title: $("video-title").value.trim() || (meta && meta.title) || "",
      thumb: (meta && meta.thumb) || "",
      note: $("video-note").value.trim(),
      tag: $("video-tag").value,
      recipeId: recipeId || "", recipeName: linked ? linked.name : "",
      savedAt: new Date().toISOString()
    };
    videos.unshift(video);
    if (!save(LS.videos, videos)) { videos.shift(); return; }
    $("video-url").value = ""; $("video-title").value = ""; $("video-note").value = "";
    $("video-status").textContent = video.title
      ? `حُفظ «${video.title}» في مكتبتك 🎬`
      : "حُفظ الفيديو 🎬 لم نستطع جلب عنوانه، يمكنك تسميته بنفسك عند الحفظ القادم.";
    renderVideos();
  });
  $("video-search").addEventListener("input", renderVideos);
  $("video-filter-tag").addEventListener("change", renderVideos);
  $("videos-list").addEventListener("click", e => {
    const play = e.target.closest("[data-video-play]"),
      del = e.target.closest("[data-video-del]"),
      conv = e.target.closest("[data-video-convert]");
    if (play) {
      const v = videos.find(x => x.id === play.dataset.videoPlay); if (!v) return;
      const box = $("embed-" + v.id);
      if (box.classList.contains("hidden")) {
        box.innerHTML = `<div class="video-frame"><iframe src="${esc(v.embedUrl)}" title="${esc(v.title || "فيديو")}"
          loading="lazy" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
          allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe></div>`;
        box.classList.remove("hidden"); play.textContent = "⏹ أغلقي المشغل";
      } else { box.innerHTML = ""; box.classList.add("hidden"); play.textContent = "▶ شغّليه هنا"; }
    } else if (del) {
      const v = videos.find(x => x.id === del.dataset.videoDel);
      if (v && confirm(`حذف فيديو «${v.title || "فيديو محفوظ"}» من المكتبة؟`)) {
        videos = videos.filter(x => x.id !== v.id);
        save(LS.videos, videos); renderVideos();
      }
    } else if (conv) {
      const v = videos.find(x => x.id === conv.dataset.videoConvert); if (!v) return;
      openWizard(null);
      wiz.draft.name = v.title || "";
      wiz.draft.videoUrl = v.url;
      wiz.draft.desc = v.note || "وصفة من فيديو محفوظ في مكتبتي.";
      renderWizard();
      toast("افتحنا لك معالج وصفتك مع رابط الفيديو مرفقًا 🎬 كمّلي المكونات والخطوات واحفظيها.");
    }
  });
  // استقبال رابط مشارك من تطبيق آخر (PWA share_target)
  function handleSharedUrl() {
    const shared = extractSharedUrl(location.search);
    if (!shared) return;
    setTab("videos");
    $("video-url").value = shared;
    $("video-status").textContent = "وصلنا الرابط من المشاركة 🎬 اضغطي «احفظي الفيديو».";
    history.replaceState(null, "", location.pathname);
  }

  // --- إغلاق النوافذ ---
  document.querySelectorAll("[data-close]").forEach(b =>
    b.addEventListener("click", () => { $(b.dataset.close).classList.add("hidden"); if (b.dataset.close === "cook") { stopTimer(); releaseScreen(); } }));
  document.querySelectorAll(".overlay").forEach(o =>
    o.addEventListener("click", e => { if (e.target === o) { o.classList.add("hidden"); if (o.id === "cook") { stopTimer(); releaseScreen(); } } }));

  document.addEventListener("keydown", e => {
    if (e.key !== "Escape") return;
    ["cook", "labelform", "addform", "detail"].forEach(id => {
      const o = $(id);
      if (o && !o.classList.contains("hidden")) {
        o.classList.add("hidden");
        if (id === "cook") { stopTimer(); releaseScreen(); }
      }
    });
  });

  // ===== موسمية وبوكسات + تنبيهات + كرونو + مزامنة =====
  function renderSeasonalBoxes() {
    document.querySelectorAll("[data-season-filter]").forEach(b =>
      b.classList.toggle("active", b.dataset.seasonFilter === seasonFilter));
    const boxes = SEASONAL_BOXES.filter(b => !seasonFilter || b.season === seasonFilter);
    $("season-boxes").innerHTML = boxes.map(box => {
      const plan = boxPlan(box, allRecipes(), costs);
      return `<article class="season-box">
        <h3>${esc(box.name)}</h3>
        <p class="hint">${esc(box.desc)}</p>
        <ul>${plan.lines.map(l => `<li><b>${esc(l.name || l.id)}</b>: ${l.pieces} حبة
          <span class="hint">(تحتاجي ${l.batches} دفعة، والدفعة تعطي ${l.perBatch} حبة)</span></li>`).join("")}</ul>
        <div class="box-price">المجموع: ${plan.totalPieces} حبة<br>
        ${plan.completeCost
          ? `التكلفة التقديرية: <b>${money(plan.knownCost)}</b><br>سعر البيع المقترح: <b>${money(plan.knownSell)}</b>`
          : plan.knownCost > 0
            ? `تكلفة الجزء المحسوب: <b>${money(plan.knownCost)}</b> وسعر بيعه المقترح: <b>${money(plan.knownSell)}</b><br>
               <span class="hint">مازال خاصك تحسبي تكلفة: ${esc(plan.missingCost.join("، "))} من حاسبة كل وصفة باش يخرج سعر البوكس كامل.</span>`
            : `<span class="hint">احسبي تكلفة كل وصفة من حاسبتها داخل الوصفة، ومن بعد يبان هنا سعر البوكس كامل وحدو.</span>`}
        </div>
        <div class="box-actions">
          <button class="btn-primary" data-box-shopping="${box.id}">🛒 مكونات البوكس للتسوق</button>
          <button class="btn-soft" data-box-order="${box.id}">📦 سجّلي طلب بوكس</button>
        </div>
      </article>`;
    }).join("");
  }
  document.querySelectorAll("[data-season-filter]").forEach(b =>
    b.addEventListener("click", () => { seasonFilter = b.dataset.seasonFilter; render(); }));
  $("season-boxes").addEventListener("click", e => {
    const shopBtn = e.target.closest("[data-box-shopping]");
    const orderBtn = e.target.closest("[data-box-order]");
    const box = SEASONAL_BOXES.find(b => b.id === (shopBtn || orderBtn || {}).dataset?.[shopBtn ? "boxShopping" : "boxOrder"]);
    if (!box) return;
    if (shopBtn) {
      const plan = boxPlan(box, allRecipes(), costs);
      const totals = new Map();
      plan.lines.forEach(line => {
        const r = allRecipes().find(x => x.id === line.id); if (!r) return;
        r.ingredients.forEach(ing => {
          if (ingOptional(ing)) return;
          const key = ing[2] + "|" + ing[1];
          const cur = totals.get(key) || { name: ing[2], unit: ing[1], qty: 0, from: [] };
          cur.qty += ing[0] * line.batches;
          if (!cur.from.includes(r.name)) cur.from.push(r.name);
          totals.set(key, cur);
        });
      });
      let added = 0;
      totals.forEach(it => shopping.push({ id: "shop-" + Date.now() + "-" + (added++),
        name: it.name, qty: formatQty(it.qty, it.unit) + " " + it.unit,
        from: box.name + " — " + it.from.join("، "), done: false }));
      save(LS.shopping, shopping);
      toast("زيدنا مكونات " + box.name + " لقائمة التسوق 🛒 المكونات الاختيارية ما دخلناهاش.");
      setTab("shopping");
    } else if (orderBtn) {
      const plan = boxPlan(box, allRecipes(), costs);
      setTab("orders");
      const recipeSel = $("order-recipe");
      if (recipeSel) {
        const names = plan.lines.map(l => l.name).join(" + ");
        recipeSel.innerHTML = `<option>${esc(box.name + " (" + names + ")")}</option>` + recipeSel.innerHTML;
        recipeSel.selectedIndex = 0;
      }
      const form = $("order-form");
      if (form) {
        form.elements.qty.value = plan.totalPieces + " حبة";
        if (plan.completeCost) form.elements.price.value = Math.round(plan.knownSell);
        form.elements.customer.focus();
      }
      toast("وجدنا طلب " + box.name + " 📦 كمّلي اسم الزبونة وتاريخ التسليم واحفظي.");
    }
  });

  const ALERT_ICONS = { late: "⏰", "due-today": "📦", "due-tomorrow": "📅",
    "stock-low": "⚠️", "stock-near": "🧺", expiry: "📅", backup: "💾" };
  function alertIcon(a) {
    return ALERT_ICONS[a.id] || (String(a.id).startsWith("season-") ? "🌙" : "🔔");
  }
  function renderAlertsCenter() {
    const list = currentAlerts();
    renderReminders();
    $("alerts-list").innerHTML = list.length ? list.map(a => `
      <button class="alert-item ${a.kind}" data-alert-tab="${a.tab || "alerts"}">
        <span class="alert-icon">${alertIcon(a)}</span>
        <span><b>${esc(a.title.replace(/^[^\p{L}\p{N}]+/u, ""))}</b><small>${esc(a.text)}</small></span>
      </button>`).join("")
      : `<div class="empty-box"><div class="empty-icon">🌸</div>
         <p>ما كان حتى تنبيه دروك. طلباتك ومخزونك ونسختك الاحتياطية في أمان.</p></div>`;
    const s = alertSettings;
    const check = (key, label) => `<div class="alert-setting">
      <label><input type="checkbox" data-alert-setting="${key}" ${s[key] ? "checked" : ""}> ${label}</label></div>`;
    $("alert-settings").innerHTML =
      check("orders", "📦 طلبات اليوم وغدًا") +
      check("late", "⏰ الطلبات المتأخرة") +
      check("stock", "🧺 المخزون الناقص والقارب يخلص") +
      check("expiry", "📅 صلاحية المخزون والمنتجات الجاهزة") +
      check("backup", "💾 النسخة الاحتياطية القديمة") +
      check("seasons", "🌙 تجهيز رمضان والعيد") +
      `<div class="alert-setting"><label><input type="checkbox" data-alert-setting="browserNotify"
          ${s.browserNotify ? "checked" : ""}> 📲 إشعارات المتصفح</label>
        <p class="hint">${"Notification" in window
          ? "الإذن الحالي: " + ({ granted: "مسموح ✔", denied: "مرفوض من إعدادات الجوال", default: "مازال ما طلبناهش" }[Notification.permission] || Notification.permission)
          : "هذا المتصفح ما يدعمش إشعارات المتصفح."}</p></div>
       <div class="alert-setting"><label for="alert-reminder-time">🕗 وقت تذكير الطلبات</label>
         <input id="alert-reminder-time" type="time" value="${esc(s.reminderTime || "08:00")}">
         <p class="hint">من هذا الوقت يبان تنبيه طلبات اليوم في الجرس وإشعار المتصفح.</p></div>
       <div class="alert-setting"><label for="alert-season-days">🌙 التجهيز قبل الموسم (أيام)</label>
         <input id="alert-season-days" type="number" min="1" max="90" value="${parseInt(s.seasonPrepDays) || 21}"></div>
       <div class="alert-setting"><label for="alert-stock-factor">🧺 تحذير قبل حد المخزون (مرات)</label>
         <input id="alert-stock-factor" type="number" min="1" max="5" step="0.1" value="${parseFloat(s.stockWarnFactor) || 1.5}">
         <p class="hint">1.5 معناها ننبهوك كي يقرب المخزون لمرة ونص حد التنبيه.</p></div>`;
  }
  function saveAlertSettings() {
    save(LS.alertSettings, alertSettings);
    renderReminders();
    if (tab === "alerts") renderAlertsCenter();
  }
  $("alert-settings").addEventListener("change", async e => {
    const box = e.target.closest("[data-alert-setting]");
    if (box) {
      const key = box.dataset.alertSetting;
      alertSettings[key] = box.checked;
      if (key === "browserNotify" && box.checked) {
        if (!("Notification" in window)) {
          alertSettings.browserNotify = false;
          toast("هذا المتصفح ما يدعمش الإشعارات 📲 التنبيهات تبقى داخل التطبيق.", "warn");
        } else if (Notification.permission === "default") {
          const permission = await Notification.requestPermission().catch(() => "denied");
          if (permission !== "granted") {
            alertSettings.browserNotify = false;
            toast("ما عطيتيناش إذن الإشعارات 📲 التنبيهات تبقى في الجرس داخل التطبيق.", "warn");
          } else toast("تفعّلت إشعارات المتصفح 🔔");
        } else if (Notification.permission === "denied") {
          alertSettings.browserNotify = false;
          toast("الإشعارات مرفوضة من إعدادات الجوال 📲 فعّليها من إعدادات المتصفح إذا حبيتي.", "warn");
        }
      }
      saveAlertSettings();
      return;
    }
    if (e.target.id === "alert-reminder-time") alertSettings.reminderTime = e.target.value || "08:00";
    if (e.target.id === "alert-season-days")
      alertSettings.seasonPrepDays = Math.min(90, Math.max(1, parseInt(e.target.value) || 21));
    if (e.target.id === "alert-stock-factor")
      alertSettings.stockWarnFactor = Math.min(5, Math.max(1, parseFloat(e.target.value) || 1.5));
    saveAlertSettings();
  });
  function goAlertTarget(target) {
    if (target === "business") { bizView = "inventory"; setTab("business"); }
    else setTab(target || "alerts");
  }
  $("alerts-bell").addEventListener("click", () => setTab("alerts"));
  $("alerts-list").addEventListener("click", e => {
    const b = e.target.closest("[data-alert-tab]"); if (b) goAlertTarget(b.dataset.alertTab);
  });
  $("reminders").addEventListener("click", e => {
    const b = e.target.closest("[data-alert-tab]"); if (b) goAlertTarget(b.dataset.alertTab);
  });
  function maybeBrowserNotify(list) {
    if (!alertSettings.browserNotify || !("Notification" in window) ||
        Notification.permission !== "granted" || !list.length) return;
    const now = new Date();
    const reminder = String(alertSettings.reminderTime || "08:00").split(":").map(Number);
    const afterReminder = now.getHours() * 60 + now.getMinutes() >=
      (reminder[0] || 0) * 60 + (reminder[1] || 0);
    const todayKey = now.toISOString().slice(0, 10);
    const notified = load(LS.notified, {});
    let changed = false;
    list.forEach(a => {
      if (a.id === "due-today" && !afterReminder) return;
      const key = todayKey + ":" + a.id + ":" + a.title;
      if (notified[key]) return;
      try {
        const n = new Notification("دار موح — " + a.title.replace(/^[^\p{L}\p{N}]+/u, ""), { body: a.text });
        n.onclick = () => { window.focus(); goAlertTarget(a.tab); n.close(); };
        notified[key] = true; changed = true;
      } catch (err) { /* الإشعار اختياري */ }
    });
    if (changed) {
      Object.keys(notified).forEach(k => { if (!k.startsWith(todayKey)) delete notified[k]; });
      saveSoon(LS.notified, compactNotified(notified, todayKey, 30));
    }
  }

  // --- كرونومتر ومؤقتات متعددة ---
  const chrono = { running: false, startedAt: 0, elapsed: 0, handle: null, laps: [], lastLap: 0 };
  function chronoSeconds() {
    return chrono.elapsed + (chrono.running ? (Date.now() - chrono.startedAt) / 1000 : 0);
  }
  function drawChrono() { $("chrono-display").textContent = formatClock(chronoSeconds(), true); }
  function stopChrono() {
    if (chrono.running) chrono.elapsed = chronoSeconds();
    chrono.running = false;
    clearInterval(chrono.handle); chrono.handle = null;
    $("chrono-start").textContent = chrono.elapsed > 0 ? "▶ كمّلي" : "▶ ابدئي";
    drawChrono();
  }
  $("chrono-start").addEventListener("click", () => {
    if (chrono.running) { stopChrono(); return; }
    chrono.running = true; chrono.startedAt = Date.now();
    $("chrono-start").textContent = "⏸ وقّفي";
    clearInterval(chrono.handle);
    chrono.handle = setInterval(drawChrono, 100);
    keepScreenOn();
  });
  $("chrono-lap").addEventListener("click", () => {
    const total = chronoSeconds(); if (total <= 0) return;
    chrono.laps.push({ total, split: total - chrono.lastLap });
    chrono.lastLap = total;
    $("chrono-laps").innerHTML = chrono.laps.map((lap, i) =>
      `<li>لفة ${i + 1}: <b dir="ltr">${formatClock(lap.split, true)}</b>
       <span class="hint">(المجموع <span dir="ltr">${formatClock(lap.total, true)}</span>)</span></li>`).join("");
  });
  $("chrono-reset").addEventListener("click", () => {
    stopChrono(); chrono.elapsed = 0; chrono.laps = []; chrono.lastLap = 0;
    $("chrono-laps").innerHTML = ""; drawChrono();
  });
  const kitchenTimers = [];
  function renderKitchenTimers() {
    const box = $("kitchen-timers"); if (!box) return;
    box.innerHTML = kitchenTimers.map(t => `
      <div class="kitchen-timer ${t.done ? "done" : ""}" data-timer-row="${t.id}">
        <div class="kitchen-timer-head"><span>⏲ ${esc(t.name)}</span>
          <span class="kitchen-timer-time">${t.done ? "انتهى! 🎉" : formatClock(t.left)}</span></div>
        <div class="kitchen-timer-actions">
          ${t.done ? "" : `<button class="btn-soft" data-timer-pause="${t.id}">${t.running ? "⏸ وقّفي" : "▶ كمّلي"}</button>`}
          <button class="btn-soft danger" data-timer-cancel="${t.id}">إلغاء</button>
        </div>
      </div>`).join("");
  }
  function startKitchenTimer(name, seconds, sound) {
    const total = Math.max(1, Math.round(seconds) || 60);
    const item = { id: "timer-" + Date.now() + "-" + Math.random().toString(36).slice(2, 7),
      name: String(name || "مؤقت").trim() || "مؤقت", left: total, total,
      sound: sound || "bell", running: true, done: false, handle: null, endsAt: Date.now() + total * 1000 };
    const tick = () => {
      if (!item.running) return;
      item.left = Math.max(0, Math.ceil((item.endsAt - Date.now()) / 1000));
      renderKitchenTimers();
      const mt = $("mt-list");
      if (mt && document.querySelector("[data-step-timer]")) {
        let row = mt.querySelector(`[data-cook-timer="${item.id}"]`);
        if (!row) {
          row = document.createElement("div"); row.className = "mt-row";
          row.dataset.cookTimer = item.id; mt.appendChild(row);
        }
        row.innerHTML = `<span>⏲ ${esc(item.name)}</span><b>${item.done ? "انتهى! 🎉" : formatClock(item.left)}</b>`;
        row.classList.toggle("done", item.done);
      }
      if (item.left <= 0 && !item.done) {
        item.done = true; item.running = false; clearInterval(item.handle);
        beep(item.sound);
        if (navigator.vibrate) navigator.vibrate([400, 150, 400, 150, 600]);
        speakStep("انتهى مؤقت " + item.name);
        toast("⏲ انتهى مؤقت «" + item.name + "»");
        renderKitchenTimers();
      }
    };
    item.handle = setInterval(tick, 500);
    kitchenTimers.unshift(item);
    keepScreenOn();
    renderKitchenTimers(); tick();
    return item;
  }
  $("kitchen-timers").addEventListener("click", e => {
    const pause = e.target.closest("[data-timer-pause]");
    const cancel = e.target.closest("[data-timer-cancel]");
    const item = kitchenTimers.find(t => t.id === (pause || cancel || {}).dataset?.[pause ? "timerPause" : "timerCancel"]);
    if (!item) return;
    if (cancel) {
      clearInterval(item.handle);
      kitchenTimers.splice(kitchenTimers.indexOf(item), 1);
    } else if (item.running) {
      item.left = Math.max(0, Math.ceil((item.endsAt - Date.now()) / 1000));
      item.running = false; clearInterval(item.handle);
    } else {
      item.running = true; item.endsAt = Date.now() + item.left * 1000;
      clearInterval(item.handle);
      item.handle = setInterval(() => {
        item.left = Math.max(0, Math.ceil((item.endsAt - Date.now()) / 1000));
        renderKitchenTimers();
        if (item.left <= 0 && !item.done) {
          item.done = true; item.running = false; clearInterval(item.handle);
          beep(item.sound); speakStep("انتهى مؤقت " + item.name);
          toast("⏲ انتهى مؤقت «" + item.name + "»"); renderKitchenTimers();
        }
      }, 500);
    }
    renderKitchenTimers();
  });
  document.querySelectorAll("[data-quick-timer]").forEach(b =>
    b.addEventListener("click", () =>
      startKitchenTimer("مؤقت " + b.dataset.quickTimer + " دقائق",
        parseInt(b.dataset.quickTimer) * 60, $("kitchen-timer-sound").value)));
  $("kitchen-timer-add").addEventListener("click", () => {
    const mins = parseFloat($("kitchen-timer-min").value) || 0;
    if (mins <= 0) { toast("اكتبي عدد دقائق أكبر من صفر ⏲", "warn"); return; }
    startKitchenTimer($("kitchen-timer-name").value, mins * 60, $("kitchen-timer-sound").value);
    $("kitchen-timer-name").value = "";
  });
  function drawConverters() {
    $("conv-result").textContent = kitchenConvert($("conv-qty").value, $("conv-from").value);
    const pan = panScale($("pan-from-a").value, $("pan-from-b").value,
      $("pan-to-a").value, $("pan-to-b").value);
    $("oven-pan-result").innerHTML = esc(ovenConvert($("oven-temp").value)) +
      (pan ? `<br>القالب الجديد أكبر/أصغر بـ <b>${formatQty(pan.ratio, "مرة")}</b> مرة:
        اضربي كل مقادير الوصفة في ${formatQty(pan.ratio, "مرة")} باش يبقى نفس السمك.
        <span class="hint">(مساحة الأصلي ${Math.round(pan.fromArea)} سم²، الجديد ${Math.round(pan.toArea)} سم²)</span>` : "");
  }
  ["conv-qty", "conv-from", "oven-temp", "pan-from-a", "pan-from-b", "pan-to-a", "pan-to-b"]
    .forEach(id => $(id).addEventListener("input", drawConverters));
  drawConverters(); drawChrono();

  // --- حساب ومزامنة مشفرة اختيارية ---
  const SYNC_SQL = `create table if not exists public.dar_mouh_sync (
  id text primary key,
  payload jsonb not null,
  updated_at timestamptz not null default now()
);
alter table public.dar_mouh_sync enable row level security;
create policy "dar mouh sync read" on public.dar_mouh_sync
  for select to anon using (true);
create policy "dar mouh sync insert" on public.dar_mouh_sync
  for insert to anon with check (true);
create policy "dar mouh sync update" on public.dar_mouh_sync
  for update to anon using (true) with check (true);`;
  let syncConfig = load(LS.syncConfig, null);
  let syncMeta = load(LS.syncMeta, { lastSyncedAt: "", localUpdatedAt: "", status: "" });
  let syncTimer = null, syncBusy = false;
  function collectSyncData() {
    return { family: familyRecipes, favorites, orders, costs, notes, shopping, catalog,
      customers, inventory, readyProducts, shop, videos, alertSettings, pantry: pantryHave,
      production: load(LS.production, {}) };
  }
  async function applySyncData(data) {
    syncApplying = true;
    try {
      data = asObject(data);
      familyRecipes = asArray(data.family).map((r,i)=>normalizeRecipe(Object.assign({},asObject(r),{family:true}),i));
      favorites = asArray(data.favorites).map(String);
      orders = normalizeRecordList(data.orders,{customer:"",recipe:"",qty:"",date:"",price:"",deposit:"",status:"جديد"});
      costs = asObject(data.costs); notes = asObject(data.notes);
      shopping = normalizeRecordList(data.shopping,{name:"",qty:"",unit:"",done:false});
      catalog = asObject(data.catalog);
      customers = normalizeRecordList(data.customers,{name:"",phone:"",notes:""});
      inventory = normalizeRecordList(data.inventory,{name:"",qty:"0",unit:"غ",alertAt:"0",expiry:""});
      readyProducts = normalizeRecordList(data.readyProducts,{name:"",qty:"",expiry:"",price:""});
      if (data.shop) shop = {name:asText(asObject(data.shop).name,"دار موح")||"دار موح",phone:asText(asObject(data.shop).phone,"")};
      videos = asArray(data.videos);
      if (data.alertSettings)
        alertSettings = Object.assign({}, DEFAULT_ALERT_SETTINGS, data.alertSettings);
      pantryHave = asArray(data.pantry).map(String);
      const bg = { important: false };
      await saveFamily(familyRecipes, bg);
      save(LS.fav, favorites, bg); save(LS.orders, orders, bg);
      save(LS.costs, costs, bg); save(LS.notes, notes, bg); save(LS.shopping, shopping, bg);
      save(LS.catalog, catalog, bg); save(LS.customers, customers, bg);
      save(LS.inventory, inventory, bg); save(LS.readyProducts, readyProducts, bg); save(LS.shop, shop, bg); save(LS.videos, videos, bg);
      save(LS.alertSettings, alertSettings, bg); save(LS.pantry, pantryHave, bg);
      save(LS.production, data.production || {}, bg);
    } finally { syncApplying = false; }
    rodCacheKey = "";
    render(); renderReminders();
  }
  function setSyncStatus(text, kind) {
    syncMeta.status = text;
    save(LS.syncMeta, syncMeta);
    const box = $("sync-status");
    if (box) { box.textContent = text; box.className = "sync-status" + (kind ? " " + kind : ""); }
  }
  function markSyncDirty() {
    syncMeta.localUpdatedAt = new Date().toISOString();
    save(LS.syncMeta, syncMeta);
    if (!syncConfig) return;
    clearTimeout(syncTimer);
    syncTimer = setTimeout(() => syncNow(false), 2500);
  }
  async function syncNow(manual) {
    if (!syncConfig) {
      if (manual) toast("فعّلي المزامنة أولًا من إعدادات «حسابي والمزامنة» ☁️", "warn");
      return { action: "off" };
    }
    if (syncBusy) return { action: "busy" };
    if (!navigator.onLine) {
      setSyncStatus("ما كانش إنترنت دروك 📶 بياناتك محفوظة في الجوال، ونزامنوها كي ترجع الشبكة.", "error");
      return { action: "offline" };
    }
    syncBusy = true;
    try {
      const rowId = await syncRowId(syncConfig.secret);
      const headers = { apikey: syncConfig.anonKey,
        Authorization: "Bearer " + syncConfig.anonKey, "Content-Type": "application/json" };
      const getRes = await fetch(supabaseSyncUrl(syncConfig.projectUrl, rowId), { headers });
      if (!getRes.ok) throw new Error("Supabase رد بـ " + getRes.status + ". تأكدي من الرابط والمفتاح والجدول.");
      const rows = await getRes.json();
      const remote = rows && rows[0] ? rows[0] : null;
      const localUpdatedAt = syncMeta.localUpdatedAt || syncMeta.lastSyncedAt || "";
      const decision = chooseSync(localUpdatedAt,
        remote ? (remote.payload && remote.payload.updatedAt) || remote.updated_at : "",
        syncMeta.lastSyncedAt);
      if (decision.action === "download") {
        const bundle = await decryptSyncBundle(remote.payload, syncConfig.secret);
        await applySyncData(bundle.data);
        syncMeta.lastSyncedAt = bundle.updatedAt;
        syncMeta.localUpdatedAt = bundle.updatedAt;
        save(LS.syncMeta, syncMeta);
        setSyncStatus((decision.conflict
          ? "⚠️ لقينا تعديلات في جهازين، وخذينا الأحدث من الجهاز الآخر. "
          : "نزّلنا أحدث بياناتك من السحابة ✔ ") +
          "آخر مزامنة: " + new Date(bundle.updatedAt).toLocaleString("ar-DZ"), decision.conflict ? "" : "ok");
        if (manual || decision.conflict) toast("تمت المزامنة ☁️✔");
        return decision;
      }
      if (decision.action === "upload") {
        await hydrateFamilyPhotos();
        const updatedAt = localUpdatedAt || new Date().toISOString();
        const envelope = await encryptSyncBundle(
          syncBundle(collectSyncData(), updatedAt), syncConfig.secret);
        const postRes = await fetch(supabaseSyncUrl(syncConfig.projectUrl, ""), {
          method: "POST",
          headers: Object.assign({}, headers,
            { Prefer: "resolution=merge-duplicates,return=minimal" }),
          body: JSON.stringify({ id: rowId, payload: envelope, updated_at: updatedAt })
        });
        if (!postRes.ok) throw new Error("ما قدرناش نرفعو البيانات، Supabase رد بـ " + postRes.status + ".");
        syncMeta.lastSyncedAt = updatedAt;
        syncMeta.localUpdatedAt = updatedAt;
        save(LS.syncMeta, syncMeta);
        setSyncStatus((decision.conflict
          ? "⚠️ لقينا تعديلات في جهازين، ورفعنا تعديل هذا الجوال خاطر هو الأحدث. "
          : "رفعنا بياناتك مشفرة للسحابة ✔ ") +
          "آخر مزامنة: " + new Date(updatedAt).toLocaleString("ar-DZ"), decision.conflict ? "" : "ok");
        if (manual || decision.conflict) toast("تمت المزامنة ☁️✔");
        return decision;
      }
      setSyncStatus("بياناتك متزامنة أصلًا ✔ آخر مزامنة: " +
        (syncMeta.lastSyncedAt ? new Date(syncMeta.lastSyncedAt).toLocaleString("ar-DZ") : "—"), "ok");
      if (manual) toast("كلش متزامن ☁️✔");
      return decision;
    } catch (err) {
      setSyncStatus("تعذّرت المزامنة: " + err.message +
        " بياناتك ما ضاعتش، مازالت محفوظة في هذا الجوال.", "error");
      if (manual) toast("تعذّرت المزامنة ☁️ شوفي السبب في «المزيد».", "error");
      return { action: "error", error: err };
    } finally { syncBusy = false; }
  }
  function renderSyncUI() {
    const box = $("sync-ui"); if (!box) return;
    const c = syncConfig || { projectUrl: "", anonKey: "", secret: "" };
    box.innerHTML = `
      <p class="hint">المزامنة اختيارية. بلا بيها كلش يبقى في جوالك كيما قبل.
      بيها تقدري تفتحي نفس وصفاتك وطلباتك وزبائنك ومخزونك وأسعارك وفيديوهاتك من جوال آخر.
      البيانات تتتشفر في جوالك برمزك السري قبل ما تطلع، والسحابة تشوف غير نص مشفر ما يتقراش.</p>
      <ol class="sync-steps">
        <li>افتحي <b>supabase.com</b> واعملي حساب مجاني ومشروع جديد — هذي خطوة وحدة يديرها صاحب المحل مرة برك.</li>
        <li>في المشروع، روحي لـ <b>SQL Editor</b>، الصقي الكود اللي لتحت واضغطي <b>Run</b> باش يتصنع جدول واحد.</li>
        <li>من <b>Project Settings ← API</b> انسخي <b>Project URL</b> و<b>anon public key</b> والصقيهم هنا.</li>
        <li>اختاري <b>رمز مزامنة سري</b> طويل تعرفيه غير انت، واستعملي نفس الرمز في كل جهاز. إلا نسيتيه، البيانات المشفرة في السحابة ما تتفكش.</li>
      </ol>
      <pre class="sync-sql" dir="ltr">${esc(SYNC_SQL)}</pre>
      <div class="sync-actions">
        <button class="btn-soft" id="sync-copy-sql">📋 انسخي كود SQL</button>
        <a class="btn-soft" href="https://supabase.com/dashboard" target="_blank" rel="noopener"
          style="text-decoration:none;display:inline-flex;align-items:center">افتحي Supabase ↗</a>
      </div>
      <div class="sync-form">
        <label>Project URL<input id="sync-url" dir="ltr" autocomplete="off" value="${esc(c.projectUrl)}"></label>
        <label>anon public key<input id="sync-anon" dir="ltr" autocomplete="off" value="${esc(c.anonKey)}"></label>
        <label>رمز المزامنة السري<input id="sync-secret" class="secret-input" type="password"
          autocomplete="new-password" value="${esc(c.secret)}"></label>
      </div>
      <div class="sync-actions">
        <button class="btn-primary" id="sync-save">💾 احفظي وفعّلي المزامنة</button>
        <button class="btn-soft" id="sync-now" ${syncConfig ? "" : "disabled"}>☁️ زامني الآن</button>
        ${syncConfig ? `<button class="btn-soft danger" id="sync-remove">أوقفي المزامنة في هذا الجوال</button>` : ""}
      </div>
      <div id="sync-status" class="sync-status">${esc(syncMeta.status ||
        (syncConfig ? "المزامنة مفعّلة في هذا الجوال ☁️" :
          "المزامنة ماشي مفعّلة؛ بياناتك محلية في هذا الجوال برك."))}</div>
      <p class="hint">الرقم السري تاع قفل التطبيق ومفتاح مساعد الشيف ما يتزامنوش وما يطلعوش للسحابة.
      إلا عدّلتي في جهازين في نفس الوقت، الأحدث هو اللي يربح ويبان لك تنبيه بالتعارض.</p>`;
    $("sync-copy-sql").addEventListener("click", async () => {
      try { await navigator.clipboard.writeText(SYNC_SQL); toast("تنسخ كود SQL 📋 الصقيه في Supabase واضغطي Run."); }
      catch (e) { toast("ما قدرناش ننسخو وحدنا 📋 حددي الكود وانسخيه بيدك.", "warn"); }
    });
    $("sync-save").addEventListener("click", async () => {
      const projectUrl = $("sync-url").value.trim().replace(/\/+$/, "");
      const anonKey = $("sync-anon").value.trim();
      const secret = $("sync-secret").value.trim();
      if (!/^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(projectUrl)) {
        toast("رابط المشروع ما يبانش صحيح ☁️ لازم يكون من Supabase ويبدا بـ https.", "warn"); return;
      }
      if (anonKey.length < 30) { toast("مفتاح anon قصير بزاف ☁️ انسخيه كامل من Supabase.", "warn"); return; }
      if (secret.length < 10) {
        toast("اختاري رمز مزامنة سري فيه 10 حروف ولا أرقام على الأقل 🔐", "warn"); return;
      }
      syncConfig = { projectUrl, anonKey, secret };
      if (!save(LS.syncConfig, syncConfig)) { syncConfig = null; return; }
      if (!syncMeta.localUpdatedAt) syncMeta.localUpdatedAt = new Date().toISOString();
      save(LS.syncMeta, syncMeta);
      renderSyncUI();
      await syncNow(true);
      renderSyncUI();
    });
    const nowBtn = $("sync-now");
    if (nowBtn) nowBtn.addEventListener("click", async () => { await syncNow(true); renderSyncUI(); });
    const removeBtn = $("sync-remove");
    if (removeBtn) removeBtn.addEventListener("click", () => {
      if (!confirm("نوقفو المزامنة في هذا الجوال؟ بياناتك المحلية تبقى، والنسخة المشفرة تبقى في السحابة.")) return;
      syncConfig = null;
      removeStored(LS.syncConfig);
      setSyncStatus("المزامنة موقوفة في هذا الجوال؛ بياناتك محلية برك.");
      renderSyncUI();
    });
  }
  window.addEventListener("online", () => { if (syncConfig) syncNow(false); });
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) { renderReminders(); if (syncConfig) syncNow(false); }
  });

  checkPinLock();
  render();
  renderReminders();
  hydrateFamilyPhotos().catch(() => {});
  if (syncConfig) syncNow(false);
  handleSharedUrl();
}
