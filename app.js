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
function recipeMatches(recipe, tab, query, favorites) {
  if (tab === "dz" || tab === "world") { if (recipe.category !== tab || recipe.family) return false; }
  else if (tab === "fav") { if (!favorites.includes(recipe.id)) return false; }
  else if (tab === "family") { if (!recipe.family) return false; }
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
if (typeof module !== "undefined" && module.exports) {
  module.exports = { normalizeArabic, scaleQty, formatQty, parseIngredientLine, recipeMatches, convertApprox, calcCost, sortOrders, deliveredTotal };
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
  if (r.image) return `<img class="recipe-photo" src="${r.image}" alt="${r.name}" loading="lazy" data-art-fallback="${r.id}">`;
  return artSVG(r);
}

// ===== التطبيق =====
if (typeof document !== "undefined") {
  const LS = {
    fav: "halawiyat_favorites", family: "halawiyat_family", seen: "halawiyat_welcome_seen",
    shopping: "halawiyat_shopping", orders: "halawiyat_orders",
    costs: "halawiyat_costs", notes: "halawiyat_notes"
  };
  const load = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v ?? d; } catch { return d; } };
  const save = (k, v) => localStorage.setItem(k, JSON.stringify(v));

  let favorites = load(LS.fav, []);
  let familyRecipes = load(LS.family, []);
  let shopping = load(LS.shopping, []);
  let orders = load(LS.orders, []);
  let costs = load(LS.costs, {});
  let notes = load(LS.notes, {});
  const money = v => formatQty(Math.round(v), "دج") + " دج";
  let tab = "all", query = "";
  let current = null, currentServings = 1;
  let cookStep = 0, timer = { left: 0, handle: null };

  const $ = id => document.getElementById(id);
  const allRecipes = () => RECIPES.concat(familyRecipes);
  const catLabel = r => r.family ? "وصفات العائلة 👨‍👩‍👧" : (r.category === "dz" ? "جزائرية 🇩🇿" : "عالمية 🌍");
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  // --- الترحيب ---
  function showWelcome() { $("welcome").classList.remove("hidden"); }
  function hideWelcome() { $("welcome").classList.add("hidden"); save(LS.seen, true); }
  if (!load(LS.seen, false)) showWelcome();
  $("welcome-enter").addEventListener("click", hideWelcome);
  $("reshow-welcome").addEventListener("click", showWelcome);

  // --- الشبكة ---
  function render() {
    const isPanel = tab === "shopping" || tab === "orders" || tab === "secrets";
    $("shopping-view").classList.toggle("hidden", tab !== "shopping");
    $("orders-view").classList.toggle("hidden", tab !== "orders");
    $("secrets-view").classList.toggle("hidden", tab !== "secrets");
    $("grid").classList.toggle("hidden", isPanel);
    document.querySelector(".search-row").classList.toggle("hidden", isPanel);
    if (tab === "shopping") { renderShopping(); $("empty").classList.add("hidden"); return; }
    if (tab === "orders") { renderOrders(); $("empty").classList.add("hidden"); return; }
    if (tab === "secrets") { renderSecrets(); $("empty").classList.add("hidden"); return; }
    const list = allRecipes().filter(r => recipeMatches(r, tab, query, favorites));
    $("grid").innerHTML = list.map(r => `
      <article class="card">
        <div class="art">${recipeArtHTML(r)}${r.secretBadge ? `<span class="secret-badge">🤫 وصفة سرية</span>` : ""}${r.trending ? `<span class="trending-badge">🔥 رائجة</span>` : ""}</div>
        <div class="card-body">
          <h3>${esc(r.name)}</h3>
          <p class="desc">${esc(r.desc || "وصفة من وصفات العائلة، محفوظة بحب.")}</p>
          <div class="meta">
            <span>${catLabel(r)}</span><span>⏱ ${r.time} دقيقة</span>
            <span>📊 ${esc(r.difficulty)}</span><span>👥 ${r.servings}</span>
          </div>
          <div class="card-actions">
            <button class="btn-primary open" data-open="${r.id}">افتحي الوصفة</button>
            <button class="fav-btn ${favorites.includes(r.id) ? "on" : ""}" data-fav="${r.id}"
              aria-label="المفضلة" title="المفضلة">${favorites.includes(r.id) ? "❤️" : "🤍"}</button>
            ${r.family ? `<button class="del-btn" data-del="${r.id}" aria-label="حذف" title="حذف الوصفة">🗑</button>` : ""}
          </div>
        </div>
      </article>`).join("");
    const empty = $("empty");
    if (!list.length) {
      empty.classList.remove("hidden");
      empty.innerHTML = tab === "family"
        ? "لا توجد وصفات عائلة بعد 🌸<br>اضغطي «وصفتي الخاصة» وأضيفي أول وصفة من وصفاتك يا أمي."
        : tab === "fav" ? "لا توجد وصفات مفضلة بعد ❤️<br>اضغطي القلب على أي وصفة تعجبك."
        : "لم نجد وصفة بهذا الاسم 🔍<br>جرّبي كلمة أخرى.";
    } else empty.classList.add("hidden");
  }

  $("tabs").addEventListener("click", e => {
    const b = e.target.closest("[data-tab]"); if (!b) return;
    tab = b.dataset.tab;
    document.querySelectorAll(".tab").forEach(t => t.classList.toggle("active", t === b));
    render();
  });
  $("search").addEventListener("input", e => { query = e.target.value; render(); });

  $("grid").addEventListener("click", e => {
    const open = e.target.closest("[data-open]"), fav = e.target.closest("[data-fav]"), del = e.target.closest("[data-del]");
    if (fav) {
      const id = fav.dataset.fav;
      favorites = favorites.includes(id) ? favorites.filter(f => f !== id) : favorites.concat(id);
      save(LS.fav, favorites); render();
    } else if (del) {
      const r = familyRecipes.find(x => x.id === del.dataset.del);
      if (r && confirm(`حذف وصفة «${r.name}» نهائيًا؟`)) {
        familyRecipes = familyRecipes.filter(x => x.id !== r.id);
        favorites = favorites.filter(f => f !== r.id);
        save(LS.family, familyRecipes); save(LS.fav, favorites); render();
      }
    } else if (open) {
      openDetail(allRecipes().find(r => r.id === open.dataset.open));
    }
  });

  // --- التفاصيل والتحجيم ---
  function ingredientsHTML(r, servings) {
    return r.ingredients.map(([qty, unit, name]) => {
      const q = scaleQty(qty, r.servings, servings);
      const conv = convertApprox(q, unit, name);
      return `<li><span>${esc(name)}</span><span class="qty">${formatQty(q, unit)} ${esc(unit)}${conv ? `<small>${conv}</small>` : ""}</span></li>`;
    }).join("");
  }
  function openDetail(r) {
    if (!r) return;
    current = r; currentServings = r.servings;
    $("detail-content").innerHTML = `
      <div class="detail-art">${recipeArtHTML(r)}${r.secretBadge ? `<span class="secret-badge">🤫 وصفة سرية</span>` : ""}${r.trending ? `<span class="trending-badge">🔥 رائجة</span>` : ""}</div>
      <h2>${esc(r.name)}</h2>
      <p class="desc" style="color:var(--muted);line-height:1.8">${esc(r.desc || "وصفة من وصفات العائلة.")}</p>
      <div class="meta"><span>${catLabel(r)}</span><span>⏱ ${r.time} دقيقة</span><span>📊 ${esc(r.difficulty)}</span></div>
      <div class="servings-row">
        <strong>👥 عدد الأشخاص:</strong>
        <button class="stepper" id="srv-minus" aria-label="إنقاص">−</button>
        <span class="num" id="srv-num">${currentServings}</span>
        <button class="stepper" id="srv-plus" aria-label="زيادة">+</button>
        <span class="hint">المقادير تتعدل وحدها</span>
      </div>
      <h3>🧾 المكونات</h3>
      <ul class="ingredients" id="ing-list">${ingredientsHTML(r, currentServings)}</ul>
      <h3>👩‍🍳 الخطوات</h3>
      <ol class="steps">${r.steps.map(s => `<li>${esc(s)}</li>`).join("")}</ol>
      ${r.video ? `<div class="video-box">
        <h3>🎬 شاهدي الطريقة بالفيديو</h3>
        <div class="video-frame"><iframe src="https://www.youtube-nocookie.com/embed/${r.video}" title="فيديو ${esc(r.name)}" loading="lazy" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe></div>
        <a class="btn-soft video-link" href="https://www.youtube.com/watch?v=${r.video}" target="_blank" rel="noopener">▶ شاهد الفيديو على يوتيوب</a>
      </div>` : ""}
      ${r.secrets && r.secrets.length ? `<div class="pro-box secrets-box">
        <h3>🤫 سر المحترفين</h3>
        <ul class="secrets-list">${r.secrets.map(s => `<li>${esc(s)}</li>`).join("")}</ul>
      </div>` : ""}
      <div class="detail-actions">
        <button class="btn-primary" id="start-cook">👩‍🍳 ابدئي وضع الطبخ</button>
        <button class="btn-soft" id="detail-fav">${favorites.includes(r.id) ? "❤️ في المفضلة" : "🤍 أضيفي للمفضلة"}</button>
        <button class="btn-soft" id="detail-shopping">🛒 أضيفي المكونات لقائمة التسوق</button>
        <button class="btn-soft" id="detail-print">🖨 طباعة الوصفة</button>
        <button class="btn-soft" id="detail-share">📤 مشاركة</button>
      </div>

      <div class="pro-box" id="cost-box"></div>

      <div class="pro-box">
        <h3>⭐ تقييمك وملاحظاتك يا أمي</h3>
        <div class="stars" id="stars">${[1,2,3,4,5].map(n =>
          `<button data-star="${n}" aria-label="${n} نجوم">★</button>`).join("")}</div>
        <textarea class="note-area" id="recipe-note" rows="3"
          placeholder="اكتبي ملاحظاتك: نقصت السكر شوية، الفرن عندي يحتاج 10 دقائق زيادة…"></textarea>
        <button class="btn-soft" id="save-note" style="margin-top:10px">💾 حفظ الملاحظة</button>
      </div>

      <div class="pro-box">
        <h3>🥄 تحويلات سريعة</h3>
        <table class="convert-table">
          <tr><td>1 كوب دقيق</td><td>≈ 120 غ</td><td>1 كوب سكر</td><td>≈ 200 غ</td></tr>
          <tr><td>1 كوب سميد</td><td>≈ 160 غ</td><td>1 كوب زبدة/سمن</td><td>≈ 220 غ</td></tr>
          <tr><td>1 كوب لوز مطحون</td><td>≈ 100 غ</td><td>1 كوب حليب/ماء</td><td>= 240 مل</td></tr>
          <tr><td>ملعقة كبيرة</td><td>= 15 مل</td><td>ملعقة صغيرة</td><td>= 5 مل</td></tr>
        </table>
      </div>`;
    $("detail").classList.remove("hidden");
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
      r.ingredients.forEach(([qty, unit, name]) => {
        shopping.push({
          id: "shop-" + Date.now() + "-" + Math.random().toString(36).slice(2, 7),
          name, qty: formatQty(scaleQty(qty, r.servings, currentServings), unit), unit,
          from: r.name, done: false
        });
      });
      save(LS.shopping, shopping);
      alert(`أُضيفت مكونات «${r.name}» لقائمة التسوق 🛒`);
    });
    $("detail-print").addEventListener("click", () => printRecipe(r));
    $("detail-share").addEventListener("click", () => shareRecipe(r));
    renderCostBox(r);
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
      alert("حُفظت ملاحظتك 🌸");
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
    const c = costs[r.id] || { prices: {}, extra: "", margin: 40, pieces: r.servings };
    $("cost-box").innerHTML = `
      <h3>💰 حاسبة التكلفة وسعر البيع (بالدينار)</h3>
      <p class="hint">اكتبي سعر كل مكون كما اشتريتِه لهذه الكمية، واتركي ما لا تعرفينه فارغًا. الأسعار تُحفظ وحدها.</p>
      ${r.ingredients.map(([, , name]) => `
        <div class="cost-row"><span>${esc(name)}</span>
          <input type="number" min="0" step="any" inputmode="decimal" placeholder="دج"
            data-cost-ing="${esc(name)}" value="${c.prices[name] ?? ""}"></div>`).join("")}
      <div class="cost-row"><span>تعبئة + غاز/كهرباء + نقل</span>
        <input type="number" min="0" step="any" inputmode="decimal" id="cost-extra" placeholder="دج" value="${c.extra ?? ""}"></div>
      <div class="cost-row"><span>عدد الحبات في الدفعة</span>
        <input type="number" min="1" id="cost-pieces" value="${c.pieces || r.servings}"></div>
      <div class="cost-row"><span>هامش الربح ٪</span>
        <input type="number" min="0" step="any" id="cost-margin" value="${c.margin ?? 40}"></div>
      <div class="cost-results" id="cost-results"></div>`;
    const update = () => {
      const prices = {};
      document.querySelectorAll("[data-cost-ing]").forEach(i => { if (i.value !== "") prices[i.dataset.costIng] = parseFloat(i.value) || 0; });
      const saved = { prices, extra: $("cost-extra").value, margin: $("cost-margin").value, pieces: $("cost-pieces").value };
      costs[r.id] = saved; save(LS.costs, costs);
      const res = calcCost(Object.values(prices), saved.extra, saved.margin, saved.pieces);
      $("cost-results").innerHTML = `
        <div class="box">تكلفة الدفعة<b>${money(res.batch)}</b></div>
        <div class="box">تكلفة الحبة<b>${money(res.perPiece)}</b></div>
        <div class="box">سعر بيع الحبة المقترح<b>${money(res.sellPerPiece)}</b></div>
        <div class="box">سعر بيع الدفعة<b>${money(res.sellBatch)}</b></div>
        <div class="box">الربح المتوقع<b>${money(res.profit)}</b></div>`;
    };
    $("cost-box").addEventListener("input", update);
    update();
  }

  // --- طباعة ومشاركة ---
  function recipeText(r) {
    const ings = r.ingredients.map(([q, u, n]) =>
      `- ${n}: ${formatQty(scaleQty(q, r.servings, currentServings), u)} ${u}`).join("\n");
    const steps = r.steps.map((s, i) => `${i + 1}. ${s}`).join("\n");
    return `${r.name} 🧁\nالوقت: ${r.time} دقيقة | الصعوبة: ${r.difficulty} | لعدد ${currentServings} أشخاص\n\nالمكونات:\n${ings}\n\nالخطوات:\n${steps}`;
  }
  function printRecipe(r) {
    $("print-area").innerHTML = `
      <h1>${esc(r.name)} 🧁</h1>
      <p class="meta">الوقت: ${r.time} دقيقة | الصعوبة: ${esc(r.difficulty)} | لعدد ${currentServings} أشخاص</p>
      <h2>المكونات</h2>
      <ul>${r.ingredients.map(([q, u, n]) =>
        `<li>${esc(n)}: ${formatQty(scaleQty(q, r.servings, currentServings), u)} ${esc(u)}</li>`).join("")}</ul>
      <h2>الخطوات</h2>
      <ol>${r.steps.map(s => `<li>${esc(s)}</li>`).join("")}</ol>
      <p class="meta">من تطبيق «حلويات أمي» ❤️</p>`;
    window.print();
  }
  async function shareRecipe(r) {
    const text = recipeText(r);
    if (navigator.share) { try { await navigator.share({ title: r.name, text }); return; } catch (e) { /* أُلغيت المشاركة */ return; } }
    try { await navigator.clipboard.writeText(text); alert("نُسخت الوصفة، الصقيها أين تشائين 📋"); }
    catch (e) { alert(text); }
  }

  // --- قائمة التسوق ---
  function renderShopping() {
    $("shopping-empty").classList.toggle("hidden", shopping.length > 0);
    $("shopping-list").innerHTML = shopping.map(it => `
      <li>
        <input type="checkbox" data-shop-toggle="${it.id}" ${it.done ? "checked" : ""} aria-label="اشتريت">
        <span class="${it.done ? "done-text" : ""}"><b>${esc(it.qty)} ${esc(it.unit)}</b> ${esc(it.name)}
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

  // --- طلبات الزبائن ---
  const STATUS_CLASS = { "جديد": "status-new", "قيد التحضير": "status-prep", "جاهز": "status-ready", "تم التسليم": "status-done" };
  function fillOrderRecipes() {
    $("order-recipe").innerHTML = allRecipes().map(r => `<option>${esc(r.name)}</option>`).join("") +
      `<option>أخرى…</option>`;
  }
  function renderOrders() {
    fillOrderRecipes();
    const pending = orders.filter(o => o.status !== "تم التسليم").length;
    $("sales-summary").innerHTML = `
      <div class="box">مبيعات تم تسليمها<b>${money(deliveredTotal(orders))}</b></div>
      <div class="box">طلبات قيد الانتظار<b>${pending}</b></div>
      <div class="box">مجموع الطلبات<b>${orders.length}</b></div>`;
    $("orders-empty").classList.toggle("hidden", orders.length > 0);
    $("orders-list").innerHTML = sortOrders(orders).map(o => `
      <div class="order-card">
        <div class="info">
          <b>${esc(o.customer)}</b> — ${esc(o.recipe)}${o.qty ? " (" + esc(o.qty) + ")" : ""}<br>
          📅 التسليم: ${esc(o.date)} &nbsp; <span class="price">${o.price ? money(parseFloat(o.price)) : "السعر غير محدد"}</span>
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
    orders.push({
      id: "order-" + Date.now(),
      customer: String(f.get("customer")).trim(),
      recipe: String(f.get("recipe")),
      qty: String(f.get("qty") || "").trim(),
      date: String(f.get("date")),
      price: String(f.get("price") || ""),
      status: String(f.get("status"))
    });
    save(LS.orders, orders); e.target.reset(); renderOrders();
    alert("سُجّل الطلب 📦 بالتوفيق يا أمي!");
  });
  $("orders-list").addEventListener("change", e => {
    const s = e.target.closest("[data-order-status]"); if (!s) return;
    const o = orders.find(x => x.id === s.dataset.orderStatus);
    if (o) { o.status = s.value; save(LS.orders, orders); renderOrders(); }
  });
  $("orders-list").addEventListener("click", e => {
    const d = e.target.closest("[data-order-del]"); if (!d) return;
    const o = orders.find(x => x.id === d.dataset.orderDel);
    if (o && confirm(`حذف طلب «${o.customer}»؟`)) {
      orders = orders.filter(x => x.id !== o.id); save(LS.orders, orders); renderOrders();
    }
  });

  // --- وضع الطبخ والمؤقت ---
  function beep() {
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      [0, .45, .9].forEach(t => {
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.frequency.value = 880; o.connect(g); g.connect(ctx.destination);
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
  function openCook(r) {
    cookStep = 0; stopTimer(); timer.left = 0;
    $("cook-content").innerHTML = `
      <h2>👩‍🍳 ${esc(r.name)} — وضع الطبخ</h2>
      <div class="cook-step-num" id="cook-num"></div>
      <div class="cook-step" id="cook-step"></div>
      <div class="cook-nav">
        <button class="btn-soft" id="cook-prev">⬅ السابق</button>
        <button class="btn-primary" id="cook-next" style="padding:12px 22px">التالي ➡</button>
      </div>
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
      </div>`;
    $("cook").classList.remove("hidden");
    const show = () => {
      $("cook-num").textContent = `الخطوة ${cookStep + 1} من ${r.steps.length}`;
      $("cook-step").textContent = r.steps[cookStep];
      $("cook-prev").disabled = cookStep === 0;
      $("cook-next").textContent = cookStep === r.steps.length - 1 ? "🎉 بالهناء والشفاء!" : "التالي ➡";
    };
    show();
    $("cook-prev").addEventListener("click", () => { if (cookStep > 0) { cookStep--; show(); } });
    $("cook-next").addEventListener("click", () => {
      if (cookStep < r.steps.length - 1) { cookStep++; show(); }
      else { $("cook").classList.add("hidden"); stopTimer(); }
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

  // --- إضافة وصفة خاصة ---
  $("add-recipe-btn").addEventListener("click", () => $("addform").classList.remove("hidden"));
  $("recipe-form").addEventListener("submit", e => {
    e.preventDefault();
    const f = new FormData(e.target);
    const ingredients = String(f.get("ingredients")).split("\n").map(parseIngredientLine).filter(Boolean);
    const steps = String(f.get("steps")).split("\n").map(s => s.trim()).filter(Boolean);
    if (!ingredients.length) { alert("اكتبي المكونات بصيغة: كمية وحدة اسم\nمثال: 500 غ سميد"); return; }
    if (!steps.length) { alert("اكتبي خطوة واحدة على الأقل."); return; }
    const r = {
      id: "family-" + Date.now(), name: String(f.get("name")).trim(),
      category: f.get("category"), family: true,
      time: Math.max(1, parseInt(f.get("time")) || 45),
      difficulty: f.get("difficulty"),
      servings: Math.max(1, parseInt(f.get("servings")) || 6),
      desc: "وصفة من وصفات العائلة، محفوظة بحب.",
      art: { shape: "flower", bg: "#f9e8e8", main: "#f3d9c8", accent: "#b0526b" },
      ingredients, steps
    };
    familyRecipes.push(r); save(LS.family, familyRecipes);
    e.target.reset(); $("addform").classList.add("hidden");
    tab = "family";
    document.querySelectorAll(".tab").forEach(t => t.classList.toggle("active", t.dataset.tab === "family"));
    render();
    alert(`تم حفظ «${r.name}» في وصفات العائلة 🌸`);
  });

  // --- إغلاق النوافذ ---
  document.querySelectorAll("[data-close]").forEach(b =>
    b.addEventListener("click", () => { $(b.dataset.close).classList.add("hidden"); if (b.dataset.close === "cook") stopTimer(); }));
  document.querySelectorAll(".overlay").forEach(o =>
    o.addEventListener("click", e => { if (e.target === o) { o.classList.add("hidden"); if (o.id === "cook") stopTimer(); } }));

  render();
}
