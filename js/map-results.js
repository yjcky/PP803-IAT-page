/**
 * 预测结果地图页 — index.html
 */
(function (global) {
  const BASE_LINK_CSV = "data/base_link_info.csv";
  const BASELINE_CSV = "data/link_results_0.csv";
  const PLANS_CSV = "data/plans.csv";
  const MEASURES_CSV = "data/link_measures.csv";
  const INCIDENT_SPEED_CSV = "data/incident_speed_series.csv";
  const STORAGE_KEY = "pp803-plans-v1";
  const FALLBACK_RESULT_CSV = "link_results_1.csv";
  const BATCH_SIZE = 400;
  /** 结果 CSV/脚本版本，变更后递增以绕过浏览器缓存 */
  const DATA_CACHE_VERSION = "20260530";
  const SLOTS_PER_DAY = 96;
  const SLOT_SECONDS = 900;
  const DEFAULT_SLOT = 32;
  /** Page3 方案合成：事件后泊松扰动 × 路段权重 × hop 衰减 */
  const PLAN_POISSON_BASE = 0.12;
  const PLAN_PERTURB_SCALE = 0.05;
  const PLAN_HOP_DELAY_SLOTS = 1;
  const PLAN_DECAY_RADIUS = 5;
  const PLAN_DECAY_MAX_HOPS = 8;
  const ROAD_WEIGHT = { main: 3, secondary: 2, branch: 1 };
  const SIMU15_DEFAULT_EVENT_LINKS = [11086, 392];
  const SIMU15_DEFAULT_EVENT_SLOT = 30;
  const SCHEME_INDEX_EPS = 0.01;
  const SCHEME_INDEX_DEFAULT_T0 = "07:30";

  const METRIC_LABELS = {
    volume: "流量",
    speed: "速度",
    delay: "延误"
  };

  const DELTA_NEAR_ZERO = {
    speed: 0.05,
    delay: 0.1,
    volume: 1
  };

  /** 扰动模式固定分档：Δ≈0 为绿，越堵/越慢越红 */
  const DELTA_LEGEND_FIXED = {
    speed: { cuts: [-0.8, -0.4, -0.05, 0.05], reverse: true },
    volume: { cuts: [-800, -400, -50, 50], reverse: true },
    delay: { cuts: [5, 15, 30, 60], reverse: false }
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
    delay: {
      title: "延误 (s)",
      items: [
        { label: "<30s", color: "#00aa00", min: -Infinity, max: 30 },
        { label: "30–60s", color: "#cccc00", min: 30, max: 60 },
        { label: "60–120s", color: "#ff8800", min: 60, max: 120 },
        { label: "≥120s", color: "#cc0000", min: 120, max: Infinity }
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

  function chartAxisStyle() {
    const tick = { color: "#64748b", font: { size: 11 } };
    const grid = { color: "rgba(148, 163, 184, 0.22)", drawBorder: false };
    const title = { color: "#475569", font: { size: 12, weight: "500" } };
    return { tick, grid, title };
  }

  function chartLegendStyle() {
    return {
      position: "top",
      labels: {
        boxWidth: 14,
        boxHeight: 2,
        padding: 16,
        font: { size: 12 },
        color: "#64748b",
        usePointStyle: true,
        pointStyle: "line"
      }
    };
  }

  let simuNo = 1;
  let planMeta = null;
  let baseLinks = [];
  let baselineByLink = {};
  let planByLink = {};
  let linkMeasures = [];
  let currentMetric = "speed";
  let disturbanceMode = false;
  let baselineRowsAll = [];
  let baselineRowsBySlot = null;
  let perturbCtx = null;
  let baselineMetricsBySlot = [];
  let planMetricsBySlot = [];
  let sortedTimeints = [];
  let currentSlot = DEFAULT_SLOT;
  let timeSeriesChart = null;
  let selectedChartLinkId = null;
  let selectedIncidentLinkId = null;
  let incidentPropagationChart = null;
  let incidentSpeedIndex = null;
  let nodeToLinks = null;
  let planEventTime = "08:00";
  let planEventTimeIsDefault = false;
  let incidentSelectBound = false;
  let chartScrubberBound = false;
  let mapSlotRefreshRaf = 0;
  let chartScrubDragging = false;
  let linkDrawGeneration = 0;
  let mapPaintFrame = null;
  let incidentShadeEndMin = 60;
  let incidentWindowMin = -60;
  let incidentWindowMax = 120;
  let slotCacheBaseline = {};
  let slotCachePlan = {};
  /** 当前时刻/指标下的动态图例区间（着色与左下角图例共用） */
  let activeLegendItems = LEGEND_CONFIG.speed.items;
  let activeLegendItemsPlan = LEGEND_CONFIG.speed.items;
  let activeLegendItemsBaseline = LEGEND_CONFIG.speed.items;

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
  let mapSyncLock = false;
  let evalBbox = null;
  let displayLinkIdSet = null;
  let evalBboxLayerPlan = null;
  let evalBboxLayerBaseline = null;
  let schemeIndexCacheKey = null;
  let schemeIndexData = null;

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
    const sep = url.includes("?") ? "&" : "?";
    const resp = await global.fetch(`${url}${sep}v=${DATA_CACHE_VERSION}`);
    if (!resp.ok) throw new Error(`无法加载 ${url}（HTTP ${resp.status}）`);
    return parseCSV(await resp.text());
  }

  function getRowField(row, name) {
    if (!row) return "";
    if (row[name] != null && row[name] !== "") return row[name];
    const lower = name.toLowerCase();
    const key = Object.keys(row).find((k) => k.trim().toLowerCase() === lower);
    return key ? row[key] : "";
  }

  function validateResultsRows(rows, label) {
    if (!rows.length) throw new Error(`${label} 为空`);
    const tints = new Set();
    rows.forEach((row) => {
      const t = normTimeint(getRowField(row, "TIMEINT"));
      if (t) tints.add(t);
    });
    if (tints.size < SLOTS_PER_DAY) {
      throw new Error(
        `${label} 仅含 ${tints.size} 个 TIMEINT，需要 ${SLOTS_PER_DAY} 步（15min）数据。` +
          "请运行 python3 scripts/gen_link_results_timeseries.py --baseline --force 后强制刷新页面（Ctrl+F5）。"
      );
    }
  }

  function getLinkMetrics(byLink, linkId) {
    if (!byLink) return null;
    return byLink[linkId] != null ? byLink[linkId] : byLink[String(linkId)];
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

  function parseMeasureBool(val) {
    return val === true || val === 1 || val === "1" || val === "true";
  }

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

  function isLinkInEvalArea(linkId) {
    return !displayLinkIdSet || displayLinkIdSet.has(linkId);
  }

  function getEvalBboxFromUrl() {
    const raw = new URLSearchParams(global.location.search).get("eval_bbox");
    if (!raw) return null;
    const parts = raw.split(",").map((v) => parseFloat(v.trim()));
    if (parts.length !== 4 || parts.some((n) => isNaN(n))) return null;
    return { xmin: parts[0], ymin: parts[1], xmax: parts[2], ymax: parts[3] };
  }

  function evalBboxLatLngBounds() {
    if (!evalBbox) return null;
    return L.latLngBounds(
      [evalBbox.ymin, evalBbox.xmin],
      [evalBbox.ymax, evalBbox.xmax]
    );
  }

  function renderEvalBboxOverlay(layer) {
    if (!layer) return;
    layer.clearLayers();
    if (!evalBbox) return;
    const bounds = evalBboxLatLngBounds();
    if (!bounds) return;
    L.rectangle(bounds, {
      color: "#1890ff",
      weight: 2,
      dashArray: "7 5",
      fillColor: "#1890ff",
      fillOpacity: 0.07,
      interactive: false
    }).addTo(layer);
  }

  function normalizeMeasureRow(row) {
    let prohibited_lanes = String(
      row.prohibited_lanes || row.prohibited_lane_count || row.closed_lanes || ""
    ).trim();
    if (!prohibited_lanes && parseMeasureBool(row.is_prohibited)) {
      prohibited_lanes = String(row.prohibited_lane_count || row.closed_lanes || "").trim();
    }
    let fee_amount = "";
    if (row.fee_amount !== "" && row.fee_amount != null && !isNaN(Number(row.fee_amount))) {
      fee_amount = row.fee_amount;
    } else if (parseMeasureBool(row.has_congestion_fee) && row.fee_amount !== "" && row.fee_amount != null) {
      fee_amount = row.fee_amount;
    }
    const isProhibited = prohibited_lanes !== "";
    const hasFee = fee_amount !== "";
    let duration = "";
    if (row.duration !== "" && row.duration != null) {
      const d = parseInt(row.duration, 10);
      if (!isNaN(d) && d >= 1) duration = d;
    }
    return {
      simu_no: parseInt(row.simu_no, 10),
      link_id: parseInt(row.link_id, 10),
      prohibited_lanes: isProhibited ? prohibited_lanes : "",
      is_prohibited: isProhibited,
      has_congestion_fee: hasFee,
      fee_amount: hasFee ? fee_amount : "",
      start_time: row.start_time || "",
      duration,
      RESULT_FILE: (row.RESULT_FILE || row.result_file || "").trim()
    };
  }

  function segmentLength(segId) {
    const parts = String(segId).split("-");
    const last = parseFloat(parts[parts.length - 1]);
    return !isNaN(last) && last > 0 ? last : 1;
  }

  function slotToTimeint(slot) {
    const start = slot * SLOT_SECONDS;
    return `${start}-${start + SLOT_SECONDS}`;
  }

  function slotFromTimeint(timeint) {
    const m = String(timeint).match(/^(\d+)-/);
    if (!m) return 0;
    return Math.min(SLOTS_PER_DAY - 1, Math.max(0, Math.floor(parseInt(m[1], 10) / SLOT_SECONDS)));
  }

  /** @deprecated use slotToTimeint */
  function timeintFromHour(h) {
    return slotToTimeint(Math.min(SLOTS_PER_DAY - 1, Math.max(0, h * 4)));
  }

  function hourFromTimeint(timeint) {
    return slotFromTimeint(timeint);
  }

  function formatSlotLabel(slot) {
    const h = Math.floor(slot / 4);
    const m = (slot % 4) * 15;
    return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
  }

  function formatHourLabel(h) {
    return formatSlotLabel(h);
  }

  function parseSortedTimeints(rows) {
    const set = new Set();
    rows.forEach((row) => {
      const t = normTimeint(getRowField(row, "TIMEINT"));
      if (t) set.add(t);
    });
    return Array.from(set).sort((a, b) => slotFromTimeint(a) - slotFromTimeint(b));
  }

  function normTimeint(t) {
    return String(t == null ? "" : t).trim();
  }

  function getCurrentTimeint() {
    if (sortedTimeints.length === 0) return null;
    const want = slotToTimeint(currentSlot);
    const normalized = sortedTimeints.map(normTimeint);
    if (normalized.includes(want)) return want;
    return normalized[currentSlot] || normalized[0];
  }

  function aggregateRows(rows) {
    const byLink = {};
    rows.forEach((row) => {
      const linkId = parseInt(getRowField(row, "LINK_ID"), 10);
      if (isNaN(linkId)) return;
      const len = segmentLength(getRowField(row, "LINKEVALSEGMENT"));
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
      const vol = parseNum(getRowField(row, "VOLUME(ALL)"));
      const den = parseNum(getRowField(row, "DENSITY(ALL)"));
      const spd = parseNum(getRowField(row, "SPEED(ALL)"));
      const del = parseDelay(getRowField(row, "DELAYREL(ALL)"));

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
      const linkId = parseInt(id, 10);
      const a = byLink[id];
      const w = a.weight || 1;
      out[linkId] = {
        volume: a.hasVolume ? a.volume : null,
        density: a.hasDensity ? a.densitySum / w : null,
        speed: a.hasSpeed ? a.speedSum / w : null,
        delay: a.hasDelay ? a.delaySum / w : null
      };
    });
    return out;
  }

  function aggregateResults(rows, timeintFilter) {
    const tint = timeintFilter ? normTimeint(timeintFilter) : null;
    if (!tint) return aggregateRows(rows);
    const filtered = [];
    rows.forEach((row) => {
      if (normTimeint(getRowField(row, "TIMEINT")) === tint) filtered.push(row);
    });
    return aggregateRows(filtered);
  }

  function indexRowsBySlot(rows) {
    const bySlot = Array.from({ length: SLOTS_PER_DAY }, () => []);
    rows.forEach((row) => {
      const slot = slotFromTimeint(getRowField(row, "TIMEINT"));
      if (slot >= 0 && slot < SLOTS_PER_DAY) bySlot[slot].push(row);
    });
    return bySlot;
  }

  function buildLinkAdjacency(links) {
    const nodeToLinks = new Map();
    links.forEach((l) => {
      [l.from_node, l.to_node].forEach((node) => {
        if (!nodeToLinks.has(node)) nodeToLinks.set(node, new Set());
        nodeToLinks.get(node).add(l.link_id);
      });
    });
    const adj = new Map();
    links.forEach((l) => {
      const neighbors = new Set();
      [l.from_node, l.to_node].forEach((node) => {
        const ids = nodeToLinks.get(node);
        if (ids) ids.forEach((id) => { if (id !== l.link_id) neighbors.add(id); });
      });
      adj.set(l.link_id, neighbors);
    });
    return adj;
  }

  function multiSourceHopDist(sourceIds, adj, maxHops) {
    const dist = new Map();
    const q = [];
    sourceIds.forEach((id) => {
      const n = parseInt(id, 10);
      if (isNaN(n)) return;
      if (dist.has(n)) return;
      dist.set(n, 0);
      q.push(n);
    });
    let qi = 0;
    while (qi < q.length) {
      const u = q[qi++];
      const d = dist.get(u);
      if (d >= maxHops) continue;
      const neighbors = adj.get(u);
      if (!neighbors) continue;
      neighbors.forEach((v) => {
        if (!dist.has(v)) {
          dist.set(v, d + 1);
          q.push(v);
        }
      });
    }
    return dist;
  }

  function decayHopWeight(hop, radius) {
    if (hop == null || hop < 0) return 0;
    if (hop === 0) return 1;
    return Math.max(0, 1 - (hop / radius) ** 1.2);
  }

  function linkRoadWeight(level) {
    const lv = parseInt(level, 10);
    if (lv === 1) return ROAD_WEIGHT.main;
    if (lv === 2) return ROAD_WEIGHT.secondary;
    return ROAD_WEIGHT.branch;
  }

  function seededUniform01(linkId, slot, salt) {
    let h = (simuNo * 997 + linkId * 7919 + slot * 104729 + salt * 13) >>> 0;
    h = ((h % 1000000) + 1000000) % 1000000;
    return (h + 1) / 1000001;
  }

  /** 可复现 Poisson(λ)，Knuth 算法 */
  function seededPoisson(lambda, linkId, slot) {
    if (lambda <= 1e-9) return 0;
    const L = Math.exp(-lambda);
    let k = 0;
    let p = 1;
    let salt = 1;
    while (p > L) {
      k += 1;
      p *= seededUniform01(linkId, slot, salt++);
      if (salt > 64) break;
    }
    return k - 1;
  }

  /** 泊松偏离量 → 非负扰动幅度（约 5% 量级） */
  function poissonPerturbMagnitude(linkId, slot, roadWeight, hopWeight) {
    const lambda = PLAN_POISSON_BASE * roadWeight * hopWeight;
    if (lambda <= 1e-9) return 0;
    const k = seededPoisson(lambda, linkId, slot);
    return Math.abs((k - lambda) / (lambda + 1)) * PLAN_PERTURB_SCALE;
  }

  /** 事故持续时长（分钟）→ 恢复步数（15min/slot，至少 4 步） */
  function resolveEventRecoverySlots(measures) {
    let maxMin = 60;
    measures.forEach((m) => {
      if (!m.is_prohibited || !m.duration) return;
      const d = parseInt(m.duration, 10);
      if (!isNaN(d) && d >= 1) maxMin = Math.max(maxMin, d);
    });
    return Math.max(4, Math.round(maxMin / 15));
  }

  /** 离事故越远，扰动生效越晚（每 hop 延迟 N 个 15min 步） */
  function perturbDelaySlots(hop) {
    if (hop == null || hop < 0) return SLOTS_PER_DAY;
    return hop * PLAN_HOP_DELAY_SLOTS;
  }

  /** 事故发生后扰动最大（有效事件 slot 处为 1），随时间指数衰减 */
  function perturbTimeWeight(slot, effectiveEventSlot, recoverySlots) {
    const slotsSince = slot - effectiveEventSlot;
    if (slotsSince < 0) return 0;
    return Math.exp(-slotsSince / recoverySlots);
  }

  function resolvePlanEventSlot(measures, meta) {
    const prohibited = measures.filter((m) => m.is_prohibited && m.start_time);
    if (prohibited.length) {
      return Math.min(...prohibited.map((m) => parseTimeToSlot(m.start_time)));
    }
    if (meta && meta.event_time) return parseTimeToSlot(meta.event_time);
    return SIMU15_DEFAULT_EVENT_SLOT;
  }

  function resolvePerturbSourceLinks(measures) {
    const prohibited = measures
      .filter((m) => m.is_prohibited)
      .map((m) => m.link_id);
    if (prohibited.length) return prohibited;
    const toll = measures.filter((m) => m.has_congestion_fee).map((m) => m.link_id);
    if (toll.length) return toll;
    return SIMU15_DEFAULT_EVENT_LINKS.slice();
  }

  function cloneLinkMetrics(metrics) {
    if (!metrics) return metrics;
    return {
      volume: metrics.volume,
      density: metrics.density,
      speed: metrics.speed,
      delay: metrics.delay
    };
  }

  function buildPerturbContext(measures, meta, links) {
    const adj = buildLinkAdjacency(links);
    const sourceLinks = resolvePerturbSourceLinks(measures);
    const eventSlot = resolvePlanEventSlot(measures, meta);
    const recoverySlots = resolveEventRecoverySlots(measures);
    const hopDist = multiSourceHopDist(sourceLinks, adj, PLAN_DECAY_MAX_HOPS);

    const hopWeightByLink = new Map();
    const hopDistByLink = new Map();
    const roadWeightByLink = new Map();
    links.forEach((l) => {
      const hop = hopDist.get(l.link_id);
      hopDistByLink.set(l.link_id, hop);
      hopWeightByLink.set(l.link_id, decayHopWeight(hop, PLAN_DECAY_RADIUS));
      roadWeightByLink.set(l.link_id, linkRoadWeight(l.LEVEL));
    });

    return { eventSlot, recoverySlots, hopDistByLink, hopWeightByLink, roadWeightByLink };
  }

  function applyPerturbToLinkMetrics(metrics, linkId, slot, ctx) {
    if (!metrics || !ctx) return cloneLinkMetrics(metrics);
    const hopW = ctx.hopWeightByLink.get(linkId) || 0;
    if (hopW <= 0) return cloneLinkMetrics(metrics);

    const hop = ctx.hopDistByLink.get(linkId);
    const effectiveEventSlot = ctx.eventSlot + perturbDelaySlots(hop);
    if (slot < effectiveEventSlot) return cloneLinkMetrics(metrics);

    const roadW = ctx.roadWeightByLink.get(linkId) || ROAD_WEIGHT.branch;
    const baseMag = poissonPerturbMagnitude(linkId, slot, roadW, hopW);
    const timeW = perturbTimeWeight(slot, effectiveEventSlot, ctx.recoverySlots);
    const mag = baseMag * timeW;
    if (mag < 1e-6) return cloneLinkMetrics(metrics);

    const out = {
      volume: metrics.volume,
      density: metrics.density,
      speed: metrics.speed,
      delay: metrics.delay
    };
    if (out.volume != null && out.volume > 0) out.volume = Math.max(0, out.volume * (1 - mag));
    if (out.speed != null && out.speed > 0) out.speed = Math.max(5, out.speed * (1 - mag));
    if (out.density != null && out.density > 0) out.density = Math.max(0, out.density * (1 + mag));
    if (out.delay != null && out.delay > 0) out.delay = Math.max(0.1, out.delay * (1 + mag));
    return out;
  }

  function cloneMetricsMap(byLink) {
    const out = {};
    Object.keys(byLink || {}).forEach((id) => {
      out[id] = cloneLinkMetrics(byLink[id]);
    });
    return out;
  }

  function buildPlanMetricsForSlot(slot, baselineMetrics, ctx) {
    const out = {};
    Object.keys(baselineMetrics).forEach((id) => {
      const linkId = parseInt(id, 10);
      if (!ctx) {
        out[linkId] = cloneLinkMetrics(baselineMetrics[id]);
        return;
      }
      out[linkId] = applyPerturbToLinkMetrics(baselineMetrics[linkId], linkId, slot, ctx);
    });
    return out;
  }

  function ensureSlotMetrics(slot) {
    if (!baselineRowsBySlot) return;
    if (!baselineMetricsBySlot[slot]) {
      baselineMetricsBySlot[slot] = aggregateRows(baselineRowsBySlot[slot]);
    }
    if (!planMetricsBySlot[slot]) {
      planMetricsBySlot[slot] = buildPlanMetricsForSlot(
        slot,
        baselineMetricsBySlot[slot],
        perturbCtx
      );
    }
  }

  async function precomputeAllSlotsAsync(prioritySlot) {
    const order = [];
    if (prioritySlot != null) order.push(prioritySlot);
    for (let s = 0; s < SLOTS_PER_DAY; s++) {
      if (s !== prioritySlot) order.push(s);
    }
    for (let i = 0; i < order.length; i++) {
      ensureSlotMetrics(order[i]);
      if (i % 8 === 7) await new Promise((r) => setTimeout(r, 0));
    }
  }

  function rebuildLinkMetrics() {
    ensureSlotMetrics(currentSlot);
    baselineByLink = cloneMetricsMap(baselineMetricsBySlot[currentSlot]);
    planByLink = cloneMetricsMap(planMetricsBySlot[currentSlot]);
    if (Object.keys(planByLink).length === 0 && baselineRowsAll.length > 0) {
      console.error(
        "当前时刻无匹配结果行",
        getCurrentTimeint(),
        "slot",
        currentSlot,
        "样例 TIMEINT",
        getRowField(baselineRowsAll[0], "TIMEINT")
      );
    }
  }

  function buildSlotSeriesForLink(linkId, source) {
    const bySlot = source === "baseline" ? baselineMetricsBySlot : planMetricsBySlot;
    const series = { volume: [], speed: [], delay: [] };
    for (let slot = 0; slot < SLOTS_PER_DAY; slot++) {
      ensureSlotMetrics(slot);
      const m = bySlot[slot] && bySlot[slot][linkId];
      series.volume.push(m && m.volume != null ? m.volume : null);
      series.speed.push(m && m.speed != null ? m.speed : null);
      series.delay.push(m && m.delay != null ? m.delay : null);
    }
    return series;
  }

  function buildHourlySeriesForLink(linkId, rows) {
    return buildSlotSeriesForLink(linkId, rows);
  }

  function getSlotSeries(linkId, source) {
    const cache = source === "baseline" ? slotCacheBaseline : slotCachePlan;
    if (!cache[linkId]) cache[linkId] = buildSlotSeriesForLink(linkId, source);
    return cache[linkId];
  }

  function getHourlySeries(linkId, source) {
    return getSlotSeries(linkId, source);
  }

  function updateSlotUi() {
    /* 时刻由路段时序图 scrubber / 点击驱动，无工具栏滑块 */
  }

  function updateHourUi() {
    updateSlotUi();
  }

  function slotAtChartPixel(chart, x) {
    const scale = chart.scales.x;
    if (!scale) return currentSlot;
    const v = scale.getValueForPixel(x);
    if (typeof v === "number" && !isNaN(v)) {
      return Math.min(SLOTS_PER_DAY - 1, Math.max(0, Math.round(v)));
    }
    const s = String(v);
    const labels = chart.data.labels || [];
    const idx = labels.indexOf(s);
    if (idx >= 0) return idx;
    const hm = s.match(/^(\d{1,2}):(\d{2})$/);
    if (hm) {
      const slot = parseInt(hm[1], 10) * 4 + Math.round(parseInt(hm[2], 10) / 15);
      return Math.min(SLOTS_PER_DAY - 1, Math.max(0, slot));
    }
    return currentSlot;
  }

  function hourAtChartPixel(chart, x) {
    return slotAtChartPixel(chart, x);
  }

  function updateChartHourHighlight() {
    if (!timeSeriesChart) return;
    const idx = currentSlot;
    timeSeriesChart.data.datasets.forEach((ds) => {
      ds.pointRadius = (ds.data || []).map((_, i) => (i === idx ? 5 : 0));
    });
    timeSeriesChart.update("none");
  }

  function positionChartScrubber() {
    const scrubber = document.getElementById("chartTimeScrubber");
    const wrap = document.querySelector(".time-series-chart-wrap");
    if (!scrubber || !wrap) return;

    if (!timeSeriesChart || selectedChartLinkId == null) {
      scrubber.hidden = true;
      scrubber.setAttribute("aria-hidden", "true");
      return;
    }

    const chart = timeSeriesChart;
    const scaleX = chart.scales.x;
    if (!scaleX || !chart.chartArea) return;

    const canvas = chart.canvas;
    const wrapRect = wrap.getBoundingClientRect();
    const canvasRect = canvas.getBoundingClientRect();
    const x = scaleX.getPixelForValue(formatSlotLabel(currentSlot));
    const left = x + (canvasRect.left - wrapRect.left);

    scrubber.style.left = `${left}px`;
    scrubber.style.top = `${chart.chartArea.top}px`;
    scrubber.style.bottom = `${canvas.height - chart.chartArea.bottom}px`;
    scrubber.hidden = false;
    scrubber.setAttribute("aria-hidden", "false");

    const labelEl = scrubber.querySelector(".chart-time-scrubber__label");
    if (labelEl) labelEl.textContent = formatSlotLabel(currentSlot);
  }

  function flushMapForCurrentSlot() {
    if (mapSlotRefreshRaf) {
      cancelAnimationFrame(mapSlotRefreshRaf);
      mapSlotRefreshRaf = 0;
    }
    paintMapForCurrentSlot();
  }

  function scheduleMapSlotRefresh() {
    if (mapSlotRefreshRaf) cancelAnimationFrame(mapSlotRefreshRaf);
    mapSlotRefreshRaf = requestAnimationFrame(() => {
      mapSlotRefreshRaf = 0;
      paintMapForCurrentSlot();
    });
  }

  function applySlotFromClientX(clientX) {
    if (!timeSeriesChart) return;
    const canvas = timeSeriesChart.canvas;
    const rect = canvas.getBoundingClientRect();
    const x = clientX - rect.left;
    const inX =
      x >= timeSeriesChart.chartArea.left &&
      x <= timeSeriesChart.chartArea.right;
    const clampedX = Math.max(
      timeSeriesChart.chartArea.left,
      Math.min(timeSeriesChart.chartArea.right, x)
    );
    setCurrentSlot(slotAtChartPixel(timeSeriesChart, inX ? x : clampedX), {
      chartOnly: true,
      scrubbing: chartScrubDragging
    });
  }

  function bindChartScrubberDrag() {
    if (chartScrubberBound) return;
    const scrubber = document.getElementById("chartTimeScrubber");
    const handle = scrubber && scrubber.querySelector(".chart-time-scrubber__handle");
    const wrap = document.querySelector(".time-series-chart-wrap");
    if (!handle || !wrap) return;
    chartScrubberBound = true;

    let dragging = false;

    const stopDrag = () => {
      if (!dragging) return;
      dragging = false;
      chartScrubDragging = false;
      wrap.classList.remove("is-scrubbing");
      flushMapForCurrentSlot();
    };

    const startDrag = (e) => {
      if (!timeSeriesChart) return;
      dragging = true;
      chartScrubDragging = true;
      wrap.classList.add("is-scrubbing");
      if (e.pointerId != null && handle.setPointerCapture) {
        handle.setPointerCapture(e.pointerId);
      }
      e.preventDefault();
    };

    handle.addEventListener("mousedown", startDrag);
    handle.addEventListener("pointerdown", startDrag);

    handle.addEventListener("keydown", (e) => {
      if (!timeSeriesChart) return;
      let ns = currentSlot;
      if (e.key === "ArrowLeft") ns = Math.max(0, currentSlot - 1);
      else if (e.key === "ArrowRight") ns = Math.min(SLOTS_PER_DAY - 1, currentSlot + 1);
      else return;
      e.preventDefault();
      setCurrentSlot(ns);
    });

    const moveDrag = (e) => {
      if (!dragging) return;
      applySlotFromClientX(e.clientX);
    };

    global.addEventListener("mousemove", moveDrag);
    global.addEventListener("pointermove", moveDrag);

    global.addEventListener("mouseup", stopDrag);
    global.addEventListener("pointerup", stopDrag);
    global.addEventListener("pointercancel", stopDrag);

    wrap.addEventListener("mousedown", (e) => {
      if (!timeSeriesChart || e.target === handle) return;
      const canvas = timeSeriesChart.canvas;
      const rect = canvas.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const lineX = timeSeriesChart.scales.x.getPixelForValue(
        formatSlotLabel(currentSlot)
      );
      if (Math.abs(x - lineX) > 14) return;
      dragging = true;
      chartScrubDragging = true;
      wrap.classList.add("is-scrubbing");
      applySlotFromClientX(e.clientX);
      e.preventDefault();
    });

    global.addEventListener(
      "resize",
      () => {
        positionChartScrubber();
        scheduleMapResize();
      },
      { passive: true }
    );
  }

  function setCurrentSlot(slot, options) {
    const opts = options || {};
    const ns = Math.min(SLOTS_PER_DAY - 1, Math.max(0, parseInt(slot, 10) || 0));
    const slotChanged = currentSlot !== ns;
    currentSlot = ns;
    updateSlotUi();
    if (slotChanged) {
      slotCacheBaseline = {};
      slotCachePlan = {};
      if (opts.scrubbing) {
        scheduleMapSlotRefresh();
      } else {
        flushMapForCurrentSlot();
      }
    }
    if (timeSeriesChart && selectedChartLinkId != null && opts.chartOnly) {
      updateChartHourHighlight();
      positionChartScrubber();
    } else {
      renderTimeSeriesChart();
    }
  }

  function setCurrentHour(h, options) {
    setCurrentSlot(h, options);
  }

  function getSlotFromUrl() {
    const params = new URLSearchParams(global.location.search);
    const rawSlot = params.get("slot");
    if (rawSlot != null && rawSlot !== "") {
      const n = parseInt(rawSlot, 10);
      if (!isNaN(n) && n >= 0 && n < SLOTS_PER_DAY) return n;
    }
    const rawHour = params.get("hour");
    if (rawHour != null && rawHour !== "") {
      const h = parseInt(rawHour, 10);
      if (!isNaN(h) && h >= 0 && h <= 23) return Math.min(SLOTS_PER_DAY - 1, h * 4);
    }
    return DEFAULT_SLOT;
  }

  function getHourFromUrl() {
    return getSlotFromUrl();
  }

  /** 释放 canvas 上已注册的 Chart.js 实例（避免「Canvas is already in use」） */
  function releaseCanvasChart(canvas) {
    if (!canvas || typeof Chart === "undefined") return;
    const existing = Chart.getChart(canvas);
    if (existing) {
      try {
        existing.destroy();
      } catch (e) {
        console.warn("releaseCanvasChart", e);
      }
    }
  }

  function destroyTimeSeriesChart() {
    const canvas = document.getElementById("timeSeriesChart");
    if (timeSeriesChart) {
      try {
        timeSeriesChart.destroy();
      } catch (e) {
        console.warn("destroyTimeSeriesChart", e);
      }
      timeSeriesChart = null;
    }
    releaseCanvasChart(canvas);
  }

  function destroyIncidentPropagationChart() {
    const canvas = document.getElementById("incidentPropagationChart");
    if (incidentPropagationChart) {
      try {
        incidentPropagationChart.destroy();
      } catch (e) {
        console.warn("destroyIncidentPropagationChart", e);
      }
      incidentPropagationChart = null;
    }
    releaseCanvasChart(canvas);
  }

  function renderTimeSeriesChart() {
    const panel = document.getElementById("timeSeriesPanel");
    const placeholder = panel && panel.querySelector(".time-series-placeholder");
    const wrap = panel && panel.querySelector(".time-series-chart-wrap");
    const titleEl = document.getElementById("timeSeriesTitle");
    const canvas = document.getElementById("timeSeriesChart");
    if (!panel || !canvas || typeof Chart === "undefined") return;

    if (selectedChartLinkId == null) {
      panel.classList.remove("has-chart");
      if (placeholder) placeholder.hidden = false;
      if (titleEl) titleEl.hidden = true;
      if (wrap) wrap.hidden = true;
      const scrubber = document.getElementById("chartTimeScrubber");
      if (scrubber) {
        scrubber.hidden = true;
        scrubber.setAttribute("aria-hidden", "true");
      }
      destroyTimeSeriesChart();
      return;
    }

    const link = baseLinks.find((l) => l.link_id === selectedChartLinkId);
    const labels = Array.from({ length: SLOTS_PER_DAY }, (_, i) => formatSlotLabel(i));
    const baseS = getHourlySeries(selectedChartLinkId, "baseline");
    const planS = getHourlySeries(selectedChartLinkId, "plan");

    panel.classList.add("has-chart");
    if (placeholder) placeholder.hidden = true;
    if (wrap) wrap.hidden = false;
    if (titleEl) {
      titleEl.textContent = formatRoadName(link);
      titleEl.hidden = false;
    }

    const metric = currentMetric;
    const metricLabel = METRIC_LABELS[metric];
    const baseArr = baseS ? baseS[metric] : [];
    const planArr = planS ? planS[metric] : [];
    const datasets = [];

    if (disturbanceMode) {
      const eps = DELTA_NEAR_ZERO[metric] != null ? DELTA_NEAR_ZERO[metric] : 0.01;
      const delta = planArr.map((v, i) => {
        const b = baseArr[i];
        if (v == null || b == null || isNaN(v) || isNaN(b)) return null;
        const d = v - b;
        return Math.abs(d) < eps ? 0 : d;
      });
      datasets.push({
        label: `${metricLabel}扰动 Δ`,
        data: delta,
        borderColor: "#1565c0",
        backgroundColor: "transparent",
        yAxisID: "yMain",
        tension: 0.25,
        pointRadius: 0
      });
    } else if (baseS && planS) {
      datasets.push(
        {
          label: `基准${metricLabel}`,
          data: baseArr,
          borderColor: "#78909c",
          borderDash: [4, 4],
          backgroundColor: "transparent",
          yAxisID: "yMain",
          tension: 0.25,
          pointRadius: 0
        },
        {
          label: `方案${metricLabel}`,
          data: planArr,
          borderColor: metric === "speed" ? "#c62828" : metric === "volume" ? "#6a1b9a" : "#ef6c00",
          backgroundColor: "transparent",
          yAxisID: "yMain",
          tension: 0.25,
          pointRadius: 0
        }
      );
    }

    const idx = currentSlot;
    datasets.forEach((ds) => {
      ds.pointRadius = (ds.data || []).map((_, i) => (i === idx ? 5 : 0));
      ds.pointHoverRadius = 6;
    });

    if (!datasets.length) {
      destroyTimeSeriesChart();
      return;
    }

    destroyTimeSeriesChart();
    const axis = chartAxisStyle();
    timeSeriesChart = new Chart(canvas, {
      type: "line",
      data: { labels, datasets },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: { duration: 200 },
        interaction: { mode: "index", intersect: false },
        plugins: {
          legend: chartLegendStyle()
        },
        scales: {
          x: {
            grid: axis.grid,
            ticks: { ...axis.tick, maxRotation: 0, autoSkip: true, maxTicksLimit: 12 },
            title: { display: true, text: "时刻（15min）", ...axis.title }
          },
          yMain: {
            type: "linear",
            position: "left",
            grid: axis.grid,
            ticks: axis.tick,
            title: {
              display: true,
              text: disturbanceMode ? `${metricLabel}扰动 Δ` : metricLabel,
              ...axis.title
            }
          }
        },
        onResize: () => positionChartScrubber()
      }
    });

    bindChartScrubberDrag();
    if (canvas) {
      canvas.onclick = (e) => {
        applySlotFromClientX(e.clientX);
      };
    }
    requestAnimationFrame(() => {
      positionChartScrubber();
      updateChartHourHighlight();
    });
  }

  function selectLinkForChart(linkId) {
    if (selectedChartLinkId !== linkId) {
      slotCacheBaseline = {};
      slotCachePlan = {};
    }
    selectedChartLinkId = linkId;
    renderTimeSeriesChart();
  }

  function scheduleMapResize() {
    const run = () => {
      if (mapPlan) mapPlan.invalidateSize();
      if (mapBaseline) mapBaseline.invalidateSize();
    };
    run();
    requestAnimationFrame(run);
    setTimeout(run, 150);
    setTimeout(run, 400);
  }

  function bindTimeToolbar() {
    /* 已移除工具栏时刻条 */
  }

  function getMetricValue(metrics, metric) {
    if (!metrics) return null;
    return metrics[metric];
  }

  function collectMetricValues(byLink, metric) {
    const values = [];
    Object.keys(byLink).forEach((id) => {
      const linkId = parseInt(id, 10);
      if (!isLinkInEvalArea(linkId)) return;
      const v = getMetricValue(getLinkMetrics(byLink, linkId), metric);
      if (v != null && !isNaN(v)) values.push(v);
    });
    return values;
  }

  function quantile(sorted, p) {
    if (!sorted.length) return 0;
    const idx = Math.min(
      sorted.length - 1,
      Math.max(0, Math.floor(p * (sorted.length - 1)))
    );
    return sorted[idx];
  }

  /** 按当前时刻路网数值分档，使 4–20 km/h 等演示数据也能随小时变色 */
  function computeDynamicLegendItems(byLink, metric) {
    const values = collectMetricValues(byLink, metric).sort((a, b) => a - b);
    if (!values.length) return LEGEND_CONFIG[metric].items;

    if (metric === "volume") {
      const b1 = quantile(values, 0.33);
      const b2 = quantile(values, 0.66);
      return [
        { label: `≤${b1.toFixed(0)}`, color: "#d8b4f8", min: -Infinity, max: b1 },
        { label: `${b1.toFixed(0)}–${b2.toFixed(0)}`, color: "#9b59d4", min: b1, max: b2 },
        { label: `>${b2.toFixed(0)}`, color: "#6a1b9a", min: b2, max: Infinity }
      ];
    }

    if (metric === "delay") {
      const b1 = quantile(values, 0.33);
      const b2 = quantile(values, 0.66);
      return [
        { label: `<${b1.toFixed(0)}s`, color: "#00aa00", min: -Infinity, max: b1 },
        {
          label: `${b1.toFixed(0)}–${b2.toFixed(0)}s`,
          color: "#cccc00",
          min: b1,
          max: b2
        },
        { label: `≥${b2.toFixed(0)}s`, color: "#cc0000", min: b2, max: Infinity }
      ];
    }

    if (metric === "speed") {
      const colors = ["#cc0000", "#ff8800", "#cccc00", "#88cc00", "#00aa00"];
      const spread = values[values.length - 1] - values[0];
      if (spread < 1e-9) {
        return [
          {
            label: values[0].toFixed(1),
            color: colors[2],
            min: -Infinity,
            max: Infinity
          }
        ];
      }
      const cuts = [0.1, 0.3, 0.5, 0.7, 0.9].map((p) => quantile(values, p));
      for (let i = 1; i < cuts.length; i++) {
        if (cuts[i] <= cuts[i - 1]) cuts[i] = cuts[i - 1] + spread * 0.05;
      }
      const items = [];
      for (let i = 0; i < 5; i++) {
        const min = i === 0 ? -Infinity : cuts[i - 1];
        const max = i === 4 ? Infinity : cuts[i];
        const label =
          i === 0
            ? `<${cuts[0].toFixed(1)}`
            : i === 4
              ? `≥${cuts[3].toFixed(1)}`
              : `${cuts[i - 1].toFixed(1)}–${cuts[i].toFixed(1)}`;
        items.push({ label, color: colors[i], min, max });
      }
      return items;
    }

    const colors = ["#00aa00", "#88cc00", "#cccc00", "#ff8800", "#cc0000"];
    const cuts = [0, 0.2, 0.4, 0.6, 0.8].map((p) => quantile(values, p));
    const top = values[values.length - 1];
    for (let i = 1; i < cuts.length; i++) {
      if (cuts[i] <= cuts[i - 1]) cuts[i] = cuts[i - 1] + 0.01;
    }
    if (top > cuts[4]) cuts[4] = top - 0.01;

    const items = [];
    for (let i = 0; i < 5; i++) {
      const min = cuts[i];
      const max = i < 4 ? cuts[i + 1] : Infinity;
      const label =
        i < 4
          ? `${min.toFixed(1)}–${cuts[i + 1].toFixed(1)}`
          : `≥${min.toFixed(1)}`;
      items.push({
        label,
        color: colors[i],
        min,
        max: i < 4 ? max : Infinity
      });
    }
    items[4].min = cuts[4];
    items[4].max = Infinity;
    items[4].label = `≥${cuts[4].toFixed(1)}`;
    return items;
  }

  function formatDeltaLegendLabel(metric, minDelta, maxDelta, isFirst, isLast) {
    const u = metric === "delay" ? "s" : "";
    const fmt = (v) => {
      if (!isFinite(v)) return "—";
      const n = metric === "delay" ? v.toFixed(1) : v.toFixed(2);
      return u ? `${n}${u}` : n;
    };
    if (isFirst) return `<${fmt(maxDelta)}`;
    if (isLast) return `≥${fmt(minDelta)}`;
    return `${fmt(minDelta)}–${fmt(maxDelta)}`;
  }

  function deltaLegendColors(metric) {
    const greenToRed = ["#00aa00", "#88cc00", "#cccc00", "#ff8800", "#cc0000"];
    if (metric === "speed" || metric === "volume") {
      return greenToRed.slice().reverse();
    }
    return greenToRed;
  }

  function buildFixedDeltaLegendItems(metric) {
    const spec = DELTA_LEGEND_FIXED[metric] || DELTA_LEGEND_FIXED.speed;
    const colors = deltaLegendColors(metric);
    const cuts = spec.cuts;
    const items = [];
    for (let i = 0; i < 5; i++) {
      const min = i === 0 ? -Infinity : cuts[i - 1];
      const max = i === 4 ? Infinity : cuts[i];
      items.push({
        label: formatDeltaLegendLabel(metric, min, max, i === 0, i === 4),
        color: colors[i],
        min,
        max
      });
    }
    return items;
  }

  function computeDeltaLegendItems(metric) {
    if (DELTA_LEGEND_FIXED[metric]) {
      return buildFixedDeltaLegendItems(metric);
    }

    const deltas = [];
    Object.keys(planByLink).forEach((id) => {
      const linkId = parseInt(id, 10);
      if (!isLinkInEvalArea(linkId)) return;
      const delta = getLinkDeltaValue(linkId, metric);
      if (delta != null && !isNaN(delta)) deltas.push(delta);
    });
    deltas.sort((a, b) => a - b);
    const colors = deltaLegendColors(metric);
    const smoothColor = "#00aa00";
    if (!deltas.length) {
      return [{ label: "≈0", color: smoothColor, min: -Infinity, max: Infinity }];
    }

    const spread = deltas[deltas.length - 1] - deltas[0];
    if (spread < 1e-9) {
      return [{ label: "≈0", color: smoothColor, min: -Infinity, max: Infinity }];
    }

    const cuts = [
      quantile(deltas, 0.1),
      quantile(deltas, 0.3),
      quantile(deltas, 0.5),
      quantile(deltas, 0.7),
      quantile(deltas, 0.9)
    ];
    for (let i = 1; i < cuts.length; i++) {
      if (cuts[i] <= cuts[i - 1]) cuts[i] = cuts[i - 1] + spread * 0.05;
    }

    const items = [];
    for (let i = 0; i < 5; i++) {
      const min = i === 0 ? -Infinity : cuts[i - 1];
      const max = i === 4 ? Infinity : cuts[i];
      items.push({
        label: formatDeltaLegendLabel(metric, min, max, i === 0, i === 4),
        color: colors[i],
        min,
        max
      });
    }
    return items;
  }

  function updateActiveLegend() {
    if (disturbanceMode) {
      activeLegendItems = computeDeltaLegendItems(currentMetric);
      activeLegendItemsPlan = activeLegendItems;
      activeLegendItemsBaseline = activeLegendItems;
      return;
    }
    activeLegendItemsPlan = computeDynamicLegendItems(planByLink, currentMetric);
    activeLegendItemsBaseline = computeDynamicLegendItems(
      baselineByLink,
      currentMetric
    );
    activeLegendItems = activeLegendItemsPlan;
  }

  function getFrameMetricsByLink() {
    if (mapPaintFrame) {
      return { plan: mapPaintFrame.planByLink, baseline: mapPaintFrame.baselineByLink };
    }
    return { plan: planByLink, baseline: baselineByLink };
  }

  function getLinkDeltaValue(linkId, metric) {
    const frame = getFrameMetricsByLink();
    const p = getMetricValue(getLinkMetrics(frame.plan, linkId), metric);
    const b = getMetricValue(getLinkMetrics(frame.baseline, linkId), metric);
    if (p == null || b == null || isNaN(p) || isNaN(b)) return null;
    let delta = p - b;
    const eps = DELTA_NEAR_ZERO[metric] != null ? DELTA_NEAR_ZERO[metric] : 0.01;
    if (Math.abs(delta) < eps) return 0;
    return delta;
  }

  function deltaFitsBin(delta, min, max, isLast) {
    if (isLast || max === Infinity) return delta >= min;
    if (min === -Infinity) return delta < max;
    return delta >= min && delta <= max;
  }

  function styleForDeltaValue(delta, legendItems) {
    if (delta == null || isNaN(delta)) {
      return { color: "#bbbbbb", weight: 2 };
    }
    const eps = DELTA_NEAR_ZERO[currentMetric] != null ? DELTA_NEAR_ZERO[currentMetric] : 0.01;
    if (Math.abs(delta) < eps) {
      return { color: "#00aa00", weight: 3 };
    }
    const items = legendItems || activeLegendItems;
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      const isLast = i === items.length - 1;
      if (deltaFitsBin(delta, it.min, it.max, isLast)) {
        return { color: it.color, weight: 3 };
      }
    }
    return { color: items[items.length - 1].color, weight: 3 };
  }

  function styleForValue(value, metric, legendItems) {
    if (value == null || isNaN(value)) {
      return { color: "#bbbbbb", weight: 2 };
    }
    const items = legendItems || activeLegendItems || LEGEND_CONFIG[metric].items;
    if (metric === "volume") {
      let color = items[0].color;
      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        if (value >= it.min && value < it.max) color = it.color;
        if (it.max === Infinity && value >= it.min) color = it.color;
      }
      const w = Math.max(1, Math.min(10, 1 + value / 1200));
      return { color, weight: w };
    }
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      const isLast = i === items.length - 1;
      if (isLast && value >= it.min) {
        return { color: it.color, weight: 3 };
      }
      if (value >= it.min && value < it.max) {
        return { color: it.color, weight: 3 };
      }
    }
    return { color: items[items.length - 1].color, weight: 3 };
  }

  function styleForLink(linkId, dataSource) {
    if (!isLinkInEvalArea(linkId)) {
      return { color: "#c5c5c5", weight: 2, opacity: 0.7 };
    }
    if (disturbanceMode) {
      const legendItems = mapPaintFrame ? mapPaintFrame.legendItems : activeLegendItems;
      const delta = getLinkDeltaValue(linkId, currentMetric);
      return styleForDeltaValue(delta, legendItems);
    }
    const frame = getFrameMetricsByLink();
    const src = dataSource === "baseline" ? frame.baseline : frame.plan;
    const items =
      dataSource === "baseline" ? activeLegendItemsBaseline : activeLegendItemsPlan;
    const v = getMetricValue(getLinkMetrics(src, linkId), currentMetric);
    return styleForValue(v, currentMetric, items);
  }

  function formatRoadName(link) {
    if (!link) return "路段";
    return `路段 ${link.link_id}（节点 ${link.from_node} → ${link.to_node}）`;
  }

  /** 事故发生后 1 小时影响区（绘制于曲线下方） */
  const incidentImpactShadePlugin = {
    id: "incidentImpactShade",
    beforeDatasetsDraw(chart) {
      const { ctx, chartArea, scales } = chart;
      const xScale = scales.x;
      const yScale = scales.y;
      if (!ctx || !chartArea || !xScale || !yScale) return;

      let xEnd = incidentShadeEndMin;
      const incidentDs = chart.data.datasets.find(
        (ds) => ds.label && String(ds.label).indexOf("事故") === 0
      );
      if (incidentDs && incidentDs.data && incidentDs.data.length) {
        let maxX = -Infinity;
        incidentDs.data.forEach((p) => {
          const x = p && p.x != null ? p.x : NaN;
          if (!isNaN(x)) maxX = Math.max(maxX, x);
        });
        if (maxX > 0 && maxX < xEnd) xEnd = maxX;
      }
      if (xEnd <= 0) return;

      const x0 = xScale.getPixelForValue(0);
      const x1 = xScale.getPixelForValue(xEnd);
      const left = Math.min(x0, x1);
      const width = Math.abs(x1 - x0);
      if (width <= 0) return;

      ctx.save();
      ctx.fillStyle = "rgba(255, 99, 132, 0.15)";
      ctx.fillRect(left, chartArea.top, width, chartArea.bottom - chartArea.top);
      ctx.restore();
    }
  };

  function getProhibitedIncidentLinks() {
    return linkMeasures
      .filter((m) => m.simu_no === simuNo && m.is_prohibited)
      .map((m) => m.link_id)
      .filter((id) => isLinkInEvalArea(id));
  }

  function buildIncidentSpeedIndex(rows) {
    const index = new Map();
    rows.forEach((row) => {
      const simu = parseInt(row.simu_no, 10);
      const linkId = parseInt(row.link_id, 10);
      const role = String(row.role || "").trim();
      const off = parseInt(row.offset_min, 10);
      const spd = parseFloat(row.speed_kmh);
      if (isNaN(simu) || isNaN(linkId) || isNaN(off) || isNaN(spd)) return;
      const key = `${simu}|${linkId}|${role}`;
      if (!index.has(key)) index.set(key, []);
      index.get(key).push({ x: off, y: spd });
    });
    index.forEach((pts) => pts.sort((a, b) => a.x - b.x));
    return index;
  }

  function getIncidentSeries(simu, linkId, role) {
    if (!incidentSpeedIndex) return [];
    const key = `${simu}|${linkId}|${role}`;
    return incidentSpeedIndex.get(key) || [];
  }

  function getMeasureForLink(linkId) {
    return linkMeasures.find((m) => m.simu_no === simuNo && m.link_id === linkId);
  }

  function incidentDurationMinutes(linkId) {
    const m = getMeasureForLink(linkId);
    const d = m && m.duration ? parseInt(m.duration, 10) : NaN;
    /* duration 为用户在 Page2 输入的时:分（存为分钟），对齐 15min 步长 */
    if (!isNaN(d) && d >= 1) return Math.max(15, Math.round(d / 15) * 15);
    return 60;
  }

  function parseTimeToSlot(timeStr) {
    const m = String(timeStr || "").match(/^(\d{1,2}):(\d{2})$/);
    if (!m) return currentSlot;
    const h = parseInt(m[1], 10);
    const min = parseInt(m[2], 10);
    if (isNaN(h) || isNaN(min)) return currentSlot;
    return Math.min(SLOTS_PER_DAY - 1, Math.max(0, h * 4 + Math.round(min / 15)));
  }

  function speedAtIncidentOffset(baseSpeed, role, offsetMin, durationMin, lagMin) {
    const normal = Math.max(20, Math.min(80, baseSpeed * 1.05));
    const t = offsetMin - lagMin;
    if (role === "incident") {
      if (t < -30) return normal;
      if (t < 0) return normal * (1.0 - 0.08 * (1.0 + t / 30.0));
      if (t <= durationMin) {
        const drop = 0.35 + 0.45 * (1.0 - t / Math.max(durationMin, 1));
        return normal * drop;
      }
      if (t <= durationMin + 45) {
        const recover = (t - durationMin) / 45.0;
        return normal * (0.35 + 0.65 * recover);
      }
      return normal;
    }
    const pre = role === "upstream_upper_left" ? 0.92 : role === "upstream_left" ? 0.95 : 0.88;
    if (t < -20) return normal;
    if (t < 0) return normal * (1.0 - (1.0 - pre) * (1.0 + t / 20.0));
    if (t <= durationMin + 20) {
      const depth = role === "upstream_upper_left" ? 0.78 : role === "upstream_left" ? 0.84 : 0.8;
      const mid = durationMin * 0.45;
      if (t <= mid) return normal * (1.0 - (1.0 - depth) * (t / Math.max(mid, 1)));
      return normal * (depth + (1.0 - depth) * ((t - mid) / Math.max(durationMin - mid, 1)));
    }
    return normal * 0.98;
  }

  function synthesizeIncidentSpeedPoints(linkId, role, durationMin, lagMin, windowMin, windowMax, t0Str) {
    const planS = getSlotSeries(linkId, "plan");
    if (!planS || !planS.speed) return [];
    const startSlot = parseTimeToSlot(t0Str);
    const pts = [];
    for (let off = windowMin; off <= windowMax; off += 5) {
      const slot = startSlot + Math.round((off - lagMin) / 15);
      const idx = Math.min(SLOTS_PER_DAY - 1, Math.max(0, slot));
      let base = planS.speed[idx];
      if (base == null || isNaN(base)) {
        const neighbors = planS.speed.filter((v) => v != null && !isNaN(v));
        base = neighbors.length ? neighbors[0] : 40;
      }
      const y = speedAtIncidentOffset(base, role, off, durationMin, lagMin);
      pts.push({ x: off, y: Math.round(y * 100) / 100 });
    }
    return pts;
  }

  function resolveIncidentT0(linkId) {
    const m = getMeasureForLink(linkId);
    if (m && m.start_time) return String(m.start_time).trim();
    if (planMeta && planMeta.event_time) return String(planMeta.event_time).trim();
    return formatSlotLabel(currentSlot);
  }

  function shouldShowIncidentPanel() {
    if (planMeta) {
      if (planMeta.plan_type === "congestion_pricing") return false;
      if (planMeta.test_type === "收费评估") return false;
    }
    return getProhibitedIncidentLinks().length > 0;
  }

  function updateIncidentPanelVisibility() {
    const panel = document.getElementById("incidentPropagationPanel");
    const dashboard = document.querySelector(".results-dashboard");
    const show = shouldShowIncidentPanel();
    if (panel) panel.hidden = !show;
    if (dashboard) dashboard.classList.toggle("no-incident-panel", !show);
    if (!show) {
      selectedIncidentLinkId = null;
      destroyIncidentPropagationChart();
    }
  }

  function resolvePlanEventTime() {
    if (planMeta && planMeta.event_time) {
      planEventTime = String(planMeta.event_time).trim();
      planEventTimeIsDefault = false;
      return;
    }
    planEventTime = formatSlotLabel(currentSlot);
    planEventTimeIsDefault = true;
  }

  function updateIncidentSelect() {
    const sel = document.getElementById("incidentSelect");
    if (!sel) return;
    const ids = getProhibitedIncidentLinks();
    if (ids.length < 2 || selectedIncidentLinkId == null) {
      sel.hidden = true;
      sel.innerHTML = "";
      return;
    }
    sel.hidden = false;
    sel.innerHTML = ids
      .map((id) => {
        const link = baseLinks.find((l) => l.link_id === id);
        const label = `${id} · ${formatRoadName(link)}`;
        const selected = id === selectedIncidentLinkId ? " selected" : "";
        return `<option value="${id}"${selected}>${escapeHtml(label)}</option>`;
      })
      .join("");
  }

  function bindIncidentSelect() {
    if (incidentSelectBound) return;
    const sel = document.getElementById("incidentSelect");
    if (!sel) return;
    incidentSelectBound = true;
    sel.addEventListener("change", () => {
      const id = parseInt(sel.value, 10);
      if (!isNaN(id)) selectIncidentForPropagation(id);
    });
  }

  function selectIncidentForPropagation(linkId) {
    selectedIncidentLinkId = linkId;
    updateIncidentSelect();
    renderIncidentPropagationChart();
  }

  function renderIncidentPropagationChart() {
    const panel = document.getElementById("incidentPropagationPanel");
    const placeholder = panel && panel.querySelector(".incident-placeholder");
    const wrap = panel && panel.querySelector(".incident-chart-wrap");
    const footnote = document.getElementById("incidentPropagationFootnote");
    const subtitle = document.getElementById("incidentPropagationSubtitle");
    const canvas = document.getElementById("incidentPropagationChart");
    if (!panel || !canvas || typeof Chart === "undefined") return;

    if (selectedIncidentLinkId == null) {
      panel.classList.remove("has-chart");
      if (placeholder) placeholder.hidden = false;
      if (wrap) wrap.hidden = true;
      if (footnote) footnote.hidden = true;
      if (subtitle) subtitle.hidden = true;
      destroyIncidentPropagationChart();
      updateIncidentSelect();
      return;
    }

    const link = baseLinks.find((l) => l.link_id === selectedIncidentLinkId);
    const upstream =
      global.LinkTopology && nodeToLinks
        ? LinkTopology.findUpstreamLinks(
            selectedIncidentLinkId,
            baseLinks,
            nodeToLinks
          )
        : {};

    const durationMin = incidentDurationMinutes(selectedIncidentLinkId);
    incidentShadeEndMin = durationMin;
    incidentWindowMin = -60;
    incidentWindowMax = durationMin + 60;
    const t0Label = resolveIncidentT0(selectedIncidentLinkId);

    const datasets = [];
    const warnings = [];
    const usedLinks = new Set();

    function addSeries(linkId, role, label, color, borderDash, lagMin) {
      if (linkId == null || usedLinks.has(linkId)) return;
      usedLinks.add(linkId);
      let pts = getIncidentSeries(simuNo, linkId, role);
      if (!pts.length) {
        pts = synthesizeIncidentSpeedPoints(
          linkId,
          role,
          durationMin,
          lagMin,
          incidentWindowMin,
          incidentWindowMax,
          t0Label
        );
      }
      if (!pts.length) {
        warnings.push(`L${linkId} 无数据`);
        return;
      }
      datasets.push({
        label,
        data: pts.filter((p) => p.x >= incidentWindowMin && p.x <= incidentWindowMax),
        borderColor: color,
        backgroundColor: color,
        borderWidth: 2,
        borderDash: borderDash || [],
        pointRadius: 0,
        tension: 0.25,
        parsing: false
      });
    }

    addSeries(
      selectedIncidentLinkId,
      "incident",
      `事故 ${selectedIncidentLinkId}`,
      "rgb(220, 53, 69)",
      [],
      0
    );
    addSeries(
      upstream.upperLeftLinkId,
      "upstream_upper_left",
      `上游-左上 ${upstream.upperLeftLinkId}`,
      "rgb(54, 162, 235)",
      [6, 4],
      8
    );
    addSeries(
      upstream.leftLinkId,
      "upstream_left",
      `上游-左 ${upstream.leftLinkId}`,
      "rgb(37, 99, 168)",
      [8, 4],
      12
    );
    addSeries(
      upstream.lowerLeftLinkId,
      "upstream_lower_left",
      `上游-左下 ${upstream.lowerLeftLinkId}`,
      "rgb(100, 181, 246)",
      [2, 3],
      18
    );

    panel.classList.add("has-chart");
    if (placeholder) placeholder.hidden = true;
    if (wrap) wrap.hidden = false;
    if (footnote) {
      footnote.hidden = false;
      footnote.textContent = `浅色区域：事故持续时间（${durationMin} 分钟）`;
    }
    if (subtitle) {
      subtitle.hidden = false;
      let sub = `${formatRoadName(link)} · 事故时刻 ${t0Label}`;
      if (!getMeasureForLink(selectedIncidentLinkId)?.start_time && planEventTimeIsDefault) {
        sub += "（默认）";
      }
      if (warnings.length) sub += ` · ${warnings.join("；")}`;
      subtitle.textContent = sub;
    }

    destroyIncidentPropagationChart();
    const axis = chartAxisStyle();

    incidentPropagationChart = new Chart(canvas, {
      type: "line",
      data: { datasets },
      plugins: [incidentImpactShadePlugin],
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: { duration: 200 },
        scales: {
          x: {
            type: "linear",
            min: incidentWindowMin,
            max: incidentWindowMax,
            grid: axis.grid,
            ticks: { ...axis.tick, stepSize: 30 },
            title: {
              display: true,
              text: "相对事故发生时刻（分钟）",
              ...axis.title
            }
          },
          y: {
            grid: axis.grid,
            ticks: axis.tick,
            title: { display: true, text: "速度 (km/h)", ...axis.title },
            beginAtZero: false
          }
        },
        plugins: {
          legend: chartLegendStyle(),
          tooltip: {
            callbacks: {
              title(items) {
                const x = items[0] && items[0].parsed.x;
                return x != null ? `T${x >= 0 ? "+" : ""}${x} 分钟` : "";
              }
            }
          }
        }
      }
    });
    updateIncidentSelect();
  }

  function formatMetricDisplay(value, metric) {
    if (value == null || isNaN(value)) return "—";
    if (metric === "delay") return `${value.toFixed(1)} s`;
    if (metric === "volume") return value.toFixed(0);
    return value.toFixed(2);
  }

  function renderLegend(containerId, items) {
    const el = document.getElementById(containerId);
    if (!el) return;
    const cfg = LEGEND_CONFIG[currentMetric];
    const title = disturbanceMode
      ? `${metricLabelForLegend()}扰动 Δ · ${formatSlotLabel(currentSlot)}`
      : `${cfg.title} · ${formatSlotLabel(currentSlot)}`;
    const legendItems = items || activeLegendItems || cfg.items;
    el.innerHTML =
      `<h4>${title}</h4>` +
      legendItems
        .map(
          (it) =>
            `<div class="legend-row"><span class="legend-swatch" style="background:${it.color}"></span><span>${it.label}</span></div>`
        )
        .join("");
  }

  function metricLabelForLegend() {
    return METRIC_LABELS[currentMetric];
  }

  function updateAllLegends() {
    renderLegend("legendPlan");
  }

  function updateDisturbanceButton() {
    const btn = document.getElementById("btnCompare");
    if (!btn) return;
    btn.classList.toggle("active", disturbanceMode);
    btn.setAttribute("aria-pressed", disturbanceMode ? "true" : "false");
  }

  function updateCompareButton() {
    updateDisturbanceButton();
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
    const base = getLinkMetrics(baselineByLink, linkId);
    const plan = getLinkMetrics(planByLink, linkId);
    const label = METRIC_LABELS[currentMetric];
    const before = formatMetricDisplay(getMetricValue(base, currentMetric), currentMetric);
    const after = formatMetricDisplay(getMetricValue(plan, currentMetric), currentMetric);
    const delta = getLinkDeltaValue(linkId, currentMetric);
    const deltaStr = formatMetricDisplay(delta, currentMetric);
    let body = `<div>基准 ${label}：${before}</div><div>方案 ${label}：${after}</div>`;
    if (disturbanceMode && delta != null) {
      body += `<div>扰动 Δ：${deltaStr}</div>`;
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

  function applyStylesToMap(polylineMap, dataSource) {
    Object.keys(polylineMap).forEach((id) => {
      const pl = polylineMap[id];
      if (!pl) return;
      const s = styleForLink(parseInt(id, 10), dataSource);
      pl.setStyle({
        color: s.color,
        weight: s.weight,
        opacity: s.opacity != null ? s.opacity : 1
      });
    });
  }

  function paintMapForCurrentSlot() {
    if (!layerPlan) return;
    const slot = currentSlot;
    rebuildLinkMetrics();
    mapPaintFrame = {
      slot,
      planByLink,
      baselineByLink,
      legendItems: disturbanceMode
        ? buildFixedDeltaLegendItems(currentMetric)
        : activeLegendItems
    };
    try {
      updateActiveLegend();
      applyStylesToMap(polylinePlan, "plan");
      updateAllLegends();
      refreshPopupIfOpen();
    } finally {
      mapPaintFrame = null;
    }
  }

  function bindPolylineClick(pl, link, map, side) {
    pl.linkId = link.link_id;
    pl.on("click", (e) => {
      if (!isLinkInEvalArea(link.link_id)) return;
      L.DomEvent.stopPropagation(e);
      const popupSide = side === "baseline" ? "baseline" : "plan";
      selectLinkForChart(link.link_id);
      openPopupForLink(map, link.link_id, e.latlng, popupSide);
    });
  }

  function paintLinksOnMap(linkLayer, polylineMap, dataSource, map, side, generation) {
    return new Promise((resolve) => {
      let index = 0;
      const total = baseLinks.length;

      function batch() {
        if (generation != null && generation !== linkDrawGeneration) {
          resolve(false);
          return;
        }
        const end = Math.min(index + BATCH_SIZE, total);
        for (; index < end; index++) {
          const link = baseLinks[index];
          const latLngs = link.coords.map((p) => [p[1], p[0]]);
          const style = styleForLink(link.link_id, dataSource);
          const pl = L.polyline(latLngs, {
            color: style.color,
            weight: style.weight,
            opacity: style.opacity != null ? style.opacity : 1
          });
          bindPolylineClick(pl, link, map, side);
          linkLayer.addLayer(pl);
          polylineMap[link.link_id] = pl;
        }
        if (index < total) requestAnimationFrame(batch);
        else resolve(true);
      }
      batch();
    });
  }

  function refreshMapStyles() {
    paintMapForCurrentSlot();
  }

  function refreshPopupIfOpen() {
    if (lastPopupLinkId == null || !mapPlan) return;
    const ll = getLatLngForLink(lastPopupLinkId);
    if (ll) openPopupForLink(mapPlan, lastPopupLinkId, ll, "plan");
  }

  function escapeHtml(str) {
    const d = document.createElement("div");
    d.textContent = str == null ? "" : String(str);
    return d.innerHTML;
  }

  function formatLaneChangeBefore(link) {
    const n = link && link.NUMLANES ? link.NUMLANES : null;
    return n ? `${n} 车道（均可通行）` : "均可通行";
  }

  function formatLaneChangeAfter(measure, link) {
    if (!measure.is_prohibited) return "无变化";
    const closed = measure.prohibited_lanes
      ? String(measure.prohibited_lanes).trim()
      : "";
    if (closed) return `封闭车道 ${closed}`;
    const n = link && link.NUMLANES ? link.NUMLANES : null;
    return n ? `${n} 车道禁行` : "禁行";
  }

  function formatFeeChangeBefore() {
    return "无拥堵费";
  }

  function formatFeeChangeAfter(measure) {
    if (!measure.has_congestion_fee) return "无变化";
    const fee = measure.fee_amount;
    if (fee !== "" && fee != null && !isNaN(Number(fee))) {
      return `${Number(fee)} 元`;
    }
    return "收取拥堵费";
  }

  function buildMeasurePopupHtml(measure) {
    const link = baseLinks.find((l) => l.link_id === measure.link_id);
    const parts = [
      `<div class="popup-title">${escapeHtml(formatRoadName(link))}</div>`
    ];
    if (measure.is_prohibited) {
      parts.push(
        '<div class="measure-section">',
        '<div class="measure-section-title">车道变化</div>',
        `<div class="measure-row"><span class="measure-label">实施前</span>${escapeHtml(formatLaneChangeBefore(link))}</div>`,
        `<div class="measure-row"><span class="measure-label">实施后</span>${escapeHtml(formatLaneChangeAfter(measure, link))}</div>`,
        "</div>"
      );
    }
    if (measure.has_congestion_fee) {
      parts.push(
        '<div class="measure-section">',
        '<div class="measure-section-title">费率变化</div>',
        `<div class="measure-row"><span class="measure-label">实施前</span>${escapeHtml(formatFeeChangeBefore())}</div>`,
        `<div class="measure-row"><span class="measure-label">实施后</span>${escapeHtml(formatFeeChangeAfter(measure))}</div>`,
        "</div>"
      );
    }
    if (!measure.is_prohibited && !measure.has_congestion_fee) {
      parts.push('<div class="measure-empty">暂无措施详情</div>');
    }
    return parts.join("");
  }

  function openMeasurePopup(measure, latLng, map) {
    if (!map || !latLng) return;
    L.popup({
      className: "measure-detail-popup",
      maxWidth: 320,
      zIndexOffset: 2600
    })
      .setLatLng(latLng)
      .setContent(buildMeasurePopupHtml(measure))
      .openOn(map);
  }

  function clearMeasureMarkers(layer) {
    if (layer) layer.clearLayers();
  }

  function renderMeasureMarkers(layer, map) {
    if (!layer || !map) return;
    clearMeasureMarkers(layer);
    linkMeasures
      .filter((m) => m.simu_no === simuNo)
      .map(normalizeMeasureRow)
      .filter((m) => m.is_prohibited || m.has_congestion_fee)
      .filter((m) => isLinkInEvalArea(m.link_id))
      .forEach((m) => {
        const latLng = getLatLngForLink(m.link_id);
        if (!latLng) {
          console.warn(`措施点 link_id=${m.link_id} 无几何，已跳过`);
          return;
        }
        let html = "";
        if (m.is_prohibited) html += '<span class="measure-icon" title="禁行">⛔</span>';
        if (m.has_congestion_fee) html += '<span class="measure-icon" title="拥堵费">💰</span>';
        const icon = L.divIcon({
          className: "measure-marker",
          html,
          iconSize: [28, 24],
          iconAnchor: [14, 12]
        });
        const marker = L.marker(latLng, { icon, interactive: true });
        marker.on("click", (e) => {
          L.DomEvent.stopPropagation(e);
          if (m.is_prohibited) {
            selectIncidentForPropagation(m.link_id);
          } else {
            selectLinkForChart(m.link_id);
          }
          openMeasurePopup(m, latLng, map);
        });
        marker.addTo(layer);
      });
  }

  function createMap(containerEl) {
    const map = L.map(containerEl, {
      crs: L.CRS.Simple,
      minZoom: -5,
      maxZoom: 10,
      zoomControl: false,
      zoomAnimation: true,
      zoomAnimationThreshold: 8,
      fadeAnimation: false,
      markerZoomAnimation: false,
      zoomDelta: 0.5,
      zoomSnap: 0.5,
      wheelDebounceTime: 30
    });
    const linkLayer = L.layerGroup().addTo(map);
    const evalBboxLayer = L.layerGroup().addTo(map);
    const markerLayer = L.layerGroup().addTo(map);
    return { map, linkLayer, evalBboxLayer, markerLayer };
  }

  async function initSingleMap() {
    const el = document.getElementById("mapPlan");
    const { map, linkLayer, evalBboxLayer, markerLayer } = createMap(el);
    mapPlan = map;
    layerPlan = linkLayer;
    evalBboxLayerPlan = evalBboxLayer;
    markerPlan = markerLayer;
    polylinePlan = {};
    rebuildLinkMetrics();
    updateActiveLegend();
    await paintLinksOnMap(linkLayer, polylinePlan, "plan", map, "plan", null);
    paintMapForCurrentSlot();
    renderEvalBboxOverlay(evalBboxLayerPlan);
    renderMeasureMarkers(markerPlan, mapPlan);
    if (boundsLatLng) map.fitBounds(boundsLatLng);
    scheduleMapResize();
  }

  function destroyMaps() {
    linkDrawGeneration += 1;
    [mapPlan, mapBaseline].forEach((m) => {
      if (m) m.remove();
    });
    mapPlan = mapBaseline = null;
    layerPlan = layerBaseline = markerPlan = markerBaseline = null;
    evalBboxLayerPlan = evalBboxLayerBaseline = null;
    polylinePlan = {};
    polylineBaseline = {};
  }

  async function setViewMode() {
    updateDisturbanceButton();
    destroyTimeSeriesChart();
    destroyIncidentPropagationChart();
    destroyMaps();
    await initSingleMap();
    if (selectedChartLinkId != null) renderTimeSeriesChart();
    if (selectedIncidentLinkId != null) renderIncidentPropagationChart();
    scheduleMapResize();
  }

  function bindToolbar() {
    document.querySelectorAll(".metric-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.querySelectorAll(".metric-btn").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        currentMetric = btn.getAttribute("data-metric");
        refreshMapStyles();
        renderTimeSeriesChart();
        renderSchemeIndexPanel({ diffOnly: true });
      });
    });
    const btnCompare = document.getElementById("btnCompare");
    if (btnCompare) {
      btnCompare.addEventListener("click", () => {
        disturbanceMode = !disturbanceMode;
        updateDisturbanceButton();
        refreshMapStyles();
        renderTimeSeriesChart();
      });
    }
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

  function loadStorageBundle() {
    try {
      const raw = global.localStorage.getItem(STORAGE_KEY);
      if (!raw) return null;
      const data = JSON.parse(raw);
      if (data && data.version === 2 && Array.isArray(data.plans)) return data;
    } catch (e) {
      console.warn("读取 localStorage 失败", e);
    }
    return null;
  }

  function resolveSchemeIndexT0Str() {
    const prohibited = linkMeasures.filter((m) => m.is_prohibited && m.start_time);
    if (prohibited.length) {
      return String(prohibited[0].start_time).trim();
    }
    if (planMeta && planMeta.event_time) return String(planMeta.event_time).trim();
    return SCHEME_INDEX_DEFAULT_T0;
  }

  function resolveSchemeIndexDurationMin() {
    let maxMin = 60;
    linkMeasures.forEach((m) => {
      if (!m.is_prohibited) return;
      const d = m.duration ? parseInt(m.duration, 10) : NaN;
      if (!isNaN(d) && d >= 1) {
        maxMin = Math.max(maxMin, Math.max(15, Math.round(d / 15) * 15));
      }
    });
    return maxMin;
  }

  /** 事故传播同源：offset 分钟 → slot 集合（步长 15min） */
  function slotsForOffsetWindow(startMin, endMinExclusive, t0Slot) {
    const slots = [];
    const seen = new Set();
    for (let off = startMin; off < endMinExclusive; off += 15) {
      const slot = t0Slot + Math.round(off / 15);
      if (slot < 0 || slot >= SLOTS_PER_DAY || seen.has(slot)) continue;
      seen.add(slot);
      slots.push(slot);
    }
    return slots;
  }

  function resolveSchemeIndexWindows(t0Slot, durationMin) {
    return {
      before: slotsForOffsetWindow(-60, 0, t0Slot),
      during: slotsForOffsetWindow(0, durationMin + 15, t0Slot),
      after: slotsForOffsetWindow(durationMin + 15, durationMin + 75, t0Slot)
    };
  }

  /** 窗口内：先按路段对 slot 求 Δ 均值，再对 |Δ|>EPS 的路段求平均 */
  function computePhaseAverages(slots) {
    const out = { speed: null, volume: null, delay: null };
    if (!slots.length) return out;
    const metrics = ["speed", "volume", "delay"];
    metrics.forEach((metric) => {
      const linkAvgs = [];
      baseLinks.forEach((link) => {
        const linkId = link.link_id;
        if (!isLinkInEvalArea(linkId)) return;
        let sum = 0;
        let count = 0;
        slots.forEach((slot) => {
          ensureSlotMetrics(slot);
          const planM = planMetricsBySlot[slot] && planMetricsBySlot[slot][linkId];
          const baseM = baselineMetricsBySlot[slot] && baselineMetricsBySlot[slot][linkId];
          const p = planM ? planM[metric] : null;
          const b = baseM ? baseM[metric] : null;
          if (p == null || b == null || isNaN(p) || isNaN(b)) return;
          sum += p - b;
          count += 1;
        });
        if (count === 0) return;
        const avg = sum / count;
        if (Math.abs(avg) > SCHEME_INDEX_EPS) linkAvgs.push(avg);
      });
      out[metric] = linkAvgs.length ? linkAvgs.reduce((a, b) => a + b, 0) / linkAvgs.length : null;
    });
    return out;
  }

  function computeDuringLevel(slots) {
    if (!slots.length) return { avgSpeed: null, avgDelay: null };
    let speedSum = 0;
    let delaySum = 0;
    let weightSum = 0;
    let unweightedSpeed = 0;
    let unweightedDelay = 0;
    let unweightedCount = 0;
    slots.forEach((slot) => {
      ensureSlotMetrics(slot);
      const byLink = planMetricsBySlot[slot];
      if (!byLink) return;
      Object.keys(byLink).forEach((id) => {
        const linkId = parseInt(id, 10);
        if (!isLinkInEvalArea(linkId)) return;
        const m = byLink[linkId];
        if (!m) return;
        const spd = m.speed;
        const dly = m.delay;
        const vol = m.volume;
        if (spd != null && !isNaN(spd) && dly != null && !isNaN(dly)) {
          const w = vol != null && vol > 0 && !isNaN(vol) ? vol : 0;
          if (w > 0) {
            speedSum += spd * w;
            delaySum += dly * w;
            weightSum += w;
          } else {
            unweightedSpeed += spd;
            unweightedDelay += dly;
            unweightedCount += 1;
          }
        }
      });
    });
    if (weightSum > 0) {
      return {
        avgSpeed: speedSum / weightSum,
        avgDelay: delaySum / weightSum
      };
    }
    if (unweightedCount > 0) {
      return {
        avgSpeed: unweightedSpeed / unweightedCount,
        avgDelay: unweightedDelay / unweightedCount
      };
    }
    return { avgSpeed: null, avgDelay: null };
  }

  function avgPlanMetricForLink(linkId, slots, metric) {
    let sum = 0;
    let count = 0;
    slots.forEach((slot) => {
      ensureSlotMetrics(slot);
      const m = planMetricsBySlot[slot] && planMetricsBySlot[slot][linkId];
      const v = m ? m[metric] : null;
      if (v != null && !isNaN(v)) {
        sum += v;
        count += 1;
      }
    });
    return count ? sum / count : null;
  }

  function avgAbsDeltaForLink(linkId, slots, metric) {
    let sum = 0;
    let count = 0;
    slots.forEach((slot) => {
      ensureSlotMetrics(slot);
      const planM = planMetricsBySlot[slot] && planMetricsBySlot[slot][linkId];
      const baseM = baselineMetricsBySlot[slot] && baselineMetricsBySlot[slot][linkId];
      const p = planM ? planM[metric] : null;
      const b = baseM ? baseM[metric] : null;
      if (p == null || b == null || isNaN(p) || isNaN(b)) return;
      sum += Math.abs(p - b);
      count += 1;
    });
    return count ? sum / count : null;
  }

  function buildRankingList(slots, sortMetric, mode) {
    const rows = [];
    baseLinks.forEach((link) => {
      const linkId = link.link_id;
      if (!isLinkInEvalArea(linkId)) return;
      let value;
      if (mode === "diff") {
        value = avgAbsDeltaForLink(linkId, slots, sortMetric);
      } else {
        value = avgPlanMetricForLink(linkId, slots, sortMetric);
      }
      if (value == null || isNaN(value)) return;
      rows.push({ linkId, name: formatRoadName(link), value });
    });
    rows.sort((a, b) => b.value - a.value);
    return rows.slice(0, 5);
  }

  function computeSchemeIndexPanel() {
    const t0Str = resolveSchemeIndexT0Str();
    const t0Slot = parseTimeToSlot(t0Str);
    const durationMin = resolveSchemeIndexDurationMin();
    const cacheKey = `${simuNo}|${t0Str}|${durationMin}`;
    if (schemeIndexCacheKey === cacheKey && schemeIndexData) return schemeIndexData;

    const windows = resolveSchemeIndexWindows(t0Slot, durationMin);
    const before = computePhaseAverages(windows.before);
    const during = computePhaseAverages(windows.during);
    const after = computePhaseAverages(windows.after);
    const duringLevel = computeDuringLevel(windows.during);
    const rankings = {
      volume: buildRankingList(windows.during, "volume", "plan"),
      speed: buildRankingList(windows.during, "speed", "plan"),
      diff: buildRankingList(windows.during, currentMetric, "diff")
    };

    schemeIndexCacheKey = cacheKey;
    schemeIndexData = {
      t0Str,
      durationMin,
      windows,
      before,
      during,
      after,
      duringLevel,
      rankings
    };
    return schemeIndexData;
  }

  function volumePerHour(value) {
    if (value == null || isNaN(value)) return null;
    return value * 4;
  }

  function formatSchemeDelta(metric, value) {
    if (value == null || isNaN(value)) return "—";
    if (metric === "speed") return `${value.toFixed(2)} km/h`;
    if (metric === "volume") return `${volumePerHour(value).toFixed(0)} veh/h`;
    if (metric === "delay") return `${value.toFixed(1)} s`;
    return value.toFixed(2);
  }

  function formatSchemeLevel(metric, value) {
    if (value == null || isNaN(value)) return "—";
    if (metric === "speed") return `${value.toFixed(1)} km/h`;
    if (metric === "delay") return `${value.toFixed(1)} s`;
    return value.toFixed(1);
  }

  function formatRankingValue(metric, value, isDiff) {
    if (value == null || isNaN(value)) return "—";
    if (metric === "delay") return `${value.toFixed(1)} s`;
    if (metric === "speed") return `${value.toFixed(2)} km/h`;
    if (metric === "volume") {
      const hourly = volumePerHour(value);
      return `${hourly.toFixed(0)} veh/h`;
    }
    return value.toFixed(2);
  }

  function isMetricWorsening(metric, pct) {
    if (pct == null || isNaN(pct)) return false;
    if (metric === "speed") return pct < 0;
    return pct > 0;
  }

  function formatPhaseTrend(metric, curr, prev) {
    if (curr == null || prev == null || isNaN(curr) || isNaN(prev) || Math.abs(prev) < SCHEME_INDEX_EPS) {
      return `<span class="scheme-index-trend scheme-index-trend--na">—</span>`;
    }
    const pct = ((curr - prev) / Math.abs(prev)) * 100;
    const worse = isMetricWorsening(metric, pct);
    const arrow = worse ? "▲" : "▼";
    const cls = worse ? "scheme-index-trend--bad" : "scheme-index-trend--good";
    return `<span class="scheme-index-trend ${cls}">${arrow} ${Math.abs(pct).toFixed(1)}%</span>`;
  }

  function renderPhasePane(phase, prevPhase) {
    const metrics = [
      { key: "speed", label: "Δ速度" },
      { key: "volume", label: "Δ流量" },
      { key: "delay", label: "Δ延误" }
    ];
    const rows = metrics
      .map((m) => {
        const val = phase[m.key];
        const trend =
          prevPhase == null
            ? ""
            : `<div class="scheme-index-metric__trend">${formatPhaseTrend(m.key, val, prevPhase[m.key])}</div>`;
        return `<div class="scheme-index-metric">
          <span class="scheme-index-metric__label">${m.label}</span>
          <span class="scheme-index-metric__value">${formatSchemeDelta(m.key, val)}</span>
          ${trend}
        </div>`;
      })
      .join("");
    const footnote =
      prevPhase == null
        ? `<div class="scheme-index-phase__note">基准时段</div>`
        : "";
    return `<div class="scheme-index-phase__metrics">${rows}</div>${footnote}`;
  }

  function bindSchemeIndexTabs(container, tabAttr, paneAttr) {
    container.querySelectorAll(`[${tabAttr}]`).forEach((btn) => {
      btn.addEventListener("click", () => {
        const tab = btn.getAttribute(tabAttr);
        container.querySelectorAll(`[${tabAttr}]`).forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        container.querySelectorAll(`[${paneAttr}]`).forEach((p) => {
          p.classList.toggle("active", p.getAttribute(paneAttr) === tab);
        });
      });
    });
  }

  function renderRankingTable(rows, metric, isDiff) {
    if (!rows.length) {
      return `<p class="scheme-index-empty">暂无排名</p>`;
    }
    const body = rows
      .map((r, i) => {
        const rank = i + 1;
        const rankCls = rank <= 3 ? ` scheme-index-rank-num--${rank}` : "";
        return `<tr><td><span class="scheme-index-rank-num${rankCls}">${rank}</span></td><td class="scheme-index-rank-name">${escapeHtml(r.name)}</td><td>${formatRankingValue(metric, r.value, isDiff)}</td></tr>`;
      })
      .join("");
    return `<table class="scheme-index-rank-table"><thead><tr><th>#</th><th>道路</th><th>数值</th></tr></thead><tbody>${body}</tbody></table>`;
  }

  function renderSchemeIndexPanel(options) {
    const panel = document.getElementById("schemeIndexPanel");
    if (!panel) return;
    const diffOnly = options && options.diffOnly;

    if (diffOnly && schemeIndexData) {
      schemeIndexData.rankings.diff = buildRankingList(
        schemeIndexData.windows.during,
        currentMetric,
        "diff"
      );
      const diffPane = panel.querySelector('[data-rank-pane="diff"]');
      if (diffPane) {
        diffPane.innerHTML = renderRankingTable(
          schemeIndexData.rankings.diff,
          currentMetric,
          true
        );
      }
      return;
    }

    schemeIndexCacheKey = null;
    const data = computeSchemeIndexPanel();

    const phasesEl = panel.querySelector(".scheme-index-section--phases");
    if (phasesEl) {
      phasesEl.innerHTML = `<h3 class="scheme-index-section__title">事件扰动指数</h3>
        <div class="scheme-index-rank-tabs" role="tablist" aria-label="事件时段">
          <button type="button" class="scheme-index-rank-tab active" data-phase-tab="before" role="tab">前</button>
          <button type="button" class="scheme-index-rank-tab" data-phase-tab="during" role="tab">中</button>
          <button type="button" class="scheme-index-rank-tab" data-phase-tab="after" role="tab">后</button>
        </div>
        <div class="scheme-index-rank-panes">
          <div class="scheme-index-rank-pane active" data-phase-pane="before">${renderPhasePane(data.before, null)}</div>
          <div class="scheme-index-rank-pane" data-phase-pane="during">${renderPhasePane(data.during, data.before)}</div>
          <div class="scheme-index-rank-pane" data-phase-pane="after">${renderPhasePane(data.after, data.during)}</div>
        </div>`;
      bindSchemeIndexTabs(phasesEl, "data-phase-tab", "data-phase-pane");
    }

    const duringEl = panel.querySelector(".scheme-index-section--during");
    if (duringEl) {
      duringEl.innerHTML = `<h3 class="scheme-index-section__title">事故中运行水平</h3>
        <div class="scheme-index-during-cards">
          <div class="scheme-index-level-card scheme-index-level-card--speed">
            <span class="scheme-index-level-card__label">平均速度</span>
            <span class="scheme-index-level-card__value">${formatSchemeLevel("speed", data.duringLevel.avgSpeed)}</span>
          </div>
          <div class="scheme-index-level-card scheme-index-level-card--delay">
            <span class="scheme-index-level-card__label">平均延误</span>
            <span class="scheme-index-level-card__value">${formatSchemeLevel("delay", data.duringLevel.avgDelay)}</span>
          </div>
        </div>`;
    }

    const rankEl = panel.querySelector(".scheme-index-section--rankings");
    if (rankEl) {
      rankEl.innerHTML = `<h3 class="scheme-index-section__title">路段排名</h3>
        <div class="scheme-index-rank-tabs" role="tablist">
          <button type="button" class="scheme-index-rank-tab active" data-rank-tab="volume" role="tab">流量</button>
          <button type="button" class="scheme-index-rank-tab" data-rank-tab="speed" role="tab">速度</button>
          <button type="button" class="scheme-index-rank-tab" data-rank-tab="diff" role="tab">差异</button>
        </div>
        <div class="scheme-index-rank-panes">
          <div class="scheme-index-rank-pane active" data-rank-pane="volume">${renderRankingTable(data.rankings.volume, "volume", false)}</div>
          <div class="scheme-index-rank-pane" data-rank-pane="speed">${renderRankingTable(data.rankings.speed, "speed", false)}</div>
          <div class="scheme-index-rank-pane" data-rank-pane="diff">${renderRankingTable(data.rankings.diff, currentMetric, true)}</div>
        </div>`;
      bindSchemeIndexTabs(rankEl, "data-rank-tab", "data-rank-pane");
    }
  }

  function invalidateSchemeIndexCache() {
    schemeIndexCacheKey = null;
    schemeIndexData = null;
  }

  async function loadPlan(simu) {
    const stored = loadStorageBundle();
    if (stored) {
      const p = stored.plans.find((row) => Number(row.simu_no) === simu);
      if (p) {
        return {
          simu_no: simu,
          name: p.name || `方案 ${simu}`,
          result_file: p.result_file || FALLBACK_RESULT_CSV,
          event_time: p.event_time || "",
          event_date: p.event_date || "",
          plan_type: p.plan_type || "",
          test_type: p.test_type || ""
        };
      }
    }
    const rows = await loadCSV(PLANS_CSV);
    const plan = rows.find((r) => parseInt(r.simu_no, 10) === simu);
    if (!plan) return null;
    return {
      simu_no: simu,
      name: plan.name || `方案 ${simu}`,
      result_file: plan.result_file || FALLBACK_RESULT_CSV,
      event_time: plan.event_time || "",
      event_date: plan.event_date || "",
      plan_type: plan.plan_type || "",
      test_type: plan.test_type || ""
    };
  }

  async function loadPlanResultRows(resultFile) {
    const path = `data/${resultFile}`;
    try {
      return await loadCSV(path);
    } catch (e) {
      if (resultFile === FALLBACK_RESULT_CSV) throw e;
      console.warn(`${path} 不可用，回退 ${FALLBACK_RESULT_CSV}`, e);
      return loadCSV(`data/${FALLBACK_RESULT_CSV}`);
    }
  }

  async function loadLinkMeasures(simu) {
    const fromRows = (rows) =>
      rows
        .filter((r) => r.simu_no && r.link_id)
        .map(normalizeMeasureRow)
        .filter((m) => m.is_prohibited || m.has_congestion_fee);

    const csv = await loadCSV(MEASURES_CSV).catch(() => []);
    const csvMeasures = fromRows(csv).filter((m) => m.simu_no === simu);
    if (csvMeasures.length > 0) return csvMeasures;

    const stored = loadStorageBundle();
    if (stored && Array.isArray(stored.linkMeasures)) {
      const storedMeasures = fromRows(
        stored.linkMeasures.filter((m) => Number(m.simu_no) === simu)
      );
      if (storedMeasures.length > 0) return storedMeasures;
    }
    return [];
  }

  async function bootstrap() {
    if (global.location.protocol === "file:") {
      throw new Error("请使用 python -m http.server 启动后访问，勿用 file://");
    }
    simuNo = getSimuNoFromUrl();
    const [planMetaLoaded, measureRowsPre, linkRows, baseRows, incidentSpeedRows] =
      await Promise.all([
        loadPlan(simuNo),
        loadLinkMeasures(simuNo),
        loadCSV(BASE_LINK_CSV),
        loadCSV(BASELINE_CSV),
        loadCSV(INCIDENT_SPEED_CSV).catch(() => [])
      ]);
    planMeta = planMetaLoaded;
    if (planMeta && measureRowsPre.length > 0) {
      const fromMeasure = measureRowsPre.find((m) => m.RESULT_FILE);
      if (fromMeasure && fromMeasure.RESULT_FILE) {
        planMeta = { ...planMeta, result_file: fromMeasure.RESULT_FILE };
      }
    }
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

    const measureRows = measureRowsPre;

    baseLinks = linkRows
      .map((row) => ({
        link_id: parseInt(row.link_id, 10),
        from_node: parseInt(row.from_node, 10),
        to_node: parseInt(row.to_node, 10),
        NUMLANES: row.NUMLANES ? parseInt(row.NUMLANES, 10) : 0,
        LEVEL: row.LEVEL !== "" && row.LEVEL != null ? parseInt(row.LEVEL, 10) : 0,
        coords: parseWKT(row.wkt_geom || "")
      }))
      .filter((l) => l.coords.length >= 2 && !isNaN(l.link_id));

    evalBbox = getEvalBboxFromUrl();
    if (evalBbox) {
      displayLinkIdSet = new Set(
        baseLinks.filter((l) => linkIntersectsBbox(l, evalBbox)).map((l) => l.link_id)
      );
      const w = Math.abs(evalBbox.xmax - evalBbox.xmin).toFixed(1);
      const h = Math.abs(evalBbox.ymax - evalBbox.ymin).toFixed(1);
      document.getElementById("pageSubtitle").textContent +=
        ` · 评估区域 ${w}×${h}（${displayLinkIdSet.size} 条路段）`;
    } else {
      displayLinkIdSet = null;
    }

    validateResultsRows(baseRows, "基准结果");

    baselineRowsAll = baseRows;
    baselineRowsBySlot = indexRowsBySlot(baseRows);
    sortedTimeints = parseSortedTimeints(baselineRowsAll);
    currentSlot = getSlotFromUrl();
    slotCacheBaseline = {};
    slotCachePlan = {};
    baselineMetricsBySlot = [];
    planMetricsBySlot = [];
    perturbCtx = buildPerturbContext(measureRows, planMeta, baseLinks);
    invalidateSchemeIndexCache();
    ensureSlotMetrics(currentSlot);
    rebuildLinkMetrics();

    linkMeasures = measureRows;
    incidentSpeedIndex = buildIncidentSpeedIndex(incidentSpeedRows);
    nodeToLinks =
      global.LinkTopology && baseLinks.length
        ? LinkTopology.buildNodeIndex(baseLinks)
        : null;
    resolvePlanEventTime();
    updateIncidentPanelVisibility();

    const allCoords = baseLinks.flatMap((l) => l.coords.map((p) => [p[1], p[0]]));
    boundsLatLng = L.latLngBounds(allCoords);

    document.getElementById("loadingBox").hidden = true;
    document.getElementById("mapStage").hidden = false;

    updateSlotUi();
    bindTimeToolbar();
    bindToolbar();
    bindIncidentSelect();
    updateDisturbanceButton();
    await setViewMode();
    precomputeAllSlotsAsync(currentSlot).then(() => {
      renderSchemeIndexPanel();
    });
    renderSchemeIndexPanel();
    if (shouldShowIncidentPanel()) {
      const incidentLinks = getProhibitedIncidentLinks();
      if (incidentLinks.length > 0) {
        selectIncidentForPropagation(incidentLinks[0]);
      } else {
        updateIncidentSelect();
      }
    }
  }

  global.MapResults = { bootstrap };
})(window);
