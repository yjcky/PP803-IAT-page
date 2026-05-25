/**
 * 预测结果地图页 — index.html
 */
(function (global) {
  const BASE_LINK_CSV = "data/base_link_info.csv";
  const BASELINE_CSV = "data/link_results_0.csv";
  const PLANS_CSV = "data/plans.csv";
  const MEASURES_CSV = "data/link_measures.csv";
  const BATCH_SIZE = 200;

  const METRIC_LABELS = {
    volume: "流量",
    density: "密度",
    speed: "速度",
    delay: "延误"
  };

  const LEGEND_CONFIG = {
    speed: {
      title: "速度 (km/h)",
      items: [
        { label: "≥120", color: "#00aa00", min: 120, max: Infinity },
        { label: "80–120", color: "#88cc00", min: 80, max: 120 },
        { label: "40–80", color: "#cccc00", min: 40, max: 80 },
        { label: "20–40", color: "#ff8800", min: 20, max: 40 },
        { label: "<20", color: "#cc0000", min: -Infinity, max: 20 }
      ]
    },
    density: {
      title: "密度",
      items: [
        { label: "0–20", color: "#00aa00", min: 0, max: 20 },
        { label: "20–40", color: "#cccc00", min: 20, max: 40 },
        { label: "40–80", color: "#ff8800", min: 40, max: 80 },
        { label: "80–120", color: "#cc0000", min: 80, max: 120 },
        { label: "≥120", color: "#880000", min: 120, max: Infinity }
      ]
    },
    delay: {
      title: "相对延误",
      items: [
        { label: "<70%", color: "#00aa00", min: -Infinity, max: 70 },
        { label: "70–85%", color: "#cccc00", min: 70, max: 85 },
        { label: "≥85%", color: "#cc0000", min: 85, max: Infinity }
      ]
    },
    volume: {
      title: "流量",
      items: [
        { label: "低", color: "#d8b4f8", min: 0, max: 2500 },
        { label: "中", color: "#9b59d4", min: 2500, max: 6000 },
        { label: "高", color: "#6a1b9a", min: 6000, max: Infinity }
      ]
    }
  };

  let simuNo = 1;
  let planMeta = null;
  let baseLinks = [];
  let baselineByLink = {};
  let planByLink = {};
  let linkMeasures = [];
  let currentMetric = "speed";
  let viewMode = "single";

  let mapPlan = null;
  let mapBaseline = null;
  let layerPlan = null;
  let layerBaseline = null;
  let markerPlan = null;
  let markerBaseline = null;
  let polylinePlan = {};
  let polylineBaseline = {};
  let boundsLatLng = null;
  let lastPopupLinkId = null;
  let lastPopupSide = null;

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
      if (ch === '"') inQuotes = !inQuotes;
      else if (ch === "," && !inQuotes) {
        result.push(current);
        current = "";
      } else current += ch;
    }
    result.push(current);
    return result;
  }

  function parseWKT(wkt) {
    const matches = wkt.match(/\(\(([^)]+)\)\)/);
    if (!matches) return [];
    return matches[1].split(",").map((p) => {
      const [x, y] = p.trim().split(/\s+/).map(Number);
      return [x, y];
    });
  }

  async function loadCSV(url) {
    const resp = await global.fetch(url);
    if (!resp.ok) throw new Error(`无法加载 ${url}（HTTP ${resp.status}）`);
    return parseCSV(await resp.text());
  }

  function parseDelay(val) {
    if (val == null || val === "") return null;
    const s = String(val).trim().replace(/%/g, "");
    const n = parseFloat(s);
    return isNaN(n) ? null : n;
  }

  function parseNum(val) {
    if (val == null || val === "") return null;
    const n = parseFloat(String(val).trim());
    return isNaN(n) ? null : n;
  }

  function segmentLength(segId) {
    const parts = String(segId).split("-");
    const last = parseFloat(parts[parts.length - 1]);
    return !isNaN(last) && last > 0 ? last : 1;
  }

  function aggregateResults(rows) {
    const byLink = {};
    rows.forEach((row) => {
      const linkId = parseInt(row.LINK_ID, 10);
      if (isNaN(linkId)) return;
      const len = segmentLength(row.LINKEVALSEGMENT);
      if (!byLink[linkId]) {
        byLink[linkId] = {
          volume: 0,
          densitySum: 0,
          speedSum: 0,
          delaySum: 0,
          weight: 0,
          hasVolume: false,
          hasDensity: false,
          hasSpeed: false,
          hasDelay: false
        };
      }
      const agg = byLink[linkId];
      const vol = parseNum(row["VOLUME(ALL)"]);
      const den = parseNum(row["DENSITY(ALL)"]);
      const spd = parseNum(row["SPEED(ALL)"]);
      const del = parseDelay(row["DELAYREL(ALL)"]);

      if (vol != null) {
        agg.volume += vol;
        agg.hasVolume = true;
      }
      if (den != null) {
        agg.densitySum += den * len;
        agg.hasDensity = true;
      }
      if (spd != null) {
        agg.speedSum += spd * len;
        agg.hasSpeed = true;
      }
      if (del != null) {
        agg.delaySum += del * len;
        agg.hasDelay = true;
      }
      agg.weight += len;
    });

    const out = {};
    Object.keys(byLink).forEach((id) => {
      const a = byLink[id];
      const w = a.weight || 1;
      out[id] = {
        volume: a.hasVolume ? a.volume : null,
        density: a.hasDensity ? a.densitySum / w : null,
        speed: a.hasSpeed ? a.speedSum / w : null,
        delay: a.hasDelay ? a.delaySum / w : null
      };
    });
    return out;
  }

  function getMetricValue(metrics, metric) {
    if (!metrics) return null;
    return metrics[metric];
  }

  function styleForValue(value, metric) {
    if (value == null || isNaN(value)) {
      return { color: "#bbbbbb", weight: 2 };
    }
    if (metric === "volume") {
      const cfg = LEGEND_CONFIG.volume.items;
      let color = cfg[0].color;
      for (let i = 0; i < cfg.length; i++) {
        if (value >= cfg[i].min && value < cfg[i].max) color = cfg[i].color;
        if (cfg[i].max === Infinity && value >= cfg[i].min) color = cfg[i].color;
      }
      const w = Math.max(1, Math.min(10, 1 + (value / 1200)));
      return { color, weight: w };
    }
    const items = LEGEND_CONFIG[metric].items;
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      if (value >= it.min && value < it.max) {
        return { color: it.color, weight: 3 };
      }
      if (it.max === Infinity && value >= it.min) {
        return { color: it.color, weight: 3 };
      }
    }
    return { color: "#888888", weight: 2 };
  }

  function styleForLink(linkId, dataSource) {
    const src = dataSource === "baseline" ? baselineByLink : planByLink;
    const v = getMetricValue(src[linkId], currentMetric);
    return styleForValue(v, currentMetric);
  }

  function formatRoadName(link) {
    if (!link) return "路段";
    return `路段 ${link.link_id}（节点 ${link.from_node} → ${link.to_node}）`;
  }

  function formatMetricDisplay(value, metric) {
    if (value == null || isNaN(value)) return "—";
    if (metric === "delay") return `${value.toFixed(2)}%`;
    if (metric === "volume") return value.toFixed(0);
    return value.toFixed(2);
  }

  function renderLegend(containerId) {
    const el = document.getElementById(containerId);
    if (!el) return;
    const cfg = LEGEND_CONFIG[currentMetric];
    el.innerHTML =
      `<h4>${cfg.title}</h4>` +
      cfg.items
        .map(
          (it) =>
            `<div class="legend-row"><span class="legend-swatch" style="background:${it.color}"></span><span>${it.label}</span></div>`
        )
        .join("");
  }

  function updateAllLegends() {
    if (viewMode === "compare") {
      renderLegend("legendBaseline");
    } else {
      renderLegend("legendSingle");
    }
  }

  function getLatLngForLink(linkId) {
    const link = baseLinks.find((l) => l.link_id === linkId);
    if (!link || !link.coords.length) return null;
    const mid = Math.floor(link.coords.length / 2);
    const p = link.coords[mid];
    return L.latLng(p[1], p[0]);
  }

  function buildPopupHtml(linkId, side) {
    const link = baseLinks.find((l) => l.link_id === linkId);
    const base = baselineByLink[linkId];
    const plan = planByLink[linkId];
    const label = METRIC_LABELS[currentMetric];
    const before = formatMetricDisplay(getMetricValue(base, currentMetric), currentMetric);
    const after = formatMetricDisplay(getMetricValue(plan, currentMetric), currentMetric);
    let body = "";
    if (side === "baseline") {
      body = `<div>基准 ${label}：${before}</div>`;
    } else {
      body = `<div>实施前 ${label}：${before}</div><div>实施后 ${label}：${after}</div>`;
    }
    return `<div class="popup-title">${formatRoadName(link)}</div>${body}`;
  }

  function openPopupForLink(map, linkId, latLng, side) {
    if (!map) return;
    lastPopupLinkId = linkId;
    lastPopupSide = side;
    L.popup({
      className: "link-result-popup",
      maxWidth: 320,
      zIndexOffset: 2500
    })
      .setLatLng(latLng)
      .setContent(buildPopupHtml(linkId, side))
      .openOn(map);
  }

  function refreshPopupIfOpen() {
    if (lastPopupLinkId == null) return;
    const map =
      lastPopupSide === "baseline"
        ? mapBaseline
        : viewMode === "compare"
          ? mapPlan
          : mapPlan;
    if (!map) return;
    const ll = getLatLngForLink(lastPopupLinkId);
    if (ll) openPopupForLink(map, lastPopupLinkId, ll, lastPopupSide);
  }

  function applyStylesToMap(polylineMap, dataSource) {
    Object.keys(polylineMap).forEach((id) => {
      const pl = polylineMap[id];
      const s = styleForLink(parseInt(id, 10), dataSource);
      pl.setStyle({ color: s.color, weight: s.weight });
    });
  }

  function refreshMapStyles() {
    applyStylesToMap(polylinePlan, "plan");
    if (viewMode === "compare" && polylineBaseline) {
      applyStylesToMap(polylineBaseline, "baseline");
    }
    updateAllLegends();
    refreshPopupIfOpen();
  }

  function drawLinksOnLayer(linkLayer, polylineMap, dataSource, map, side) {
    return new Promise((resolve) => {
      let index = 0;
      const total = baseLinks.length;
      function batch() {
        const end = Math.min(index + BATCH_SIZE, total);
        for (; index < end; index++) {
          const link = baseLinks[index];
          const latLngs = link.coords.map((p) => [p[1], p[0]]);
          const style = styleForLink(link.link_id, dataSource);
          const pl = L.polyline(latLngs, style);
          pl.linkId = link.link_id;
          pl.on("click", (e) => {
            L.DomEvent.stopPropagation(e);
            const popupSide =
              side === "baseline" ? "baseline" : "plan";
            openPopupForLink(map, link.link_id, e.latlng, popupSide);
          });
          linkLayer.addLayer(pl);
          polylineMap[link.link_id] = pl;
        }
        if (index < total) requestAnimationFrame(batch);
        else resolve();
      }
      batch();
    });
  }

  function clearMeasureMarkers(layer) {
    if (layer) layer.clearLayers();
  }

  function renderMeasureMarkers(layer) {
    if (!layer) return;
    clearMeasureMarkers(layer);
    const measures = linkMeasures.filter((m) => m.simu_no === simuNo);
    measures.forEach((m) => {
      const latLng = getLatLngForLink(m.link_id);
      if (!latLng) {
        console.warn(`措施点 link_id=${m.link_id} 无几何，已跳过`);
        return;
      }
      let html = "";
      if (m.is_prohibited) html += '<span title="禁行">⛔</span>';
      else if (m.has_congestion_fee) html += '<span title="拥堵费">💰</span>';
      else return;
      if (m.is_prohibited && m.has_congestion_fee) {
        html = '<span title="禁行">⛔</span>';
      }
      const icon = L.divIcon({
        className: "measure-marker",
        html,
        iconSize: [24, 24],
        iconAnchor: [12, 12]
      });
      L.marker(latLng, { icon, interactive: false }).addTo(layer);
    });
  }

  function createMap(containerEl) {
    const map = L.map(containerEl, {
      crs: L.CRS.Simple,
      minZoom: -5,
      maxZoom: 10
    });
    const linkLayer = L.layerGroup().addTo(map);
    const markerLayer = L.layerGroup().addTo(map);
    return { map, linkLayer, markerLayer };
  }

  async function initSingleMap() {
    const el = document.getElementById("mapPlan");
    const { map, linkLayer, markerLayer } = createMap(el);
    mapPlan = map;
    layerPlan = linkLayer;
    markerPlan = markerLayer;
    polylinePlan = {};
    await drawLinksOnLayer(linkLayer, polylinePlan, "plan", map, "plan");
    renderMeasureMarkers(markerPlan);
    if (boundsLatLng) map.fitBounds(boundsLatLng);
    setTimeout(() => map.invalidateSize(), 100);
  }

  async function initCompareMaps() {
    const elBase = document.getElementById("mapBaseline");
    const elPlan = document.getElementById("mapPlanCompare");
    const base = createMap(elBase);
    const plan = createMap(elPlan);
    mapBaseline = base.map;
    mapPlan = plan.map;
    layerBaseline = base.linkLayer;
    layerPlan = plan.linkLayer;
    markerPlan = plan.markerLayer;
    markerBaseline = base.markerLayer;
    polylineBaseline = {};
    polylinePlan = {};
    await Promise.all([
      drawLinksOnLayer(layerBaseline, polylineBaseline, "baseline", mapBaseline, "baseline"),
      drawLinksOnLayer(layerPlan, polylinePlan, "plan", mapPlan, "plan")
    ]);
    renderMeasureMarkers(markerPlan);
    if (boundsLatLng) {
      mapBaseline.fitBounds(boundsLatLng);
      mapPlan.fitBounds(boundsLatLng);
    }
    setTimeout(() => {
      mapBaseline.invalidateSize();
      mapPlan.invalidateSize();
    }, 100);
  }

  function destroyMaps() {
    [mapPlan, mapBaseline].forEach((m) => {
      if (m) m.remove();
    });
    mapPlan = mapBaseline = null;
    layerPlan = layerBaseline = markerPlan = markerBaseline = null;
    polylinePlan = {};
    polylineBaseline = {};
  }

  async function setViewMode(mode) {
    viewMode = mode;
    const single = document.getElementById("viewSingle");
    const compare = document.getElementById("viewCompare");
    destroyMaps();
    if (mode === "compare") {
      single.hidden = true;
      compare.hidden = false;
      await initCompareMaps();
    } else {
      single.hidden = false;
      compare.hidden = true;
      await initSingleMap();
    }
    refreshMapStyles();
  }

  function bindToolbar() {
    document.querySelectorAll(".metric-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.querySelectorAll(".metric-btn").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        currentMetric = btn.getAttribute("data-metric");
        refreshMapStyles();
      });
    });
    document.getElementById("chkCompare").addEventListener("change", (e) => {
      setViewMode(e.target.checked ? "compare" : "single").catch((err) => {
        console.error(err);
        alert(err.message);
      });
    });
  }

  function getSimuNoFromUrl() {
    const params = new URLSearchParams(global.location.search);
    const raw = params.get("simu_no");
    if (!raw) {
      console.info("未指定 simu_no，默认使用 1");
      return 1;
    }
    const n = parseInt(raw, 10);
    return isNaN(n) ? 1 : n;
  }

  async function loadPlan(simu) {
    const rows = await loadCSV(PLANS_CSV);
    const plan = rows.find((r) => parseInt(r.simu_no, 10) === simu);
    if (!plan) return null;
    return {
      simu_no: simu,
      name: plan.name || `方案 ${simu}`,
      result_file: plan.result_file || `link_results_${simu}.csv`
    };
  }

  async function bootstrap() {
    if (global.location.protocol === "file:") {
      throw new Error("请使用 python -m http.server 启动后访问，勿用 file://");
    }
    simuNo = getSimuNoFromUrl();
    planMeta = await loadPlan(simuNo);
    if (!planMeta) {
      document.getElementById("loadingBox").hidden = true;
      const box = document.getElementById("alertBox");
      box.hidden = false;
      box.textContent = `未找到方案 simu_no=${simuNo}，请检查 data/plans.csv`;
      return;
    }

    document.getElementById("pageTitle").textContent = "预测结果";
    document.getElementById("pageSubtitle").textContent =
      `${planMeta.name}（simu_no=${simuNo}）`;

    const [linkRows, baseRows, planRows, measureRows] = await Promise.all([
      loadCSV(BASE_LINK_CSV),
      loadCSV(BASELINE_CSV),
      loadCSV(`data/${planMeta.result_file}`),
      loadCSV(MEASURES_CSV).catch(() => [])
    ]);

    baseLinks = linkRows
      .map((row) => ({
        link_id: parseInt(row.link_id, 10),
        from_node: parseInt(row.from_node, 10),
        to_node: parseInt(row.to_node, 10),
        coords: parseWKT(row.wkt_geom || "")
      }))
      .filter((l) => l.coords.length >= 2 && !isNaN(l.link_id));

    baselineByLink = aggregateResults(baseRows);
    planByLink = aggregateResults(planRows);

    linkMeasures = measureRows
      .filter((r) => r.simu_no && r.link_id)
      .map((r) => ({
        simu_no: parseInt(r.simu_no, 10),
        link_id: parseInt(r.link_id, 10),
        is_prohibited: r.is_prohibited === "1" || r.is_prohibited === 1,
        prohibited_lanes: r.prohibited_lanes || "",
        has_congestion_fee: r.has_congestion_fee === "1" || r.has_congestion_fee === 1,
        fee_amount: r.fee_amount || ""
      }));

    const allCoords = baseLinks.flatMap((l) => l.coords.map((p) => [p[1], p[0]]));
    boundsLatLng = L.latLngBounds(allCoords);

    document.getElementById("loadingBox").hidden = true;
    document.getElementById("toolbar").hidden = false;
    document.getElementById("mapStage").hidden = false;

    bindToolbar();
    await setViewMode("single");
  }

  global.MapResults = { bootstrap };
})(window);
