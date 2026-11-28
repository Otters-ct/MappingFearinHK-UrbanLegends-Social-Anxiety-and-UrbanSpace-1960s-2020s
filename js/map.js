/* map.js — Leaflet 地圖（唯一呼叫 CSDI 服務的模組）
 *   底圖：OpenStreetMap
 *   覆蓋層：地政總署 CSDI「自 2000 年起出版的舊測量圖 (1:1000)」WMS
 *   點擊查詢：以 BBOX 向 CSDI WFS 查該座標的圖幅編號（絕不一次抓全量資料）
 *   標記：依年代上色的復古／幽靈風自訂圖示；彈窗顯示名稱、年代、故事、圖片 */
(function () {
  /* ── 預設視角：香港中心，縮放 11 ── */
  const HK_CENTER = [22.3193, 114.1694];
  const HK_ZOOM = 11;

  /* 資料邊界（經度 113.82~114.44，緯度 22.15~22.57）。
     作為 WMS 的 bounds：只在資料範圍內請求貼圖，避免範圍外回傳非圖片而被瀏覽器攔截（ORB）。 */
  const HK_BOUNDS = L.latLngBounds([[22.150371, 113.821786], [22.567964, 114.441616]]);

  /* ── CSDI 服務端點 ── */
  const WMS_URL = "https://portal.csdi.gov.hk/server/services/common/landsd_rcd_1671592436814_1059/MapServer/WMSServer";
  const WMS_LAYER = "OldSurveySheet_2000s_MapIndex";   /* WMS layer 名稱 */
  const WFS_URL = "https://portal.csdi.gov.hk/server/services/common/landsd_rcd_1671592436814_1059/MapServer/WFSServer";
  const WFS_TYPE = "csdi:OldSurveySheet_2000s_MapIndex"; /* WFS typeNames */

  /* WMS 1.3.0 的 CRS 軸序陷阱：
     Leaflet 只在 CRS 物件與內建 L.CRS.EPSG4326「同一個引用」時才交換 BBOX 軸序。
     這裡用 L.extend 複製一份、只改 code，使請求帶 CRS=CRS:84 並保持「經度,緯度」順序（否則會取得空白圖）。 */
  const CRS84 = L.extend({}, L.CRS.EPSG4326, { code: "CRS:84" });

  /* 點擊查詢用的 BBOX 半徑（度），約 60 公尺；確保請求一定帶 BBOX */
  const CLICK_HALF = 0.0006;

  const DEFAULT_OPACITY = 0.6;

  /* ══════════ 小工具 ══════════ */
  function escapeHTML(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function t(lang, k, v) { return window.I18nUtil.t(lang, k, v); }

  /* 自訂標記：幽靈剪影（SVG），不同年代不同顏色 */
  function eraIcon(color, title) {
    const svg =
      '<svg viewBox="0 0 26 34" aria-hidden="true">' +
        '<path d="M13 1C6.9 1 2 5.7 2 11.8V31l2.7-2.7L7.4 31l2.7-2.7L12.8 31l2.7-2.7L18.2 31l2.7-2.7L23.6 31V11.8C23.6 5.7 19.1 1 13 1z" ' +
          'fill="' + color + '" stroke="#ffffff" stroke-width="1.7" stroke-linejoin="round"/>' +
        '<circle cx="9.4" cy="12.4" r="2" fill="#ffffff"/>' +
        '<circle cx="16.6" cy="12.4" r="2" fill="#ffffff"/>' +
      '</svg>';
    return L.divIcon({
      className: "era-marker",
      html: '<span class="era-marker-inner" title="' + escapeHTML(title) + '">' + svg + "</span>",
      iconSize: [26, 34],
      iconAnchor: [13, 32],
      popupAnchor: [0, -30]
    });
  }

  /* 標記彈窗：名稱、年代、地點、故事、圖片 */
  function popupHTML(l, lang) {
    const name = nameFor(l, lang);
    const loc = locationFor(l, lang);
    const story = storyFor(l, lang);
    const eras = erasOf(l).map(e => eraLabel(lang, e)).join(" / ");
    let imgHTML = "";
    const cand = window.ImageUtil.candidates(l.image);
    if (cand.length) {
      imgHTML = '<img class="pop-img" src="' + escapeHTML(cand[0]) + '" alt="' + escapeHTML(name) +
        '" loading="lazy" onerror="this.style.display=\'none\'">';
    }
    return '<div class="legend-pop">' +
      imgHTML +
      '<h3 class="pop-name">' + escapeHTML(name) + "</h3>" +
      '<div class="pop-era"><span class="pop-dot" style="background:' + eraColor(l) + '"></span>' +
        escapeHTML(eras) + "</div>" +
      (loc ? '<p class="pop-loc">' + escapeHTML(loc) + "</p>" : "") +
      '<p class="pop-story">' + escapeHTML(story) + "</p>" +
    "</div>";
  }

  /* ══════════ 幾何：點是否落在（Multi）Polygon 內（射線法，排除內環洞） ══════════ */
  function pointInRing(pt, ring) {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const xi = ring[i][0], yi = ring[i][1], xj = ring[j][0], yj = ring[j][1];
      const hit = ((yi > pt[1]) !== (yj > pt[1])) &&
        (pt[0] < (xj - xi) * (pt[1] - yi) / (yj - yi) + xi);
      if (hit) inside = !inside;
    }
    return inside;
  }
  function pointInPolygon(pt, poly) {
    /* poly = [outerRing, hole1, hole2, ...] */
    if (!poly.length || !pointInRing(pt, poly[0])) return false;
    for (let i = 1; i < poly.length; i++) if (pointInRing(pt, poly[i])) return false;
    return true;
  }
  function pointInGeometry(pt, geom) {
    if (!geom) return false;
    if (geom.type === "Polygon") return pointInPolygon(pt, geom.coordinates);
    if (geom.type === "MultiPolygon") return geom.coordinates.some(p => pointInPolygon(pt, p));
    return false;
  }

  /* 日期字串 "d/m/yyyy" → 可比較的數值 */
  function parseDMY(s) {
    const m = String(s).match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
    return m ? Date.UTC(+m[3], +m[2] - 1, +m[1]) : 0;
  }

  /* 由 WFS 回傳的 features 組出彈窗內容（按圖幅編號歸併，取最新版本） */
  function sheetHTML(feats, lang) {
    const bySheet = {};
    feats.forEach(function (f) {
      const p = (f && f.properties) || {};
      const no = clean(p.SHEETNO || p.sheetno);
      if (!no) return;
      if (!bySheet[no]) bySheet[no] = { no: no, editions: [] };
      bySheet[no].editions.push({
        date: clean(p.EDITION_DATE || p.editionDate),
        ed: clean(p.EDITION || p.edition),
        dl: clean(p.GeoTiff || p.geotiff)
      });
    });
    const keys = Object.keys(bySheet);
    if (!keys.length) return '<div class="sheet-none">' + escapeHTML(t(lang, "sheet.none")) + "</div>";

    const blocks = keys.sort().map(function (k) {
      const s = bySheet[k];
      s.editions.sort((a, b) => parseDMY(b.date) - parseDMY(a.date));
      const latest = s.editions[0];
      const dl = (s.editions.find(e => e.dl) || {}).dl;
      let html = '<div class="sheet-item">' +
        '<div class="sheet-no">' + escapeHTML(s.no) + "</div>" +
        '<div class="sheet-line"><span>' + escapeHTML(t(lang, "sheet.editions")) + "：</span>" +
          escapeHTML(t(lang, "sheet.versions", { n: s.editions.length })) + "</div>";
      if (latest && latest.date) {
        html += '<div class="sheet-line"><span>' + escapeHTML(t(lang, "sheet.latest")) + "：</span>" +
          escapeHTML(latest.date) + (latest.ed ? "（" + escapeHTML(latest.ed) + "）" : "") + "</div>";
      }
      if (dl) {
        html += '<a class="sheet-dl" href="' + escapeHTML(dl) + '" target="_blank" rel="noopener">' +
          escapeHTML(t(lang, "sheet.download")) + "</a>";
      }
      return html + "</div>";
    }).join("");

    return '<div class="sheet-pop-body"><div class="sheet-head">' + escapeHTML(t(lang, "sheet.title")) +
      "</div>" + blocks + "</div>";
  }

  /* ══════════ 地圖物件 ══════════ */
  window.HKMap = {
    map: null,
    layer: null,          // 標記圖層
    wms: null,            // CSDI 舊測量圖覆蓋層
    markers: {},
    _lang: "tc",
    _overlayOn: true,
    _overlayOpacity: DEFAULT_OPACITY,
    _layerOpen: false,     // 圖層面板展開狀態（預設收起）
    _legendEl: null,
    _layerEl: null,

    init(elId) {
      this.map = L.map(elId, {
        center: HK_CENTER,
        zoom: HK_ZOOM,
        zoomControl: true,
        attributionControl: true,
        worldCopyJump: true
      });

      /* 底圖：OpenStreetMap（依規格以 CDN 圖磚） */
      L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
      }).addTo(this.map);

      /* CSDI 舊測量圖 WMS 覆蓋層（預設開啟，可由圖層控制項切換） */
      this.wms = L.tileLayer.wms(WMS_URL, {
        layers: WMS_LAYER,       /* WMS layers 參數 */
        format: "image/png",     /* 影像格式 */
        transparent: true,       /* 透明背景 */
        version: "1.3.0",        /* WMS 版本 */
        crs: CRS84,              /* 顯示座標系統：CRS:84（保持 lon,lat 軸序） */
        opacity: this._overlayOpacity,
        bounds: HK_BOUNDS,       /* 只在資料範圍內請求，避免 ORB 攔截 */
        attribution: '舊測量圖 &copy; <a href="https://portal.csdi.gov.hk/">地政總署 CSDI</a>'
      });
      if (this._overlayOn) this.wms.addTo(this.map);

      /* 容錯：CSDI 服務由 Azure Front Door 保護，同一時間大量圖磚請求（瀏覽器一次約 20 個）
         會被限流，回傳 403 HTML 或直接拒絕串流（瀏覽器報 ERR_BLOCKED_BY_ORB /
         ERR_HTTP2_SERVER_REFUSED_STREAM），令覆蓋層出現空洞。
         這裡攔截 tileerror，以遞增延遲重試同一張圖磚（最多 3 次），
         令載入失敗只影響一時，最終仍能完成拼貼。 */
      this.wms.on("tileerror", function (e) {
        const tile = e.tile;
        if (!tile || !tile.src) return;
        const n = (tile._retryCount || 0) + 1;
        if (n > 3) return;
        tile._retryCount = n;
        const src = tile.src;
        window.setTimeout(function () {
          if (!tile.parentNode) return;              /* 圖磚已被 Leaflet 回收就不再重試 */
          tile.src = src + (src.indexOf("?") >= 0 ? "&" : "?") + "_retry=" + n;
        }, 600 * n);
      });

      L.control.scale({ imperial: false, position: "bottomright" }).addTo(this.map);

      /* 圖例（左下）：年代顏色 */
      const legendCtl = L.control({ position: "bottomleft" });
      legendCtl.onAdd = function () {
        const div = L.DomUtil.create("div", "map-legend");
        div.setAttribute("role", "note");
        window.HKMap._legendEl = div;
        window.HKMap.rebuildLegend();
        return div;
      };
      legendCtl.addTo(this.map);

      /* 圖層控制（右上）：覆蓋層開關、透明度滑桿、資料來源與免責 */
      const layerCtl = L.control({ position: "topright" });
      layerCtl.onAdd = function () {
        const div = L.DomUtil.create("div", "layer-ctl");
        L.DomEvent.disableClickPropagation(div);
        L.DomEvent.disableScrollPropagation(div);
        window.HKMap._layerEl = div;
        window.HKMap.rebuildLayerCtl();
        return div;
      };
      layerCtl.addTo(this.map);

      this.layer = L.layerGroup().addTo(this.map);

      /* 點擊地圖：關閉詳情面板，並在舊測量圖圖層開啟時查詢圖幅 */
      this.map.on("click", function (e) {
        if (window.App) window.App.closePanel();
        if (window.HKMap._overlayOn) window.HKMap.querySheet(e.latlng);
      });

      return this;
    },

    setLang(lang) {
      this._lang = lang;
      this.rebuildLegend();
      this.rebuildLayerCtl();
    },

    /* ── 覆蓋層開關／透明度 ── */
    setOverlay(on) {
      this._overlayOn = !!on;
      if (!this.wms) return;
      if (this._overlayOn) { if (!this.map.hasLayer(this.wms)) this.wms.addTo(this.map); }
      else if (this.map.hasLayer(this.wms)) this.map.removeLayer(this.wms);
    },
    setOverlayOpacity(v) {
      this._overlayOpacity = v;
      if (this.wms) this.wms.setOpacity(v);
    },

    rebuildLayerCtl() {
      const el = this._layerEl;
      if (!el) return;
      const lang = this._lang;
      const open = this._layerOpen;   // 保留目前展開狀態（切換語言時不強制關閉）
      el.innerHTML =
        '<button type="button" class="lc-toggle" aria-expanded="' + (open ? "true" : "false") + '" ' +
          'aria-label="' + escapeHTML(t(lang, "layer.toggle")) + '" title="' + escapeHTML(t(lang, "layer.toggle")) + '">' +
          '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">' +
            '<path d="M12 2.8 2 8l10 5.2L22 8 12 2.8z"/>' +
            '<path d="M2 12.4 12 17.6 22 12.4"/>' +
            '<path d="M2 16.4 12 21.6 22 16.4"/>' +
          "</svg>" +
        "</button>" +
        '<div class="lc-body">' +
          '<div class="lc-title">' + escapeHTML(t(lang, "layer.title")) + "</div>" +
          '<label class="lc-row"><input type="checkbox" id="lc-oldsheet"' + (this._overlayOn ? " checked" : "") + ">" +
            "<span>" + escapeHTML(t(lang, "layer.oldsheet")) + "</span></label>" +
          '<div class="lc-opacity"><span>' + escapeHTML(t(lang, "layer.opacity")) + "</span>" +
            '<input type="range" id="lc-opacity" min="0" max="1" step="0.05" value="' + this._overlayOpacity + '"></div>' +
          '<p class="lc-hint">' + escapeHTML(t(lang, "layer.hint")) + "</p>" +
          '<p class="lc-credit">' + escapeHTML(t(lang, "layer.credit")) + "</p>" +
          '<p class="lc-disclaimer">' + escapeHTML(t(lang, "layer.disclaimer")) + "</p>" +
        "</div>";
      el.classList.toggle("open", open);

      const self = this;
      const btn = el.querySelector(".lc-toggle");
      btn.addEventListener("click", function () {
        self._layerOpen = !self._layerOpen;
        el.classList.toggle("open", self._layerOpen);
        btn.setAttribute("aria-expanded", self._layerOpen ? "true" : "false");
      });
      el.querySelector("#lc-oldsheet").addEventListener("change", function (e) { self.setOverlay(e.target.checked); });
      el.querySelector("#lc-opacity").addEventListener("input", function (e) { self.setOverlayOpacity(parseFloat(e.target.value)); });
    },

    /* ── 依篩選結果重繪標記 ── */
    render(items, opts) {
      opts = opts || {};
      const lang = opts.lang || this._lang;
      this._lang = lang;

      this.layer.clearLayers();
      this.markers = {};

      const self = this;
      items.forEach(function (l) {
        if (typeof l.lat !== "number" || typeof l.lng !== "number") return;
        const m = L.marker([l.lat, l.lng], { icon: eraIcon(eraColor(l), nameFor(l, lang)), riseOnHover: true });
        m.bindPopup(popupHTML(l, lang), { maxWidth: 300, minWidth: 220, autoPan: true });
        m.on("click", function (e) { L.DomEvent.stopPropagation(e); });
        m.on("add", function () {
          const el = m.getElement();
          if (el) {
            el.setAttribute("tabindex", "0");
            el.setAttribute("role", "button");
            el.setAttribute("aria-label", nameFor(l, lang));
            el.addEventListener("keydown", function (ev) {
              if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); m.openPopup(); }
            });
          }
        });
        m.addTo(self.layer);
        self.markers[l.index] = m;
      });

      if (opts.fit !== false) this.fitTo(items);
      this.rebuildLegend();
    },

    fitTo(items) {
      const pts = items.filter(l => typeof l.lat === "number" && typeof l.lng === "number").map(l => [l.lat, l.lng]);
      if (!pts.length) return;
      if (pts.length === 1) { this.map.setView(pts[0], Math.max(this.map.getZoom(), 15)); return; }
      this.map.fitBounds(L.latLngBounds(pts), { padding: [40, 40], maxZoom: 15 });
    },

    /* 由清單／面板選取時：移到該點並開啟彈窗 */
    focus(l, open) {
      if (!l || typeof l.lat !== "number") return;
      this.map.setView([l.lat, l.lng], Math.max(this.map.getZoom(), 16), { animate: true });
      const m = this.markers[l.index];
      if (m) m.openPopup();
      if (open) { const el = m && m.getElement(); if (el) el.focus(); }
    },

    /* ── WFS 點擊查詢：一定帶 BBOX，查不到或失敗都容錯 ── */
    querySheet(latlng) {
      const lat = latlng.lat, lng = latlng.lng;
      /* WFS 2.0.0 + CRS:84：bbox 軸序為「minx,miny,maxx,maxy,CRS:84」＝ 經度,緯度 */
      const bbox = [lng - CLICK_HALF, lat - CLICK_HALF, lng + CLICK_HALF, lat + CLICK_HALF].join(",") + ",CRS:84";
      const url = WFS_URL +
        "?service=WFS&version=2.0.0&request=GetFeature" +
        "&typeNames=" + encodeURIComponent(WFS_TYPE) +
        "&outputFormat=GEOJSON" +
        "&srsName=" + encodeURIComponent("CRS:84") +
        "&count=50" +
        "&bbox=" + encodeURIComponent(bbox);

      const popup = L.popup({ maxWidth: 320, className: "sheet-pop", autoPan: true })
        .setLatLng(latlng)
        .setContent('<div class="sheet-loading">' + escapeHTML(t(this._lang, "sheet.querying")) + "</div>")
        .openOn(this.map);

      const lang = this._lang;
      fetch(url, { mode: "cors" })
        .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
        .then(function (gj) {
          const feats = (gj && gj.features) || [];
          const hit = feats.filter(f => pointInGeometry([lng, lat], f.geometry));
          popup.setContent(hit.length
            ? sheetHTML(hit, lang)
            : '<div class="sheet-none">' + escapeHTML(t(lang, "sheet.none")) + "</div>");
        })
        .catch(function () {
          /* CORS／網路／服務限流等一律容錯，不讓網站報錯 */
          popup.setContent('<div class="sheet-fail">' + escapeHTML(t(lang, "sheet.fail")) + "</div>");
        });
    },

    /* ── 圖例：年代顏色 ── */
    rebuildLegend() {
      const el = this._legendEl;
      if (!el) return;
      const lang = this._lang;
      const rows = window.ERAS.map(function (code) {
        return '<li><span class="lg-dot" style="background:' + (window.ERA_COLORS[code] || "#9AA0A6") + '"></span>' +
          escapeHTML(eraLabel(lang, code)) + "</li>";
      }).join("");
      el.innerHTML = '<div class="lg-title">' + escapeHTML(t(lang, "map.legendEra")) + "</div><ul>" + rows + "</ul>";
    }
  };
})();
