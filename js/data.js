/* data.js — 讀取 JSON、欄位正規化、三語 fallback、年代與標籤工具
 * 點位資料的唯一來源是 data/data.json（不把點位寫死在 JS）。
 * 三頁（index.html / oldmap.html / about.html）共用本檔的 I18nUtil。 */

/* ══════════════════════ 常數 ══════════════════════ */
window.LANGS = ["tc", "sc", "en"];

/* 年代代碼：與 data/data.json 每筆的 era 陣列一致（點按鈕只看該年代） */
window.ERAS = ["before1970", "1970s_80s", "1990s", "2000s", "after2010"];

/* 年代固定色盤（復古香港／幽靈風格）；標記與地圖圖例共用同一組顏色 */
window.ERA_COLORS = {
  "before1970": "#6B4A3A",   /* 深褐 */
  "1970s_80s":  "#B9791C",   /* 琥珀 */
  "1990s":      "#2E6FB7",   /* 靛藍 */
  "2000s":      "#3F7A55",   /* 墨綠 */
  "after2010":  "#8E2C3F"    /* 暗紅 */
};

/* 若一筆傳說橫跨多個年代，標記以「最早年代」的顏色顯示（圖例僅解釋五個年代色） */
window.ERA_NEUTRAL_COLOR = "#9AA0A6";

/* 編碼維度容許值（用於側欄多重篩選） */
window.SPACE_TYPES = ["Public Housing", "MTR", "School", "Tunnel", "Hospital", "Old District", "Village", "Other"];
window.THREAT_TYPES = ["Female Ghost", "Child", "Elderly", "Foreigner", "Unknown", "Other"];
window.ANXIETY_TYPES = ["Housing", "Identity", "Gender", "Class", "History", "Epidemic", "Other"];

/* ══════════════════════ i18n 取字 ══════════════════════ */
window.I18nUtil = {
  t(lang, key, vars) {
    const dict = window.I18N[lang] || window.I18N.tc;
    let s = dict[key];
    if (s === undefined) s = window.I18N.tc[key];
    if (s === undefined) s = key;
    if (vars) {
      Object.keys(vars).forEach(k => { s = s.split("{" + k + "}").join(vars[k]); });
    }
    return s;
  }
};

/* ══════════════════════ 基本工具 ══════════════════════ */
function clean(s) {
  if (s === undefined || s === null) return "";
  const v = String(s);
  if (v === "undefined" || v === "null" || v === "NaN") return "";
  return v;
}

/* ══════════════════════ 三語 fallback ══════════════════════
 * data.json 的欄位命名：name_zh（繁）/ name_sc（簡）/ name_en（英）。
 * 找不到所選語言時，依序退回其他語言，永不回空字串以外的錯誤。 */
function pickLang(obj, base, lang) {
  const order = lang === "sc" ? ["sc", "zh", "en"]
              : lang === "en" ? ["en", "zh", "sc"]
              : ["zh", "en", "sc"];
  for (const suf of order) {
    const v = clean(obj[base + "_" + suf]);
    if (v) return v;
  }
  return "";
}

function nameFor(l, lang) { return pickLang(l, "name", lang) || "(untitled)"; }
function locationFor(l, lang) { return pickLang(l, "location", lang); }
function storyFor(l, lang) { return pickLang(l, "story", lang); }

/* 語言標籤工具 */
function uncertaintyLabel(lang, code) { return window.I18nUtil.t(lang, "uncertainty." + code); }
function eraLabel(lang, code) { return window.I18nUtil.t(lang, "era." + code); }

/* 一筆傳說的年代陣列（相容舊式逗號字串） */
function erasOf(l) {
  if (Array.isArray(l.era)) return l.era.slice();
  return clean(l.era) ? String(l.era).split(",").map(s => s.trim()).filter(Boolean) : [];
}

/* 標記顏色：取「最早年代」的顏色；無年代時用中性灰 */
function eraColor(l) {
  const es = erasOf(l).slice().sort(function (a, b) { return window.ERAS.indexOf(a) - window.ERAS.indexOf(b); });
  if (!es.length) return window.ERA_NEUTRAL_COLOR;
  return window.ERA_COLORS[es[0]] || window.ERA_NEUTRAL_COLOR;
}

/* ══════════════════════ 讀取 ══════════════════════ */
function fetchJSON(path) {
  return fetch(path, { cache: "no-store" }).then(function (r) {
    if (!r.ok) throw new Error(path + " -> HTTP " + r.status);
    return r.json();
  });
}

window.DataStore = {
  meta: null,
  legends: [],
  summary: null,
  codebook: null,
  imagesIndex: {},   // 小寫檔名（不含副檔名）-> 實際檔名

  load() {
    const base = "data/";
    return Promise.all([
      fetchJSON(base + "data.json"),
      fetchJSON(base + "summary.json").catch(function () { return null; }),
      fetchJSON(base + "codebook.json").catch(function () { return null; }),
      fetchJSON(base + "images.json").catch(function () { return { files: [] }; })
    ]).then(function (res) {
      const D = res[0] || {};
      this.meta = D.meta || {};
      /* 為每筆加上穩定的 index（地圖與清單以此互相對應） */
      this.legends = (D.legends || []).map(function (x, i) { x.index = i; return x; });
      this.summary = res[1];
      this.codebook = res[2];
      const files = (res[3] && res[3].files) || [];
      const idx = {};
      files.forEach(function (f) {
        const name = String(f).split("/").pop();
        const bare = name.replace(/\.[^.]+$/, "").toLowerCase();
        idx[bare] = name;
      });
      this.imagesIndex = idx;
      return this;
    }.bind(this));
  },

  /* 可在區級精度定位者 */
  locatable() { return this.legends.filter(l => l.locatable !== false && typeof l.lat === "number" && typeof l.lng === "number"); },
  /* 未能定位者（只顯示資料卡） */
  unlocated() { return this.legends.filter(l => l.locatable === false || typeof l.lat !== "number" || typeof l.lng !== "number"); },

  countByEra(era) { return this.legends.filter(l => erasOf(l).indexOf(era) >= 0).length; }
};

/* ══════════════════════ 圖片 ══════════════════════
 * data.json 的 image 欄位可為：空字串、外部連結（http/https）、或 images/ 內的檔名。 */
window.ImageUtil = {
  EXT: [".jpg", ".jpeg", ".png", ".webp"],
  candidates(field) {
    const name = clean(field);
    if (!name) return [];
    /* 已是完整連結時直接使用 */
    if (/^(https?:)?\/\//i.test(name) || /^data:/i.test(name)) return [name];

    const out = ["images/" + name];
    const bare = name.replace(/\.[^.]+$/, "");
    const hit = window.DataStore.imagesIndex[bare.toLowerCase()] ||
                window.DataStore.imagesIndex[name.toLowerCase()];
    if (hit) out.push("images/" + hit);
    this.EXT.forEach(function (e) {
      if (!/\.(jpg|jpeg|png|webp)$/i.test(name)) out.push("images/" + bare + e);
      else if (!name.toLowerCase().endsWith(e)) out.push("images/" + bare + e);
    });
    return out.filter((v, i, a) => a.indexOf(v) === i);
  }
};
