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
  let evalHighlightIds = new Set();
  let bboxDrawActive = false;
  let bboxRectLayer = null;
  let bboxDrawHandlers = null;

  function segmentIntersectsRect(x1, y1, x2, y2, bbox) {
    const { xmin, ymin, xmax, ymax } = bbox;
    if (x1 >= xmin && x1 <= xmax && y1 >= ymin && y1 <= ymax) return true;
    if (x2 >= xmin && x2 <= xmax && y2 >= ymin && y2 <= ymax) return true;
    const edges = [
      [xmin, ymin, xmax, ymin],
      [xmax, ymin, xmax, ymax],
      [xmax, ymax, xmin, ymax],
      [xmin, ymax, xmin, ymin]
    ];
    for (let i = 0; i < edges.length; i++) {
      const [ax, ay, bx, by] = edges[i];
      if (segmentsIntersect(x1, y1, x2, y2, ax, ay, bx, by)) return true;
    }
    return false;
  }

  function segmentsIntersect(x1, y1, x2, y2, x3, y3, x4, y4) {
    function orient(ax, ay, bx, by, cx, cy) {
      return (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
    }
    const o1 = orient(x1, y1, x2, y2, x3, y3);
    const o2 = orient(x1, y1, x2, y2, x4, y4);
    const o3 = orient(x3, y3, x4, y4, x1, y1);
    const o4 = orient(x3, y3, x4, y4, x2, y2);
    if (o1 === 0 && o2 === 0 && o3 === 0 && o4 === 0) return false;
    return (o1 > 0) !== (o2 > 0) && (o3 > 0) !== (o4 > 0);
  }

  function linkIntersectsBbox(link, bbox) {
    const coords = link.coords;
    for (let i = 0; i < coords.length; i++) {
      const [x, y] = coords[i];
      if (x >= bbox.xmin && x <= bbox.xmax && y >= bbox.ymin && y <= bbox.ymax) return true;
      if (i > 0) {
        const [px, py] = coords[i - 1];
        if (segmentIntersectsRect(px, py, x, y, bbox)) return true;
      }
    }
    return false;
  }

  function findLinksInBbox(bbox) {
    return baseLinks
      .filter((link) => linkIntersectsBbox(link, bbox))
      .map((link) => link.link_id);
  }

  function bboxFromLatLngBounds(bounds) {
    const sw = bounds.getSouthWest();
    const ne = bounds.getNorthEast();
    return {
      xmin: Math.min(sw.lng, ne.lng),
      ymin: Math.min(sw.lat, ne.lat),
      xmax: Math.max(sw.lng, ne.lng),
      ymax: Math.max(sw.lat, ne.lat)
    };
  }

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
    if (evalHighlightIds.size > 0 && !evalHighlightIds.has(linkId)) {
      return { color: "#cccccc", weight: 1, opacity: 0.35 };
    }
    if (evalHighlightIds.has(linkId)) {
      return { color: "#52c41a", weight: 4 };
    }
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
    cancelBBoxSelection();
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
    feeLinkById = new Map();
    evalHighlightIds = new Set();
    bboxDrawActive = false;
    bboxRectLayer = null;
    bboxDrawHandlers = null;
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
      maxWidth: 360,
      minWidth: 300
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

  function setEvalAreaHighlight(linkIds) {
    evalHighlightIds = new Set(
      (linkIds || []).filter((id) => id != null).map((id) => Number(id))
    );
    refreshAllStyles();
  }

  function clearEvalArea() {
    evalHighlightIds = new Set();
    if (bboxRectLayer && map) {
      map.removeLayer(bboxRectLayer);
      bboxRectLayer = null;
    }
    refreshAllStyles();
  }

  function cancelBBoxSelection() {
    const cancelCb = bboxDrawHandlers && bboxDrawHandlers.onCancel;
    bboxDrawActive = false;
    if (bboxDrawHandlers && map) {
      map.off("mousedown", bboxDrawHandlers.onMouseDown);
      map.off("mousemove", bboxDrawHandlers.onMouseMove);
      map.off("mouseup", bboxDrawHandlers.onMouseUp);
      map.dragging.enable();
      bboxDrawHandlers = null;
    }
    if (bboxRectLayer && map) {
      map.removeLayer(bboxRectLayer);
      bboxRectLayer = null;
    }
    if (cancelCb) cancelCb();
  }

  function isBBoxDrawing() {
    return bboxDrawActive;
  }

  function startBBoxSelection(options) {
    if (!map) return;
    cancelBBoxSelection();
    bboxDrawActive = true;
    let startLatLng = null;
    const opts = options || {};

    function finish(bounds) {
      bboxDrawActive = false;
      map.off("mousedown", onMouseDown);
      map.off("mousemove", onMouseMove);
      map.off("mouseup", onMouseUp);
      map.dragging.enable();
      bboxDrawHandlers = null;
      const bbox = bboxFromLatLngBounds(bounds);
      const linkIds = findLinksInBbox(bbox);
      if (typeof opts.onComplete === "function") opts.onComplete(bbox, linkIds);
    }

    function onMouseDown(e) {
      if (!bboxDrawActive) return;
      L.DomEvent.stopPropagation(e);
      L.DomEvent.preventDefault(e);
      startLatLng = e.latlng;
      if (bboxRectLayer) map.removeLayer(bboxRectLayer);
      bboxRectLayer = L.rectangle([startLatLng, startLatLng], {
        color: "#1890ff",
        weight: 2,
        fillOpacity: 0.12
      }).addTo(map);
      map.dragging.disable();
    }

    function onMouseMove(e) {
      if (!startLatLng || !bboxRectLayer) return;
      bboxRectLayer.setBounds(L.latLngBounds(startLatLng, e.latlng));
    }

    function onMouseUp(e) {
      if (!startLatLng || !bboxRectLayer) return;
      L.DomEvent.stopPropagation(e);
      const bounds = bboxRectLayer.getBounds();
      const sw = bounds.getSouthWest();
      const ne = bounds.getNorthEast();
      if (Math.abs(ne.lng - sw.lng) < 1 && Math.abs(ne.lat - sw.lat) < 1) {
        map.removeLayer(bboxRectLayer);
        bboxRectLayer = null;
        startLatLng = null;
        map.dragging.enable();
        return;
      }
      finish(bounds);
    }

    bboxDrawHandlers = { onMouseDown, onMouseMove, onMouseUp, onCancel: opts.onCancel };
    map.on("mousedown", onMouseDown);
    map.on("mousemove", onMouseMove);
    map.on("mouseup", onMouseUp);
  }

  function invalidateMapSize() {
    if (map) setTimeout(() => map.invalidateSize(), 80);
  }

  function getBaseLinks() {
    return baseLinks;
  }

  global.MapOverview = {
    init,
    destroy,
    getMap,
    invalidateMapSize,
    getSelectedLinkId,
    getLinkById,
    getBaseLinks,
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
    setEvalAreaHighlight,
    clearEvalArea,
    startBBoxSelection,
    cancelBBoxSelection,
    isBBoxDrawing,
    findLinksInBbox,
    linkIntersectsBbox,
    getBaseLinksCount: () => baseLinks.length
  };
})(window);
