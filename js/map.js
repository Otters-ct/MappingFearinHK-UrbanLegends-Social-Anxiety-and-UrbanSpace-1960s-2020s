/* map.js — Leaflet 初始化、標記、圖例 */
(function () {
  const HK_CENTER = [22.35, 114.15];
  const HK_ZOOM = 11;

  const OngoingStyle = {
    radius: 6,
    weight: 2,
    color: "#8A8A8A",
    dashArray: "3 4",
    fillColor: "#B3B3B3",
    fillOpacity: 0.45
  };

  function markerStyle(l) {
    if (Number(l.era_ongoing) === 1) return OngoingStyle;
    return {
      radius: 9,
      weight: 2,
      color: "#FFFFFF",
      fillColor: window.SPACE_COLORS[l.space] || "#9AA0A6",
      fillOpacity: 0.92
    };
  }

  function tooltipHTML(l, lang) {
    const title = window.titleFor(l, lang);
    const dist = clean(l.District);
    return '<strong>' + escapeHTML(title) + "</strong>" +
      (dist ? '<span class="tt-dist">' + escapeHTML(dist) + "</span>" : "");
  }

  function escapeHTML(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  window.HKMap = {
    map: null,
    layer: null,
    markers: {},       // index -> L.circleMarker
    _legendEl: null,
    _showOngoing: false,
    _lang: "tc",

    init(elId) {
      this.map = L.map(elId, {
        center: HK_CENTER,
        zoom: HK_ZOOM,
        zoomControl: true,
        attributionControl: true,
        worldCopyJump: true
      });
      L.tileLayer("https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png", {
        maxZoom: 19,
        subdomains: "abcd",
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors, &copy; <a href="https://carto.com/attributions">CARTO</a>'
      }).addTo(this.map);
      L.control.scale({ imperial: false, position: "bottomright" }).addTo(this.map);

      const ctrl = L.control({ position: "bottomleft" });
      ctrl.onAdd = function () {
        const div = L.DomUtil.create("div", "map-legend");
        div.setAttribute("role", "note");
        window.HKMap._legendEl = div;
        return div;
      };
      ctrl.addTo(this.map);

      this.layer = L.layerGroup().addTo(this.map);
      this.map.on("click", function () { if (window.App) window.App.closePanel(); });
      this.rebuildLegend();
      return this;
    },

    setLang(lang) {
      this._lang = lang;
      this.rebuildLegend();
    },

    /** 依篩選結果重繪地圖標記 */
    render(items, opts) {
      opts = opts || {};
      const lang = opts.lang || this._lang;
      this._lang = lang;
      this._current = items;
      this._showOngoing = !!opts.showOngoing;

      this.layer.clearLayers();
      this.markers = {};

      const self = this;
      items.forEach(function (l) {
        if (l.lat === null || l.lon === null || l.lat === undefined) return;
        const m = L.circleMarker([l.lat, l.lon], markerStyle(l));
        m.bindTooltip(tooltipHTML(l, lang), { direction: "top", offset: [0, -6], opacity: 0.95 });
        m.on("mouseover", function () { m.setRadius(Number(l.era_ongoing) === 1 ? 9 : 13); m.bringToFront(); });
        m.on("mouseout", function () { m.setRadius(markerStyle(l).radius); });
        m.on("click", function (e) { L.DomEvent.stopPropagation(e); if (window.App) window.App.onSelect(l.index); });
        m.on("add", function () {
          const el = m.getElement();
          if (el) {
            el.setAttribute("tabindex", "0");
            el.setAttribute("role", "button");
            el.setAttribute("aria-label", titleFor(l, lang));
            el.addEventListener("keydown", function (ev) {
              if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); window.App.onSelect(l.index); }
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
      const pts = items.filter(l => l.lat !== null && l.lon !== null).map(l => [l.lat, l.lon]);
      if (!pts.length) return;
      if (pts.length === 1) { this.map.setView(pts[0], Math.max(this.map.getZoom(), 14)); return; }
      this.map.fitBounds(L.latLngBounds(pts), { padding: [40, 40], maxZoom: 14 });
    },

    focus(l, open) {
      if (!l || l.lat === null || l.lon === null) return;
      this.map.setView([l.lat, l.lon], Math.max(this.map.getZoom(), 15), { animate: true });
      const m = this.markers[l.index];
      if (m) { m.openTooltip(); m.setRadius(Number(l.era_ongoing) === 1 ? 11 : 15); setTimeout(() => m.setRadius(markerStyle(l).radius), 900); }
      if (open) { const el = m && m.getElement(); if (el) el.focus(); }
    },

    rebuildLegend() {
      const el = this._legendEl;
      if (!el) return;
      const lang = this._lang;
      const rows = window.SPACE_TYPES.map(function (code) {
        return '<li><span class="lg-dot" style="background:' + (window.SPACE_COLORS[code] || "#9AA0A6") + '"></span>' +
          escapeHTML(window.spaceLabel(lang, code)) + "</li>";
      }).join("");
      let html = '<div class="lg-title">' + escapeHTML(window.I18nUtil.t(lang, "map.legend")) + "</div><ul>" + rows + "</ul>";
      if (this._showOngoing) {
        html += '<div class="lg-ongoing"><span class="lg-dot lg-dot-ongoing"></span>' +
          escapeHTML(window.I18nUtil.t(lang, "map.legendOngoing")) + "</div>";
      }
      el.innerHTML = html;
    }
  };
})();
