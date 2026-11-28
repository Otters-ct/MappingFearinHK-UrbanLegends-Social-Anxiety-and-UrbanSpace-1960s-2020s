/* data.js — 讀取 JSON、資料清洗、三語 fallback、座標與年代工具 */

/* ---------- 常數 ---------- */
window.LANGS = ["tc", "sc", "en"];
window.ERAS = ["pre1970s", "1970s-80s", "1990s", "2000s", "post2010s"];

window.SPACE_TYPES = ["Public Housing", "MTR", "School", "Tunnel", "Hospital", "Old District", "Village", "Other"];
window.THREAT_TYPES = ["Female Ghost", "Child", "Elderly", "Foreigner", "Unknown", "Other"];
window.ANXIETY_TYPES = ["Housing", "Identity", "Gender", "Class", "History", "Epidemic", "Other"];

/* 空間類型固定色盤（色盲友善：同時以文字區分） */
window.SPACE_COLORS = {
  "Public Housing": "#2E6FB7",
  "MTR": "#C0392B",
  "School": "#E08A1E",
  "Tunnel": "#4A4A4A",
  "Hospital": "#7D3C98",
  "Old District": "#8B5A2B",
  "Village": "#2E8B57",
  "Other": "#9AA0A6"
};

/* 香港 18 區質心（區級精度回退用；僅供參考，座標已於轉換階段算好） */
window.DISTRICT_CENTROIDS = {
  "Central & Western": [22.2820, 114.1470],
  "Wan Chai": [22.2770, 114.1730],
  "Eastern": [22.2840, 114.2250],
  "Southern": [22.2450, 114.1600],
  "Yau Tsim Mong": [22.3120, 114.1690],
  "Sham Shui Po": [22.3300, 114.1620],
  "Kowloon City": [22.3280, 114.1910],
  "Wong Tai Sin": [22.3420, 114.1960],
  "Kwun Tong": [22.3170, 114.2210],
  "Kwai Tsing": [22.3560, 114.1300],
  "Tsuen Wan": [22.3710, 114.1150],
  "Tuen Mun": [22.3910, 113.9770],
  "Yuen Long": [22.4450, 114.0330],
  "North": [22.4970, 114.1370],
  "Tai Po": [22.4510, 114.1680],
  "Sha Tin": [22.3830, 114.1900],
  "Sai Kung": [22.3820, 114.2710],
  "Islands": [22.2610, 113.9500]
};

window.UNLOCATED_DISTRICTS = ["Unspecified", "Multiple / Unspecified"];

/* ---------- i18n 取字 ---------- */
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

/* ---------- 擷取工具 ---------- */
function pick(obj, keys) {
  for (const k of keys) {
    const v = obj[k];
    if (v !== undefined && v !== null && String(v).trim() !== "") return String(v).trim();
  }
  return "";
}

function clean(s) {
  if (s === undefined || s === null) return "";
  const v = String(s);
  if (v === "undefined" || v === "null" || v === "NaN") return "";
  return v;
}

/* ---------- 三語 fallback ---------- */
function titleFor(l, lang) {
  let chain;
  if (lang === "sc") chain = ["Title_SC", "Title_TC", "Chinese_Title", "title"];
  else if (lang === "en") chain = ["Title_EN", "title", "Chinese_Title"];
  else chain = ["Title_TC", "Chinese_Title", "title"];
  return clean(pick(l, chain)) || clean(l.title) || "(untitled)";
}

function summaryFor(l, lang) {
  let chain, isOriginal = false;
  if (lang === "sc") chain = ["Summary_SC", "Summary_TC"];
  else if (lang === "en") chain = ["Summary_EN"];
  else chain = ["Summary_TC"];
  let text = clean(pick(l, chain));
  if (!text) { text = clean(l.summary); isOriginal = true; }
  return { text: text, isOriginal: isOriginal };
}

function societyFor(l, lang) {
  let chain;
  if (lang === "sc") chain = ["Society_SC", "Society_TC"];
  else if (lang === "en") chain = ["Society_EN", "Society_TC"];
  else chain = ["Society_TC"];
  const text = clean(pick(l, chain));
  if (text) return { text: text, auto: false };
  const key = "society." + (ANXIETY_TYPES.indexOf(l.anxiety) >= 0 ? l.anxiety : "Other");
  return { text: window.I18nUtil.t(lang, key), auto: true };
}

function spaceLabel(lang, code) { return window.I18nUtil.t(lang, "space." + code); }
function threatLabel(lang, code) { return window.I18nUtil.t(lang, "threat." + code); }
function anxietyLabel(lang, code) { return window.I18nUtil.t(lang, "anxiety." + code); }
function uncertaintyLabel(lang, code) { return window.I18nUtil.t(lang, "uncertainty." + code); }

function erasOf(l) {
  return clean(l.era) ? String(l.era).split(",").map(s => s.trim()).filter(Boolean) : [];
}

/* ---------- 讀取 ---------- */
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
  imagesIndex: {},   // lowercase(base name no ext) -> actual filename

  load() {
    const base = "data/";
    return Promise.all([
      fetchJSON(base + "legends.json"),
      fetchJSON(base + "summary.json").catch(function () { return null; }),
      fetchJSON(base + "codebook.json").catch(function () { return null; }),
      fetchJSON(base + "images.json").catch(function () { return { files: [] }; })
    ]).then(function (res) {
      const L = res[0];
      this.meta = L.meta || {};
      this.legends = (L.legends || []).map(function (x) { return x; });
      this.summary = res[1];
      this.codebook = res[2];
      const files = (res[3] && res[3].files) || [];
      const idx = {};
      files.forEach(function (f) {
        const name = String(f).split("/").pop();
        const base_ = name.replace(/\.[^.]+$/, "").toLowerCase();
        idx[base_] = name;
      });
      this.imagesIndex = idx;
      return this;
    }.bind(this));
  },

  locatable() { return this.legends.filter(l => l.locatable !== false && l.lat !== null && l.lon !== null); },
  unlocated() { return this.legends.filter(l => l.locatable === false || l.lat === null || l.lon === null); },

  countByEra(era) {
    return this.legends.filter(l => erasOf(l).indexOf(era) >= 0).length;
  },
  countOngoing() { return this.legends.filter(l => Number(l.era_ongoing) === 1).length; }
};

/* ---------- 圖片 ---------- */
window.ImageUtil = {
  EXT: [".jpg", ".jpeg", ".png", ".webp"],
  candidates(field) {
    const out = [];
    const name = clean(field);
    if (!name) return out;
    out.push("images/" + name);
    const bare = name.replace(/\.[^.]+$/, "");
    // 檔名大小寫不敏感匹配（若轉換腳本產出 images.json 索引）
    const hit = window.DataStore.imagesIndex[bare.toLowerCase()] ||
                window.DataStore.imagesIndex[name.toLowerCase()];
    if (hit) out.push("images/" + hit);
    // 容許副檔名互換
    this.EXT.forEach(function (e) {
      if (!/\.(jpg|jpeg|png|webp)$/i.test(name)) out.push("images/" + bare + e);
      else if (!name.toLowerCase().endsWith(e)) out.push("images/" + bare + e);
    });
    return out.filter((v, i, a) => a.indexOf(v) === i);
  }
};
