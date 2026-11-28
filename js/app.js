/* app.js — 主邏輯：狀態管理、篩選、清單、詳情面板、三語切換 */
(function () {
  const STATE = {
    lang: "tc",
    eras: [],            // 已選時代（空 = 不套用時代篩選）
    showOngoing: false,  // 跨時代通用傳說開關
    space: [],
    threat: [],
    anxiety: [],
    navList: [],         // 目前詳情面板所屬清單（供上/下一筆）
    selectedIndex: null
  };

  const $ = sel => document.querySelector(sel);

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function t(key, vars) { return window.I18nUtil.t(STATE.lang, key, vars); }

  /* ---------- 篩選 ---------- */
  function matchesSecondary(l) {
    if (STATE.space.length && STATE.space.indexOf(l.space) < 0) return false;
    if (STATE.threat.length && STATE.threat.indexOf(l.threat) < 0) return false;
    if (STATE.anxiety.length && STATE.anxiety.indexOf(l.anxiety) < 0) return false;
    return true;
  }
  function matchesEra(l) {
    if (!STATE.eras.length) return true;
    const es = erasOf(l);
    return es.some(e => STATE.eras.indexOf(e) >= 0);
  }
  function matchesOngoing(l) {
    if (STATE.showOngoing) return true;
    return Number(l.era_ongoing) !== 1;
  }
  function filtered() {
    return window.DataStore.legends.filter(l => matchesEra(l) && matchesOngoing(l) && matchesSecondary(l));
  }
  function secondaryCount() { return STATE.space.length + STATE.threat.length + STATE.anxiety.length; }

  /* ---------- 側欄 ---------- */
  function renderEraButtons() {
    const box = $("#era-buttons");
    const counts = {};
    window.ERAS.forEach(e => counts[e] = window.DataStore.countByEra(e));
    box.innerHTML = window.ERAS.map(function (e) {
      const active = STATE.eras.indexOf(e) >= 0 ? " active" : "";
      return '<button type="button" class="era-btn' + active + '" data-era="' + e + '" aria-pressed="' + (active ? "true" : "false") + '">' +
        '<span class="era-name">' + esc(t("era." + e)) + '</span>' +
        '<span class="era-count">' + counts[e] + '</span></button>';
    }).join("");
    box.querySelectorAll(".era-btn").forEach(function (b) {
      b.addEventListener("click", function () { toggleIn(STATE.eras, b.dataset.era); renderAll(); });
    });
  }

  function renderOngoingToggle() {
    const n = window.DataStore.countOngoing();
    const wrap = $("#ongoing-wrap");
    wrap.innerHTML =
      '<label class="switch">' +
      '<input type="checkbox" id="ongoing-toggle"' + (STATE.showOngoing ? " checked" : "") + '>' +
      '<span class="switch-track"><span class="switch-thumb"></span></span>' +
      '<span class="switch-label">' + esc(t("era.ongoing")) + ' <span class="muted">(' + n + ')</span></span>' +
      '</label>';
    $("#ongoing-toggle").addEventListener("change", function (e) {
      STATE.showOngoing = e.target.checked; renderAll();
    });
    const cnt = STATE.eras.length ? 0 : window.DataStore.legends.filter(l => Number(l.era_ongoing) === 1).length;
    $("#era-hint").textContent = (!STATE.eras.length && !STATE.showOngoing && cnt) ? t("era.hintOngoing", { n: cnt }) : "";
  }

  function renderFilterGroup(groupKey, listKey, codes) {
    const box = $("#filter-" + groupKey);
    box.innerHTML = codes.map(function (code) {
      const on = STATE[listKey].indexOf(code) >= 0;
      const label = t(groupKey + "." + code);
      return '<button type="button" class="chip-filter' + (on ? " active" : "") + '" data-group="' + listKey + '" data-code="' + esc(code) + '" aria-pressed="' + (on ? "true" : "false") + '">' + esc(label) + '</button>';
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

  function renderList() {
    const items = filtered();
    const located = items.filter(l => l.locatable !== false);
    const unlocated = items.filter(l => l.locatable === false);

    $("#result-count").textContent = located.length;
    const box = $("#result-list");
    if (!located.length) {
      box.innerHTML = '<li class="empty">' + esc(t("result.empty")) + "</li>";
    } else {
      box.innerHTML = located.map(function (l) {
        const main = titleFor(l, STATE.lang);
        const alt = titleFor(l, STATE.lang === "en" ? "tc" : "en");
        return '<li class="result-item' + (l.index === STATE.selectedIndex ? " active" : "") + '" tabindex="0" role="button" data-index="' + l.index + '">' +
          '<span class="ri-main">' + esc(main) + '</span>' +
          '<span class="ri-alt">' + esc(alt) + '</span>' +
          '<span class="ri-meta"><span>' + esc(clean(l.District)) + '</span><span>' + esc(clean(l.period)) + '</span></span>' +
          '</li>';
      }).join("");
    }
    box.querySelectorAll(".result-item").forEach(function (el) {
      el.addEventListener("click", function () { window.App.onSelect(Number(el.dataset.index), located); });
      el.addEventListener("keydown", function (ev) {
        if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); window.App.onSelect(Number(el.dataset.index), located); }
      });
    });

    $("#unlocated-count").textContent = unlocated.length;
    const ub = $("#unlocated-list");
    if (!unlocated.length) {
      ub.innerHTML = '<li class="empty">' + esc(t("result.empty")) + "</li>";
    } else {
      ub.innerHTML = unlocated.map(function (l) {
        return '<li class="result-item unlocated-item' + (l.index === STATE.selectedIndex ? " active" : "") + '" tabindex="0" role="button" data-index="' + l.index + '">' +
          '<span class="ri-main">' + esc(titleFor(l, STATE.lang)) + '</span>' +
          '<span class="ri-meta"><span>' + esc(clean(l.period)) + '</span></span>' +
          '</li>';
      }).join("");
    }
    ub.querySelectorAll(".result-item").forEach(function (el) {
      el.addEventListener("click", function () { window.App.onSelect(Number(el.dataset.index), unlocated); });
      el.addEventListener("keydown", function (ev) {
        if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); window.App.onSelect(Number(el.dataset.index), unlocated); }
      });
    });

    return { located: located, unlocated: unlocated };
  }

  /* ---------- 面板 ---------- */
  function chip(kind, code) {
    const labelKey = kind + "." + code;
    return '<button type="button" class="chip chip-' + kind + '" data-kind="' + kind + '" data-code="' + esc(code) + '">' +
      esc(t(labelKey)) + '</button>';
  }

  function imageSlot(field, caption) {
    return '<figure class="img-slot" data-field="' + esc(field || "") + '">' +
      '<div class="img-box"></div>' +
      '<figcaption>' + esc(caption) + '</figcaption></figure>';
  }

  function placeholderHTML() {
    return '<div class="img-placeholder">' +
      '<svg viewBox="0 0 48 48" width="34" height="34" aria-hidden="true"><rect x="5" y="9" width="38" height="30" rx="3" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="16" cy="20" r="3.2" fill="currentColor"/><path d="M8 34l10-9 7 6 6-5 9 8" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>' +
      '<span>' + esc(t("panel.noImage")) + "</span></div>";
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

    const title = titleFor(l, STATE.lang);
    const alt = titleFor(l, STATE.lang === "en" ? "tc" : "en");
    const sum = summaryFor(l, STATE.lang);
    const soc = societyFor(l, STATE.lang);
    const statusText = clean(l.Status);

    const idxInList = STATE.navList.findIndex(x => x.index === l.index);

    const researchRows = [];
    if (clean(l.key_Elements)) researchRows.push(row(t("panel.keyElements"), esc(clean(l.key_Elements))));
    if (clean(l.Sources)) {
      const srcs = clean(l.Sources).split(";").map(s => s.trim()).filter(Boolean)
        .map(s => '<li>' + esc(s) + "</li>").join("");
      researchRows.push(row(t("panel.sources"), '<ul class="src-list">' + srcs + "</ul>"));
    }
    if (clean(l.Real_Basis)) researchRows.push(row(t("panel.realBasis"), esc(clean(l.Real_Basis))));
    if (clean(l.Notes)) researchRows.push(row(t("panel.notes"), esc(clean(l.Notes))));
    if (statusText) researchRows.push(row(t("panel.status"), esc(statusText)));

    const unc = clean(l.Uncertainty);
    const uncBadge = unc ? '<span class="badge badge-' + unc.toLowerCase() + '">' + esc(uncertaintyLabel(STATE.lang, unc)) + "</span>" : '<span class="muted">—</span>';

    panel.innerHTML =
      '<div class="panel-head">' +
        '<button type="button" class="panel-close" aria-label="' + esc(t("panel.close")) + '">&times;</button>' +
        '<h2 class="panel-title">' + esc(title) + '</h2>' +
        '<p class="panel-alt">' + esc(alt) + '</p>' +
        '<p class="panel-sub">' + esc(clean(l.District)) + ' · ' + esc(clean(l.period)) + (statusText ? ' · ' + esc(statusText) : "") + '</p>' +
        '<div class="chips">' + chip("space", l.space) + chip("threat", l.threat) + chip("anxiety", l.anxiety) + '</div>' +
      '</div>' +
      '<div class="panel-body">' +
        '<section class="p-sec"><h3>' + esc(t("panel.story")) + '</h3>' +
          '<p>' + esc(sum.text) + (sum.isOriginal ? ' <span class="tiny-tag">' + esc(t("panel.originalBadge")) + '</span>' : "") + '</p></section>' +
        '<section class="p-sec"><h3>' + esc(t("panel.society")) +
          (soc.auto ? ' <span class="tiny-tag tiny-tag-auto">' + esc(t("panel.autoBadge")) + '</span>' : "") + '</h3>' +
          '<p>' + esc(soc.text) + '</p></section>' +
        '<section class="p-sec"><h3>' + esc(t("panel.location")) + '</h3>' +
          '<p>' + esc(clean(l.Location)) + (l.District ? ' <span class="muted">(' + esc(clean(l.District)) + ')</span>' : "") + '</p>' +
          (l.locatable === false ? '<p class="unlocated-note">' + esc(t("panel.unlocatedNote")) + '</p>' : "") +
        '</section>' +
        '<section class="p-sec"><div class="img-grid">' +
          imageSlot(l.image_hist, t("panel.photoHist")) +
          imageSlot(l.image_recon || l.image_hist, t("panel.photoRecon")) +
        '</div></section>' +
        '<details class="p-sec research"' + (document.body.dataset.researchOpen === "1" ? " open" : "") + '>' +
          '<summary>' + esc(t("panel.research")) + '</summary>' +
          '<div class="research-grid">' +
            row(t("panel.uncertainty"), uncBadge) +
            researchRows.join("") +
          '</div>' +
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
        const map = { space: "space", threat: "threat", anxiety: "anxiety" };
        toggleIn(STATE[map[c.dataset.kind]], c.dataset.code);
        renderAll();
      });
    });
    panel.querySelector('details.research').addEventListener("toggle", function (e) {
      document.body.dataset.researchOpen = e.target.open ? "1" : "0";
    });

    const slots = panel.querySelectorAll(".img-slot");
    mountImage(slots[0], ImageUtil.candidates(l.image_hist), title);
    mountImage(slots[1], ImageUtil.candidates(l.image_recon || l.image_hist), title);
  }

  function row(label, valueHTML) {
    return '<div class="r-row"><span class="r-key">' + esc(label) + '</span><span class="r-val">' + valueHTML + "</span></div>";
  }

  function step(dir) {
    const list = STATE.navList;
    const i = list.findIndex(x => x.index === STATE.selectedIndex);
    const j = i + dir;
    if (j < 0 || j >= list.length) return;
    onSelect(list[j].index, list);
  }

  /* ---------- 版面共用 ---------- */
  function applyStaticI18n() {
    document.documentElement.lang = t("html.lang");
    document.querySelectorAll("[data-i18n]").forEach(function (el) {
      el.textContent = t(el.getAttribute("data-i18n"));
    });
    document.querySelectorAll("[data-i18n-attr]").forEach(function (el) {
      const [attr, key] = el.getAttribute("data-i18n-attr").split(":");
      el.setAttribute(attr, t(key));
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
    renderOngoingToggle();
    renderFilterGroup("space", "space", window.SPACE_TYPES);
    renderFilterGroup("threat", "threat", window.THREAT_TYPES);
    renderFilterGroup("anxiety", "anxiety", window.ANXIETY_TYPES);
    renderFiltersSummary();
    const lists = renderList();
    const located = lists.located;
    if (window.HKMap && window.HKMap.map) {
      window.HKMap.setLang(STATE.lang);
      window.HKMap.render(located, { lang: STATE.lang, showOngoing: STATE.showOngoing, fit: fit !== false });
    }
    if (STATE.selectedIndex !== null) renderPanel();
  }

  /* ---------- 對外 ---------- */
  function toggleIn(arr, v) {
    const i = arr.indexOf(v);
    if (i >= 0) arr.splice(i, 1); else arr.push(v);
  }

  function onSelect(index, list) {
    STATE.selectedIndex = index;
    if (list) {
      STATE.navList = list;
    } else {
      const l = window.DataStore.legends.find(x => x.index === index);
      STATE.navList = (l && l.locatable === false) ? filtered().filter(x => x.locatable === false) : filtered().filter(x => x.locatable !== false);
    }
    renderList();
    renderPanel();
    const l = window.DataStore.legends.find(x => x.index === index);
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
      const head = e.target.closest(".panel-head");
      if (head) startY = e.touches[0].clientY;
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
      $("#loading-text").textContent = t("loading", { n: window.DataStore.meta.total || window.DataStore.legends.length });
      window.HKMap.init("map");
      initSidebarToggle();
      initPanelGestures();
      if (window.innerWidth < 720) document.body.classList.add("sidebar-collapsed");
      renderAll(false);   // 初始維持香港全境視野（zoom 11）
    }).catch(function (err) {
      console.error(err);
      $("#loading-state").style.display = "none";
      const box = $("#error-state");
      box.style.display = "";
      box.innerHTML = '<p>' + esc(t("error.data")) + '</p><pre class="err-detail">' + esc(String(err && err.message || err)) + '</pre>' +
        '<button type="button" onclick="location.reload()">' + esc(t("error.retry")) + "</button>";
    });
  }

  window.App = { onSelect: onSelect, closePanel: closePanel, setLang: setLang, state: STATE };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
