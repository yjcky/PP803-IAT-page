/**
 * V3 路网总览（第 1 屏）— 移植自 Traffic Evaluation System V3
 * 供 plans.html 新建模式使用
 */
(function (global) {
  const BASE_LINK_CSV = "data/base_link_info.csv";
  const BATCH_SIZE = 200;

  let map = null;
  let linkLayer = null;
  let markerLayer = null;
  let baseLinks = [];
  let polylineByLinkId = {};
  let selectedLinkId = null;
  let prohibitedLinkIds = new Set();
  /** linkId -> fee_amount（展示用） */
  let feeLinkById = new Map();
  let onLinkSelectCallback = null;
  let openPopup = null;

  function parseCSV(text) {
    if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
    const lines = text.split(/\r?\n/).filter((line) => line.trim() !== "");
    if (lines.length === 0) return [];
    const headers = parseCSVLine(lines[0]);
    return lines.slice(1).map((line) => {
      const values = parseCSVLine(line);
      const obj = {};
      headers.forEach((h, i) => {
        obj[h.trim()] = values[i] ? values[i].trim() : "";
      });
      return obj;
    });
  }

  function parseCSVLine(line) {
    const result = [];
    let inQuotes = false;
    let current = "";
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        inQuotes = !inQuotes;
      } else if (ch === "," && !inQuotes) {
        result.push(current);
        current = "";
      } else {
        current += ch;
      }
    }
    result.push(current);
    return result;
  }

  function parseWKT(wkt) {
    const matches = wkt.match(/\(\(([^)]+)\)\)/);
    if (!matches) return [];
    const coordsStr = matches[1];
    return coordsStr.split(",").map((p) => {
      const [x, y] = p.trim().split(/\s+/).map(Number);
      return [x, y];
    });
  }

  async function loadCSV(url) {
    const resp = await global.fetch(url);
    if (!resp.ok) throw new Error(`HTTP ${resp.status}: ${url}`);
    const text = await resp.text();
    return parseCSV(text);
  }

  async function loadBaseLinks() {
    const data = await loadCSV(BASE_LINK_CSV);
    baseLinks = data
      .map((row) => ({
        link_id: parseInt(row.link_id, 10),
        from_node: parseInt(row.from_node, 10),
        to_node: parseInt(row.to_node, 10),
        DISPLAYTYPE: row.DISPLAYTYPE || "",
        LEVEL: row.LEVEL ? parseInt(row.LEVEL, 10) : 0,
        LENGTH2D: parseFloat(row.LENGTH2D),
        NUMLANES: row.NUMLANES ? parseInt(row.NUMLANES, 10) : 0,
        FREESPD: row.FREESPD ? parseFloat(row.FREESPD) : 0,
        wkt_geom: row.wkt_geom,
        coords: parseWKT(row.wkt_geom)
      }))
      .filter((link) => link.coords.length >= 2 && !isNaN(link.link_id));
    return baseLinks.length;
  }

  function getLatLngForLink(linkId) {
    const link = baseLinks.find((l) => l.link_id === linkId);
    if (!link || !link.coords.length) return null;
    const mid = Math.floor(link.coords.length / 2);
    const p = link.coords[mid];
    return L.latLng(p[1], p[0]);
  }

  function styleForLink(linkId) {
    if (prohibitedLinkIds.has(linkId)) {
      return { color: "#CC3333", weight: 5 };
    }
    if (feeLinkById.has(linkId)) {
      return { color: "#d48806", weight: 4 };
    }
    if (linkId === selectedLinkId) {
      return { color: "#3366CC", weight: 5 };
    }
    return { color: "#555555", weight: 2 };
  }

  function applyLinkStyle(linkId) {
    const pl = polylineByLinkId[linkId];
    if (!pl) return;
    const s = styleForLink(linkId);
    pl.setStyle({ color: s.color, weight: s.weight });
  }

  function refreshAllStyles() {
    Object.keys(polylineByLinkId).forEach((id) => applyLinkStyle(parseInt(id, 10)));
  }

  function setMeasureMarkers(options) {
    const opts = options || {};
    prohibitedLinkIds = new Set(
      (opts.prohibitedLinkIds || [])
        .filter((id) => id != null && id !== "")
        .map((id) => Number(id))
    );
    feeLinkById = new Map();
    (opts.feeLinks || []).forEach((item) => {
      const id =
        item && typeof item === "object" ? Number(item.link_id) : Number(item);
      if (isNaN(id)) return;
      const fee =
        item && typeof item === "object" && item.fee_amount != null
          ? String(item.fee_amount)
          : "";
      feeLinkById.set(id, fee);
    });
    refreshAllStyles();
    updateMeasureMarkers();
  }

  function setProhibitedLinks(linkIds) {
    setMeasureMarkers({
      prohibitedLinkIds: linkIds,
      feeLinks: Array.from(feeLinkById.entries()).map(([link_id, fee_amount]) => ({
        link_id,
        fee_amount
      }))
    });
  }

  function clearMeasureMarkers() {
    prohibitedLinkIds = new Set();
    feeLinkById = new Map();
    refreshAllStyles();
    if (markerLayer) markerLayer.clearLayers();
  }

  function clearProhibitedLinks() {
    clearMeasureMarkers();
  }

  function buildMeasureMarkerHtml(linkId) {
    const parts = [];
    if (prohibitedLinkIds.has(linkId)) {
      parts.push('<span class="link-prohibit-icon" title="禁行" aria-hidden="true">⛔</span>');
    }
    if (feeLinkById.has(linkId)) {
      const fee = feeLinkById.get(linkId);
      const title = fee ? `调费 ${fee} 元` : "调费";
      parts.push(
        `<span class="link-fee-icon" title="${title.replace(/"/g, "&quot;")}" aria-hidden="true">💰</span>`
      );
    }
    return parts.join("");
  }

  function updateMeasureMarkers() {
    if (!markerLayer) return;
    markerLayer.clearLayers();
    const linkIds = new Set([...prohibitedLinkIds, ...feeLinkById.keys()]);
    linkIds.forEach((linkId) => {
      const html = buildMeasureMarkerHtml(linkId);
      if (!html) return;
      const latLng = getLatLngForLink(linkId);
      if (!latLng) return;
      const w = prohibitedLinkIds.has(linkId) && feeLinkById.has(linkId) ? 44 : 26;
      const icon = L.divIcon({
        className: "link-measure-marker",
        html,
        iconSize: [w, 24],
        iconAnchor: [w / 2, 12]
      });
      L.marker(latLng, { icon, interactive: false }).addTo(markerLayer);
    });
  }

  function selectLink(linkId, latLng) {
    selectedLinkId = linkId;
    refreshAllStyles();
    const ll = latLng || getLatLngForLink(linkId);
    if (typeof onLinkSelectCallback === "function") {
      onLinkSelectCallback(linkId, ll);
    }
  }

  function drawLinksBatched(onProgress) {
    return new Promise((resolve) => {
      let index = 0;
      const total = baseLinks.length;

      function batch() {
        const end = Math.min(index + BATCH_SIZE, total);
        for (; index < end; index++) {
          const link = baseLinks[index];
          const latLngs = link.coords.map((p) => [p[1], p[0]]);
          const pl = L.polyline(latLngs, styleForLink(link.link_id));
          pl.linkId = link.link_id;
          pl.on("click", (e) => {
            L.DomEvent.stopPropagation(e);
            selectLink(link.link_id, e.latlng);
          });
          linkLayer.addLayer(pl);
          polylineByLinkId[link.link_id] = pl;
        }
        if (onProgress) onProgress(index, total);
        if (index < total) {
          requestAnimationFrame(batch);
        } else {
          resolve();
        }
      }
      batch();
    });
  }

  async function init(containerEl, options) {
    if (!containerEl || typeof L === "undefined") {
      throw new Error("Leaflet 未加载或地图容器不存在");
    }
    onLinkSelectCallback = options && options.onLinkSelect;
    openPopup = null;

    const count = await loadBaseLinks();
    if (count === 0) throw new Error("路网数据为空");

    const allCoords = baseLinks.flatMap((link) =>
      link.coords.map((p) => [p[1], p[0]])
    );
    const bounds = L.latLngBounds(allCoords);

    map = L.map(containerEl, {
      crs: L.CRS.Simple,
      minZoom: -5,
      maxZoom: 10
    });
    linkLayer = L.layerGroup().addTo(map);
    markerLayer = L.layerGroup().addTo(map);
    polylineByLinkId = {};
    selectedLinkId = null;
    prohibitedLinkIds = new Set();

    map.on("click", () => {
      if (openPopup) {
        map.closePopup(openPopup);
        openPopup = null;
      }
    });

    await drawLinksBatched(options && options.onProgress);
    map.fitBounds(bounds);
    setTimeout(() => map.invalidateSize(), 100);

    return count;
  }

  function destroy() {
    if (map) {
      map.remove();
      map = null;
    }
    linkLayer = null;
    markerLayer = null;
    baseLinks = [];
    polylineByLinkId = {};
    selectedLinkId = null;
    prohibitedLinkIds = new Set();
    onLinkSelectCallback = null;
    openPopup = null;
  }

  function getMap() {
    return map;
  }

  function showPopup(latLng, html, onPopupReady) {
    if (!map || !latLng) return null;
    if (openPopup) map.closePopup(openPopup);
    const popup = L.popup({
      className: "link-measure-popup",
      closeButton: false,
      maxWidth: 340,
      minWidth: 280
    })
      .setLatLng(latLng)
      .setContent(html);
    popup.openOn(map);
    openPopup = popup;
    const el = popup.getElement();
    if (el && typeof onPopupReady === "function") {
      onPopupReady(popup, el);
    }
    popup.on("remove", () => {
      if (openPopup === popup) openPopup = null;
    });
    return popup;
  }

  function closeLinkPopup() {
    if (map && openPopup) {
      map.closePopup(openPopup);
      openPopup = null;
    }
  }

  function getSelectedLinkId() {
    return selectedLinkId;
  }

  function getLinkById(linkId) {
    if (linkId == null) return null;
    return baseLinks.find((l) => l.link_id === linkId) || null;
  }

  function clearSelection() {
    selectedLinkId = null;
    refreshAllStyles();
    closeLinkPopup();
  }

  function setSelectedLink(linkId) {
    selectedLinkId = linkId;
    refreshAllStyles();
  }

  function setOnLinkSelect(callback) {
    onLinkSelectCallback = callback;
  }

  function invalidateMapSize() {
    if (map) setTimeout(() => map.invalidateSize(), 80);
  }

  global.MapOverview = {
    init,
    destroy,
    getMap,
    invalidateMapSize,
    getSelectedLinkId,
    getLinkById,
    getLatLngForLink,
    clearSelection,
    setSelectedLink,
    setOnLinkSelect,
    showPopup,
    closeLinkPopup,
    setMeasureMarkers,
    setProhibitedLinks,
    clearMeasureMarkers,
    clearProhibitedLinks,
    getBaseLinksCount: () => baseLinks.length
  };
})(window);
