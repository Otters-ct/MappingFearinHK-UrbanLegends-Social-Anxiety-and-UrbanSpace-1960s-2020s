/* app.js — 主邏輯：狀態管理、年代與多重篩選、清單、詳情面板、三語切換 */
(function () {
  const STATE = {
    lang: "tc",
    eras: [],            // 已選年代（空 = 顯示全部）
    space: [],
    threat: [],
    anxiety: [],
    navList: [],         // 目前詳情面板所屬清單（供上／下一筆）
    selectedIndex: null
  };

  const $ = sel => document.querySelector(sel);

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function t(key, vars) { return window.I18nUtil.t(STATE.lang, key, vars); }
  function toggleIn(arr, v) {
    const i = arr.indexOf(v);
    if (i >= 0) arr.splice(i, 1); else arr.push(v);
  }

  /* ══════════ 篩選 ══════════ */
  function matchesEra(l) {
    if (!STATE.eras.length) return true;              // 未選年代 = 全部
    const es = erasOf(l);
    return es.some(e => STATE.eras.indexOf(e) >= 0);
  }
  function matchesSecondary(l) {
    if (STATE.space.length && STATE.space.indexOf(l.space) < 0) return false;
    if (STATE.threat.length && STATE.threat.indexOf(l.threat) < 0) return false;
    if (STATE.anxiety.length && STATE.anxiety.indexOf(l.anxiety) < 0) return false;
    return true;
  }
  function filtered() {
    return window.DataStore.legends.filter(l => matchesEra(l) && matchesSecondary(l));
  }
  function secondaryCount() { return STATE.space.length + STATE.threat.length + STATE.anxiety.length; }

  /* ══════════ 側欄：年代 ══════════ */
  function renderEraButtons() {
    const box = $("#era-buttons");
    const counts = {};
    window.ERAS.forEach(e => counts[e] = window.DataStore.countByEra(e));
    const allActive = STATE.eras.length === 0;

    let html = '<button type="button" class="era-btn era-all' + (allActive ? " active" : "") +
      '" data-era="all" aria-pressed="' + (allActive ? "true" : "false") + '">' +
      '<span class="era-name">' + esc(t("era.all")) + '</span>' +
      '<span class="era-count">' + window.DataStore.legends.length + '</span></button>';

    html += window.ERAS.map(function (e) {
      const active = STATE.eras.indexOf(e) >= 0 ? " active" : "";
      return '<button type="button" class="era-btn' + active + '" data-era="' + e + '" aria-pressed="' + (active ? "true" : "false") + '">' +
        '<span class="era-name">' + esc(t("era." + e)) + '</span>' +
        '<span class="era-count">' + counts[e] + '</span></button>';
    }).join("");
    box.innerHTML = html;

    box.querySelectorAll(".era-btn").forEach(function (b) {
      b.addEventListener("click", function () {
        const e = b.dataset.era;
        if (e === "all") STATE.eras = [];
        else toggleIn(STATE.eras, e);
        renderAll();
      });
    });
  }

  function renderEraHint() {
    const el = $("#era-hint");
    if (el) el.textContent = t("era.hintAll");
  }

  /* ══════════ 側欄：多重篩選 ══════════ */
  function renderFilterGroup(groupKey, listKey, codes) {
    const box = $("#filter-" + groupKey);
    box.innerHTML = codes.map(function (code) {
      const on = STATE[listKey].indexOf(code) >= 0;
      return '<button type="button" class="chip-filter' + (on ? " active" : "") +
        '" data-group="' + listKey + '" data-code="' + esc(code) + '" aria-pressed="' + (on ? "true" : "false") + '">' +
        esc(t(groupKey + "." + code)) + '</button>';
    }).join("");
    box.querySelectorAll(".chip-filter").forEach(function (b) {
      b.addEventListener("click", function () { toggleIn(STATE[b.dataset.group], b.dataset.code); renderAll(); });
    });
  }

  function renderFiltersSummary() {
    const n = secondaryCount();
    $("#filter-summary").textContent = n ? t("filter.applied", { n: n }) : "";
    $("#filter-clear").style.display = n ? "" : "none";
  }

  /* ══════════ 側欄：清單 ══════════ */
  function metaHTML(l) {
    const parts = [];
    if (clean(l.district)) parts.push(clean(l.district));
    const eras = erasOf(l).map(e => t("era." + e)).join(" / ");
    if (eras) parts.push(eras);
    return '<span class="ri-meta">' + parts.map(p => "<span>" + esc(p) + "</span>").join("") + "</span>";
  }

  function renderList() {
    const items = filtered();
    const located = items.filter(l => l.locatable !== false && typeof l.lat === "number");
    const unlocated = items.filter(l => l.locatable === false || typeof l.lat !== "number");

    $("#result-count").textContent = located.length;
    const box = $("#result-list");
    box.innerHTML = located.length
      ? located.map(function (l) {
          const main = nameFor(l, STATE.lang);
          const alt = nameFor(l, STATE.lang === "en" ? "tc" : "en");
          return '<li class="result-item' + (l.index === STATE.selectedIndex ? " active" : "") +
            '" tabindex="0" role="button" data-index="' + l.index + '">' +
            '<span class="ri-main">' + esc(main) + '</span>' +
            '<span class="ri-alt">' + esc(alt) + '</span>' + metaHTML(l) + '</li>';
        }).join("")
      : '<li class="empty">' + esc(t("result.empty")) + "</li>";
    bindListItems(box, located);

    $("#unlocated-count").textContent = unlocated.length;
    const ub = $("#unlocated-list");
    ub.innerHTML = unlocated.length
      ? unlocated.map(function (l) {
          return '<li class="result-item unlocated-item' + (l.index === STATE.selectedIndex ? " active" : "") +
            '" tabindex="0" role="button" data-index="' + l.index + '">' +
            '<span class="ri-main">' + esc(nameFor(l, STATE.lang)) + '</span>' + metaHTML(l) + '</li>';
        }).join("")
      : '<li class="empty">' + esc(t("result.empty")) + "</li>";
    bindListItems(ub, unlocated);

    return { located: located, unlocated: unlocated };
  }

  function bindListItems(box, list) {
    box.querySelectorAll(".result-item").forEach(function (el) {
      el.addEventListener("click", function () { onSelect(Number(el.dataset.index), list); });
      el.addEventListener("keydown", function (ev) {
        if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); onSelect(Number(el.dataset.index), list); }
      });
    });
  }

  /* ══════════ 詳情面板 ══════════ */
  function chip(kind, code) {
    return '<button type="button" class="chip chip-' + kind + '" data-kind="' + kind + '" data-code="' + esc(code) + '">' +
      esc(t(kind + "." + code)) + '</button>';
  }
  function row(label, valueHTML) {
    return '<div class="r-row"><span class="r-key">' + esc(label) + '</span><span class="r-val">' + valueHTML + "</span></div>";
  }
  function placeholderHTML() {
    return '<div class="img-placeholder">' +
      '<svg viewBox="0 0 48 48" width="34" height="34" aria-hidden="true"><rect x="5" y="9" width="38" height="30" rx="3" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="16" cy="20" r="3.2" fill="currentColor"/><path d="M8 34l10-9 7 6 6-5 9 8" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>' +
      "<span>" + esc(t("panel.noImage")) + "</span></div>";
  }
  function mountImage(slot, candidates, alt) {
    const box = slot.querySelector(".img-box");
    if (!candidates.length) { box.innerHTML = placeholderHTML(); return; }
    const img = document.createElement("img");
    img.alt = alt || "";
    img.loading = "lazy";
    let i = 0;
    img.onerror = function () {
      i++;
      if (i < candidates.length) img.src = candidates[i];
      else box.innerHTML = placeholderHTML();
    };
    img.onclick = function () { openLightbox(img.src, alt); };
    img.src = candidates[0];
    box.innerHTML = "";
    box.appendChild(img);
  }
  function openLightbox(src, alt) {
    const lb = document.createElement("div");
    lb.className = "lightbox";
    lb.innerHTML = '<img src="' + esc(src) + '" alt="' + esc(alt) + '"><button class="lb-close" aria-label="close">&times;</button>';
    lb.addEventListener("click", function () { lb.remove(); });
    document.body.appendChild(lb);
    lb.querySelector(".lb-close").focus();
    const onKey = function (e) { if (e.key === "Escape") { lb.remove(); document.removeEventListener("keydown", onKey); } };
    document.addEventListener("keydown", onKey);
  }

  function renderPanel() {
    const panel = $("#panel");
    const l = window.DataStore.legends.find(x => x.index === STATE.selectedIndex);
    if (!l) { panel.classList.remove("open"); return; }
    panel.classList.add("open");

    const title = nameFor(l, STATE.lang);
    const alt = nameFor(l, STATE.lang === "en" ? "tc" : "en");
    const erasText = erasOf(l).map(e => t("era." + e)).join(" / ");
    const idxInList = STATE.navList.findIndex(x => x.index === l.index);

    /* 研究資料列 */
    const researchRows = [];
    if (clean(l.keyElements)) researchRows.push(row(t("panel.keyElements"), esc(clean(l.keyElements))));
    const srcs = Array.isArray(l.sources) ? l.sources : (clean(l.sources) ? String(l.sources).split(";") : []);
    if (srcs.length) {
      researchRows.push(row(t("panel.sources"),
        '<ul class="src-list">' + srcs.map(s => "<li>" + esc(s) + "</li>").join("") + "</ul>"));
    }
    if (clean(l.realBasis)) researchRows.push(row(t("panel.realBasis"), esc(clean(l.realBasis))));
    if (clean(l.type)) researchRows.push(row(t("panel.status"), esc(clean(l.type))));

    const unc = clean(l.uncertainty);
    const uncBadge = unc
      ? '<span class="badge badge-' + unc.toLowerCase() + '">' + esc(uncertaintyLabel(STATE.lang, unc)) + "</span>"
      : '<span class="muted">—</span>';

    panel.innerHTML =
      '<div class="panel-head">' +
        '<button type="button" class="panel-close" aria-label="' + esc(t("panel.close")) + '">&times;</button>' +
        '<h2 class="panel-title">' + esc(title) + '</h2>' +
        '<p class="panel-alt">' + esc(alt) + '</p>' +
        '<p class="panel-sub">' + esc(clean(l.district)) + (erasText ? " · " + esc(erasText) : "") + '</p>' +
        '<div class="chips">' + chip("space", l.space) + chip("threat", l.threat) + chip("anxiety", l.anxiety) + '</div>' +
      '</div>' +
      '<div class="panel-body">' +
        '<section class="p-sec"><h3>' + esc(t("panel.era")) + '</h3><p>' + esc(erasText || "—") + '</p></section>' +
        '<section class="p-sec"><h3>' + esc(t("panel.story")) + '</h3>' +
          '<p>' + esc(storyFor(l, STATE.lang)) + '</p></section>' +
        '<section class="p-sec"><h3>' + esc(t("panel.location")) + '</h3>' +
          '<p>' + esc(locationFor(l, STATE.lang)) +
            (clean(l.district) ? ' <span class="muted">(' + esc(clean(l.district)) + ")</span>" : "") + '</p>' +
          (l.locatable === false ? '<p class="unlocated-note">' + esc(t("panel.unlocatedNote")) + '</p>' : "") +
          (l.masked ? '<p class="unlocated-note">' + esc(t("panel.maskedNote")) + '</p>' : "") +
        '</section>' +
        '<section class="p-sec"><h3>' + esc(t("panel.photo")) + '</h3>' +
          '<div class="img-grid single"><figure class="img-slot"><div class="img-box"></div></figure></div></section>' +
        '<details class="p-sec research"' + (document.body.dataset.researchOpen === "1" ? " open" : "") + '>' +
          '<summary>' + esc(t("panel.research")) + '</summary>' +
          '<div class="research-grid">' + row(t("panel.uncertainty"), uncBadge) + researchRows.join("") + '</div>' +
        '</details>' +
      '</div>' +
      '<div class="panel-foot">' +
        '<button type="button" class="foot-btn" id="panel-prev"' + (idxInList <= 0 ? " disabled" : "") + '>' + esc(t("panel.prev")) + '</button>' +
        '<button type="button" class="foot-btn" id="panel-next"' + (idxInList < 0 || idxInList >= STATE.navList.length - 1 ? " disabled" : "") + '>' + esc(t("panel.next")) + '</button>' +
        (l.locatable === false ? "" : '<button type="button" class="foot-btn primary" id="panel-locate">' + esc(t("panel.locate")) + '</button>') +
      '</div>';

    panel.querySelector(".panel-close").addEventListener("click", closePanel);
    const prev = panel.querySelector("#panel-prev");
    const next = panel.querySelector("#panel-next");
    if (prev) prev.addEventListener("click", function () { step(-1); });
    if (next) next.addEventListener("click", function () { step(1); });
    const loc = panel.querySelector("#panel-locate");
    if (loc) loc.addEventListener("click", function () { if (l.locatable !== false) window.HKMap.focus(l, true); });

    panel.querySelectorAll(".chip").forEach(function (c) {
      c.addEventListener("click", function () {
        toggleIn(STATE[c.dataset.kind], c.dataset.code);
        renderAll();
      });
    });
    panel.querySelector("details.research").addEventListener("toggle", function (e) {
      document.body.dataset.researchOpen = e.target.open ? "1" : "0";
    });

    mountImage(panel.querySelector(".img-slot"), ImageUtil.candidates(l.image), title);
  }

  function step(dir) {
    const list = STATE.navList;
    const i = list.findIndex(x => x.index === STATE.selectedIndex);
    const j = i + dir;
    if (j < 0 || j >= list.length) return;
    onSelect(list[j].index, list);
  }

  /* ══════════ 版面共用 ══════════ */
  function applyStaticI18n() {
    document.documentElement.lang = t("html.lang");
    document.querySelectorAll("[data-i18n]").forEach(function (el) {
      el.textContent = t(el.getAttribute("data-i18n"));
    });
    document.title = t("brand.title") + "｜" + t("brand.subtitle");
    document.querySelectorAll(".lang-btn").forEach(function (b) {
      const on = b.dataset.lang === STATE.lang;
      b.classList.toggle("active", on);
      b.setAttribute("aria-pressed", on ? "true" : "false");
    });
  }

  function renderAll(fit) {
    applyStaticI18n();
    renderEraButtons();
    renderEraHint();
    renderFilterGroup("space", "space", window.SPACE_TYPES);
    renderFilterGroup("threat", "threat", window.THREAT_TYPES);
    renderFilterGroup("anxiety", "anxiety", window.ANXIETY_TYPES);
    renderFiltersSummary();
    const lists = renderList();
    if (window.HKMap && window.HKMap.map) {
      window.HKMap.setLang(STATE.lang);
      window.HKMap.render(lists.located, { lang: STATE.lang, fit: fit !== false });
    }
    if (STATE.selectedIndex !== null) renderPanel();
  }

  /* ══════════ 對外 ══════════ */
  function onSelect(index, list) {
    STATE.selectedIndex = index;
    const l = window.DataStore.legends.find(x => x.index === index);
    if (list) {
      STATE.navList = list;
    } else {
      STATE.navList = (l && (l.locatable === false || typeof l.lat !== "number"))
        ? filtered().filter(x => x.locatable === false || typeof x.lat !== "number")
        : filtered().filter(x => x.locatable !== false && typeof x.lat === "number");
    }
    renderList();
    renderPanel();
    if (l && l.locatable !== false && window.HKMap) window.HKMap.focus(l, false);
    if (window.innerWidth < 720) document.body.classList.add("sidebar-collapsed");
    const panel = $("#panel");
    if (panel.classList.contains("open") && window.innerWidth < 720) panel.scrollTop = 0;
  }

  function closePanel() {
    STATE.selectedIndex = null;
    const p = $("#panel");
    if (p) p.classList.remove("open");
    renderList();
  }

  function setLang(lang) {
    if (window.LANGS.indexOf(lang) < 0) lang = "tc";
    STATE.lang = lang;
    try { localStorage.setItem("hk_legend_lang", lang); } catch (e) {}
    renderAll(false);   // 切換語言不重新 fitBounds
  }

  function initSidebarToggle() {
    const btn = $("#sidebar-toggle");
    if (btn) btn.addEventListener("click", function () { document.body.classList.toggle("sidebar-collapsed"); });
    const clear = $("#filter-clear");
    if (clear) clear.addEventListener("click", function () {
      STATE.space = []; STATE.threat = []; STATE.anxiety = [];
      renderAll();
    });
  }

  function initPanelGestures() {
    const panel = $("#panel");
    let startY = null;
    panel.addEventListener("touchstart", function (e) {
      if (window.innerWidth >= 720) return;
      if (e.target.closest(".panel-head")) startY = e.touches[0].clientY;
    }, { passive: true });
    panel.addEventListener("touchmove", function (e) {
      if (startY === null) return;
      const dy = e.touches[0].clientY - startY;
      if (dy > 0) panel.style.transform = "translateY(" + dy + "px)";
    }, { passive: true });
    panel.addEventListener("touchend", function () {
      if (startY === null) return;
      const tr = panel.style.transform;
      const dy = tr ? parseFloat(tr.replace(/[^0-9.-]/g, "")) : 0;
      panel.style.transform = "";
      if (dy > 90) closePanel();
      startY = null;
    });
    document.addEventListener("keydown", function (e) { if (e.key === "Escape") closePanel(); });
  }

  function init() {
    let saved = "tc";
    try { saved = localStorage.getItem("hk_legend_lang") || "tc"; } catch (e) {}
    STATE.lang = window.LANGS.indexOf(saved) >= 0 ? saved : "tc";

    document.querySelectorAll(".lang-btn").forEach(function (b) {
      b.addEventListener("click", function () { setLang(b.dataset.lang); });
    });

    $("#loading-state").style.display = "";
    $("#loading-text").textContent = t("loading.short");

    window.DataStore.load().then(function () {
      $("#loading-state").style.display = "none";
      window.HKMap.init("map");
      initSidebarToggle();
      initPanelGestures();
      if (window.innerWidth < 720) document.body.classList.add("sidebar-collapsed");
      renderAll(false);   // 初始維持香港全境視野（中心 22.3193,114.1694，zoom 11）
    }).catch(function (err) {
      console.error(err);
      $("#loading-state").style.display = "none";
      const box = $("#error-state");
      box.style.display = "";
      box.innerHTML = '<p>' + esc(t("error.data")) + '</p><pre class="err-detail">' + esc(String((err && err.message) || err)) + '</pre>' +
        '<button type="button" onclick="location.reload()">' + esc(t("error.retry")) + "</button>";
    });
  }

  window.App = { onSelect: onSelect, closePanel: closePanel, setLang: setLang, state: STATE };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
