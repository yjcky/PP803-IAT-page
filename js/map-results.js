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
  const BATCH_SIZE = 200;
  /** 结果 CSV/脚本版本，变更后递增以绕过浏览器缓存 */
  const DATA_CACHE_VERSION = "20260526";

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
  let baselineRowsAll = [];
  let planRowsAll = [];
  let sortedTimeints = [];
  let currentHour = 8;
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
  let hourlyCacheBaseline = {};
  let hourlyCachePlan = {};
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
    if (tints.size < 24) {
      throw new Error(
        `${label} 仅含 ${tints.size} 个 TIMEINT，需要 24 小时数据。` +
          "请运行 scripts/gen_link_results_timeseries.py --baseline --force 后强制刷新页面（Ctrl+F5）。"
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

  function timeintFromHour(h) {
    const start = h * 3600;
    return `${start}-${start + 3600}`;
  }

  function hourFromTimeint(timeint) {
    const m = String(timeint).match(/^(\d+)-/);
    if (!m) return 0;
    return Math.min(23, Math.max(0, Math.floor(parseInt(m[1], 10) / 3600)));
  }

  function parseSortedTimeints(rows) {
    const set = new Set();
    rows.forEach((row) => {
      const t = normTimeint(getRowField(row, "TIMEINT"));
      if (t) set.add(t);
    });
    return Array.from(set).sort((a, b) => hourFromTimeint(a) - hourFromTimeint(b));
  }

  function normTimeint(t) {
    return String(t == null ? "" : t).trim();
  }

  function getCurrentTimeint() {
    if (sortedTimeints.length === 0) return null;
    const want = timeintFromHour(currentHour);
    const normalized = sortedTimeints.map(normTimeint);
    if (normalized.includes(want)) return want;
    return normalized[currentHour] || normalized[0];
  }

  function aggregateResults(rows, timeintFilter) {
    const tint = timeintFilter ? normTimeint(timeintFilter) : null;
    const byLink = {};
    rows.forEach((row) => {
      if (tint && normTimeint(getRowField(row, "TIMEINT")) !== tint) return;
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

  function rebuildLinkMetrics() {
    const tint = getCurrentTimeint();
    baselineByLink = aggregateResults(baselineRowsAll, tint);
    planByLink = aggregateResults(planRowsAll, tint);
    if (Object.keys(planByLink).length === 0 && planRowsAll.length > 0) {
      console.error(
        "当前时刻无匹配结果行",
        tint,
        "hour",
        currentHour,
        "样例 TIMEINT",
        getRowField(planRowsAll[0], "TIMEINT")
      );
    }
  }

  function buildHourlySeriesForLink(linkId, rows) {
    const series = { volume: [], speed: [], delay: [] };
    for (let h = 0; h < 24; h++) {
      const tint = sortedTimeints.length
        ? normTimeint(sortedTimeints[h]) || timeintFromHour(h)
        : timeintFromHour(h);
      const agg = aggregateResults(rows, tint);
      const m = agg[linkId];
      series.volume.push(m && m.volume != null ? m.volume : null);
      series.speed.push(m && m.speed != null ? m.speed : null);
      series.delay.push(m && m.delay != null ? m.delay : null);
    }
    return series;
  }

  function getHourlySeries(linkId, source) {
    const cache = source === "baseline" ? hourlyCacheBaseline : hourlyCachePlan;
    const rows = source === "baseline" ? baselineRowsAll : planRowsAll;
    if (!cache[linkId]) cache[linkId] = buildHourlySeriesForLink(linkId, rows);
    return cache[linkId];
  }

  function formatHourLabel(h) {
    return `${String(h).padStart(2, "0")}:00`;
  }

  function updateHourUi() {
    const slider = document.getElementById("hourSlider");
    const label = document.getElementById("hourLabel");
    if (slider) {
      slider.value = String(currentHour);
      slider.setAttribute("aria-valuenow", String(currentHour));
    }
    if (label) label.textContent = formatHourLabel(currentHour);
  }

  function hourAtChartPixel(chart, x) {
    const scale = chart.scales.x;
    if (!scale) return currentHour;
    const v = scale.getValueForPixel(x);
    if (typeof v === "number" && !isNaN(v)) {
      return Math.min(23, Math.max(0, Math.round(v)));
    }
    const s = String(v);
    const fromLabel = parseInt(s.split(":")[0], 10);
    if (!isNaN(fromLabel)) return Math.min(23, Math.max(0, fromLabel));
    const labels = chart.data.labels || [];
    const idx = labels.indexOf(s);
    if (idx >= 0) return idx;
    return currentHour;
  }

  function updateChartHourHighlight() {
    if (!timeSeriesChart) return;
    const idx = currentHour;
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
    const x = scaleX.getPixelForValue(formatHourLabel(currentHour));
    const left = x + (canvasRect.left - wrapRect.left);

    scrubber.style.left = `${left}px`;
    scrubber.style.top = `${chart.chartArea.top}px`;
    scrubber.style.bottom = `${canvas.height - chart.chartArea.bottom}px`;
    scrubber.hidden = false;
    scrubber.setAttribute("aria-hidden", "false");

    const labelEl = scrubber.querySelector(".chart-time-scrubber__label");
    if (labelEl) labelEl.textContent = formatHourLabel(currentHour);
  }

  function bindChartScrubberDrag() {
    if (chartScrubberBound) return;
    const scrubber = document.getElementById("chartTimeScrubber");
    const handle = scrubber && scrubber.querySelector(".chart-time-scrubber__handle");
    const wrap = document.querySelector(".time-series-chart-wrap");
    if (!handle || !wrap) return;
    chartScrubberBound = true;

    let dragging = false;

    const applyHourFromClientX = (clientX) => {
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
      setCurrentHour(hourAtChartPixel(timeSeriesChart, inX ? x : clampedX), {
        chartOnly: true
      });
    };

    const stopDrag = () => {
      if (!dragging) return;
      dragging = false;
      wrap.classList.remove("is-scrubbing");
    };

    const startDrag = (e) => {
      if (!timeSeriesChart) return;
      dragging = true;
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
      let nh = currentHour;
      if (e.key === "ArrowLeft") nh = Math.max(0, currentHour - 1);
      else if (e.key === "ArrowRight") nh = Math.min(23, currentHour + 1);
      else return;
      e.preventDefault();
      setCurrentHour(nh);
    });

    const moveDrag = (e) => {
      if (!dragging) return;
      applyHourFromClientX(e.clientX);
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
        formatHourLabel(currentHour)
      );
      if (Math.abs(x - lineX) > 14) return;
      dragging = true;
      wrap.classList.add("is-scrubbing");
      applyHourFromClientX(e.clientX);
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

  function setCurrentHour(h, options) {
    const opts = options || {};
    const nh = Math.min(23, Math.max(0, parseInt(h, 10) || 0));
    const hourChanged = currentHour !== nh;
    currentHour = nh;
    updateHourUi();
    if (hourChanged) {
      rebuildLinkMetrics();
      refreshMapStyles();
    }
    if (timeSeriesChart && selectedChartLinkId != null && opts.chartOnly) {
      updateChartHourHighlight();
      positionChartScrubber();
    } else {
      renderTimeSeriesChart();
    }
  }

  function getHourFromUrl() {
    const raw = new URLSearchParams(global.location.search).get("hour");
    if (raw == null || raw === "") return 8;
    const n = parseInt(raw, 10);
    if (isNaN(n) || n < 0 || n > 23) return 8;
    return n;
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
    const labels = Array.from({ length: 24 }, (_, i) => formatHourLabel(i));
    const baseS = getHourlySeries(selectedChartLinkId, "baseline");
    const planS = getHourlySeries(selectedChartLinkId, "plan");

    panel.classList.add("has-chart");
    if (placeholder) placeholder.hidden = true;
    if (wrap) wrap.hidden = false;
    if (titleEl) {
      titleEl.textContent = formatRoadName(link);
      titleEl.hidden = false;
    }

    const datasets = [];
    if (viewMode === "compare" && baseS) {
      datasets.push(
        {
          label: "基准流量",
          data: baseS.volume,
          borderColor: "#9b59d4",
          backgroundColor: "transparent",
          yAxisID: "yVolume",
          tension: 0.25,
          pointRadius: 0
        },
        {
          label: "方案流量",
          data: planS ? planS.volume : [],
          borderColor: "#6a1b9a",
          backgroundColor: "transparent",
          yAxisID: "yVolume",
          tension: 0.25,
          pointRadius: 0
        },
        {
          label: "基准速度",
          data: baseS.speed,
          borderColor: "#e57373",
          borderDash: [4, 4],
          yAxisID: "ySpeed",
          tension: 0.25,
          pointRadius: 0
        },
        {
          label: "方案速度",
          data: planS ? planS.speed : [],
          borderColor: "#c62828",
          yAxisID: "ySpeed",
          tension: 0.25,
          pointRadius: 0
        },
        {
          label: "基准延误",
          data: baseS.delay,
          borderColor: "#ffb74d",
          borderDash: [6, 4],
          yAxisID: "yDelay",
          tension: 0.25,
          pointRadius: 0
        },
        {
          label: "方案延误",
          data: planS ? planS.delay : [],
          borderColor: "#ef6c00",
          borderDash: [2, 2],
          yAxisID: "yDelay",
          tension: 0.25,
          pointRadius: 0
        }
      );
    } else if (planS) {
      datasets.push(
        {
          label: "流量",
          data: planS.volume,
          borderColor: "#2e7d32",
          yAxisID: "yVolume",
          tension: 0.25,
          pointRadius: 1
        },
        {
          label: "速度",
          data: planS.speed,
          borderColor: "#c62828",
          yAxisID: "ySpeed",
          tension: 0.25,
          pointRadius: 1
        },
        {
          label: "延误",
          data: planS.delay,
          borderColor: "#ef6c00",
          borderDash: [6, 4],
          yAxisID: "yDelay",
          tension: 0.25,
          pointRadius: 1
        }
      );
    }

    const idx = currentHour;
    datasets.forEach((ds) => {
      ds.pointRadius = (ds.data || []).map((_, i) => (i === idx ? 5 : 0));
      ds.pointHoverRadius = 6;
    });

    if (!datasets.length) {
      destroyTimeSeriesChart();
      return;
    }

    destroyTimeSeriesChart();
    timeSeriesChart = new Chart(canvas, {
      type: "line",
      data: { labels, datasets },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: { duration: 200 },
        interaction: { mode: "index", intersect: false },
        plugins: {
          legend: { position: "top", labels: { boxWidth: 12, font: { size: 11 } } }
        },
        scales: {
          x: { title: { display: true, text: "时刻" } },
          yVolume: {
            type: "linear",
            position: "left",
            title: { display: true, text: "流量" }
          },
          ySpeed: {
            type: "linear",
            position: "right",
            title: { display: true, text: "速度" },
            grid: { drawOnChartArea: false }
          },
          yDelay: {
            type: "linear",
            position: "right",
            title: { display: true, text: "延误 %" },
            grid: { drawOnChartArea: false }
          }
        },
        onResize: () => positionChartScrubber()
      }
    });

    bindChartScrubberDrag();
    requestAnimationFrame(() => {
      positionChartScrubber();
      updateChartHourHighlight();
    });
  }

  function selectLinkForChart(linkId) {
    if (selectedChartLinkId !== linkId) {
      hourlyCacheBaseline = {};
      hourlyCachePlan = {};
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
    const slider = document.getElementById("hourSlider");
    if (!slider) return;
    slider.addEventListener("input", () => {
      const h = parseInt(slider.value, 10);
      if (timeSeriesChart && selectedChartLinkId != null) {
        setCurrentHour(h, { chartOnly: true });
      } else {
        setCurrentHour(h);
      }
    });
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
        { label: `<${b1.toFixed(1)}%`, color: "#00aa00", min: -Infinity, max: b1 },
        {
          label: `${b1.toFixed(1)}–${b2.toFixed(1)}%`,
          color: "#cccc00",
          min: b1,
          max: b2
        },
        { label: `≥${b2.toFixed(1)}%`, color: "#cc0000", min: b2, max: Infinity }
      ];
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

  function updateActiveLegend() {
    activeLegendItemsPlan = computeDynamicLegendItems(planByLink, currentMetric);
    activeLegendItemsBaseline = computeDynamicLegendItems(
      baselineByLink,
      currentMetric
    );
    activeLegendItems = activeLegendItemsPlan;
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
    const src = dataSource === "baseline" ? baselineByLink : planByLink;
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

      let xEnd = 60;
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

  function resolvePlanEventTime() {
    if (planMeta && planMeta.event_time) {
      planEventTime = String(planMeta.event_time).trim();
      planEventTimeIsDefault = false;
      return;
    }
    planEventTime = `${String(currentHour).padStart(2, "0")}:00`;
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
        : { leftLinkId: null, topLinkId: null };

    const datasets = [];
    const warnings = [];

    function addSeries(linkId, role, label, color, dashed) {
      const pts = getIncidentSeries(simuNo, linkId, role);
      if (!pts.length) {
        warnings.push(`L${linkId} 无数据`);
        return;
      }
      datasets.push({
        label,
        data: pts,
        borderColor: color,
        backgroundColor: color,
        borderWidth: dashed ? 2 : 2.5,
        borderDash: dashed ? [6, 4] : [],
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
      false
    );

    if (
      upstream.leftLinkId != null &&
      upstream.leftLinkId !== upstream.topLinkId
    ) {
      addSeries(
        upstream.leftLinkId,
        "upstream_left",
        `上游-左 ${upstream.leftLinkId}`,
        "rgb(54, 162, 235)",
        true
      );
    } else if (upstream.leftLinkId != null) {
      addSeries(
        upstream.leftLinkId,
        "upstream_left",
        `上游 ${upstream.leftLinkId}`,
        "rgb(54, 162, 235)",
        true
      );
    }

    if (
      upstream.topLinkId != null &&
      upstream.topLinkId !== upstream.leftLinkId
    ) {
      addSeries(
        upstream.topLinkId,
        "upstream_top",
        `上游-上 ${upstream.topLinkId}`,
        "rgb(37, 99, 168)",
        true
      );
    }

    panel.classList.add("has-chart");
    if (placeholder) placeholder.hidden = true;
    if (wrap) wrap.hidden = false;
    if (footnote) footnote.hidden = false;
    if (subtitle) {
      subtitle.hidden = false;
      let sub = `${formatRoadName(link)} · 事故时刻 ${planEventTime}`;
      if (planEventTimeIsDefault) sub += "（默认）";
      if (warnings.length) sub += ` · ${warnings.join("；")}`;
      subtitle.textContent = sub;
    }

    destroyIncidentPropagationChart();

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
            min: -180,
            max: 180,
            title: {
              display: true,
              text: "相对事故发生时刻（分钟）"
            },
            ticks: { stepSize: 60 }
          },
          y: {
            title: { display: true, text: "速度 (km/h)" },
            beginAtZero: false
          }
        },
        plugins: {
          legend: { position: "top", labels: { boxWidth: 12 } },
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
    if (metric === "delay") return `${value.toFixed(2)}%`;
    if (metric === "volume") return value.toFixed(0);
    return value.toFixed(2);
  }

  function renderLegend(containerId, items) {
    const el = document.getElementById(containerId);
    if (!el) return;
    const cfg = LEGEND_CONFIG[currentMetric];
    const legendItems = items || activeLegendItems || cfg.items;
    el.innerHTML =
      `<h4>${cfg.title} · ${formatHourLabel(currentHour)}</h4>` +
      legendItems
        .map(
          (it) =>
            `<div class="legend-row"><span class="legend-swatch" style="background:${it.color}"></span><span>${it.label}</span></div>`
        )
        .join("");
  }

  function updateAllLegends() {
    if (viewMode === "compare") {
      renderLegend("legendBaseline", activeLegendItemsBaseline);
      renderLegend("legendPlan", activeLegendItemsPlan);
    } else {
      renderLegend("legendPlan");
    }
  }

  function updateCompareButton() {
    const btn = document.getElementById("btnCompare");
    if (!btn) return;
    const on = viewMode === "compare";
    btn.classList.toggle("active", on);
    btn.setAttribute("aria-pressed", on ? "true" : "false");
    const workspace = document.getElementById("mapWorkspace");
    if (workspace) workspace.classList.toggle("is-compare", on);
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
      pl.setStyle({ color: s.color, weight: s.weight, opacity: s.opacity != null ? s.opacity : 1 });
    });
  }

  function refreshMapStyles() {
    updateActiveLegend();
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
          const pl = L.polyline(latLngs, {
            color: style.color,
            weight: style.weight,
            opacity: style.opacity != null ? style.opacity : 1
          });
          pl.linkId = link.link_id;
          pl.on("click", (e) => {
            if (!isLinkInEvalArea(link.link_id)) return;
            L.DomEvent.stopPropagation(e);
            const popupSide =
              side === "baseline" ? "baseline" : "plan";
            selectLinkForChart(link.link_id);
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
    await drawLinksOnLayer(linkLayer, polylinePlan, "plan", map, "plan");
    renderEvalBboxOverlay(evalBboxLayerPlan);
    renderMeasureMarkers(markerPlan, mapPlan);
    if (boundsLatLng) map.fitBounds(boundsLatLng);
    scheduleMapResize();
  }

  function syncMapView(source, target, animate) {
    if (mapSyncLock || viewMode !== "compare" || !source || !target || source === target) {
      return;
    }
    const center = source.getCenter();
    const zoom = source.getZoom();
    if (target.getZoom() === zoom && target.getCenter().distanceTo(center) < 0.5) return;
    mapSyncLock = true;
    target.setView(center, zoom, { animate: !!animate });
    mapSyncLock = false;
  }

  /** 缩放过程中逐帧同步（与 Leaflet zoomanim 插帧一致） */
  function syncZoomAnim(source, target, e) {
    if (mapSyncLock || viewMode !== "compare" || !source || !target || !e) return;
    mapSyncLock = true;
    if (typeof target._animateToZoom === "function") {
      target._animateToZoom(e.zoom, e.center, e);
    } else {
      target.setView(e.center, e.zoom, { animate: true });
    }
    mapSyncLock = false;
  }

  function bindCompareMapSync() {
    if (!mapBaseline || !mapPlan) return;

    function bindPair(source, target) {
      source.on("zoomanim", (e) => syncZoomAnim(source, target, e));
      source.on("move", () => {
        if (mapSyncLock || source._animatingZoom) return;
        syncMapView(source, target, false);
      });
      source.on("zoomend", () => {
        if (mapSyncLock) return;
        syncMapView(source, target, false);
      });
    }

    bindPair(mapBaseline, mapPlan);
    bindPair(mapPlan, mapBaseline);
  }

  async function initCompareMaps() {
    const elBase = document.getElementById("mapBaseline");
    const elPlan = document.getElementById("mapPlan");
    const base = createMap(elBase);
    const plan = createMap(elPlan);
    mapBaseline = base.map;
    mapPlan = plan.map;
    layerBaseline = base.linkLayer;
    layerPlan = plan.linkLayer;
    evalBboxLayerBaseline = base.evalBboxLayer;
    evalBboxLayerPlan = plan.evalBboxLayer;
    markerPlan = plan.markerLayer;
    markerBaseline = base.markerLayer;
    polylineBaseline = {};
    polylinePlan = {};
    await Promise.all([
      drawLinksOnLayer(layerBaseline, polylineBaseline, "baseline", mapBaseline, "baseline"),
      drawLinksOnLayer(layerPlan, polylinePlan, "plan", mapPlan, "plan")
    ]);
    renderEvalBboxOverlay(evalBboxLayerBaseline);
    renderEvalBboxOverlay(evalBboxLayerPlan);
    renderMeasureMarkers(markerPlan, mapPlan);
    bindCompareMapSync();
    if (boundsLatLng) {
      mapSyncLock = true;
      mapBaseline.fitBounds(boundsLatLng);
      mapPlan.setView(mapBaseline.getCenter(), mapBaseline.getZoom(), { animate: false });
      mapSyncLock = false;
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
    evalBboxLayerPlan = evalBboxLayerBaseline = null;
    polylinePlan = {};
    polylineBaseline = {};
  }

  async function setViewMode(mode) {
    viewMode = mode;
    updateCompareButton();
    destroyTimeSeriesChart();
    destroyIncidentPropagationChart();
    destroyMaps();
    if (mode === "compare") {
      await initCompareMaps();
    } else {
      await initSingleMap();
    }
    refreshMapStyles();
    if (selectedChartLinkId != null) {
      renderTimeSeriesChart();
    }
    if (selectedIncidentLinkId != null) {
      renderIncidentPropagationChart();
    }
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
      });
    });
    const btnCompare = document.getElementById("btnCompare");
    if (btnCompare) {
      btnCompare.addEventListener("click", () => {
        const next = viewMode === "compare" ? "single" : "compare";
        setViewMode(next).catch((err) => {
          console.error(err);
          alert(err.message);
        });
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
          event_date: p.event_date || ""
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
      event_date: plan.event_date || ""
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
    planMeta = await loadPlan(simuNo);
    const measureRowsPre = await loadLinkMeasures(simuNo);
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

    const [linkRows, baseRows, planRows, incidentSpeedRows] = await Promise.all([
      loadCSV(BASE_LINK_CSV),
      loadCSV(BASELINE_CSV),
      loadPlanResultRows(planMeta.result_file),
      loadCSV(INCIDENT_SPEED_CSV).catch(() => [])
    ]);
    const measureRows = measureRowsPre;

    baseLinks = linkRows
      .map((row) => ({
        link_id: parseInt(row.link_id, 10),
        from_node: parseInt(row.from_node, 10),
        to_node: parseInt(row.to_node, 10),
        NUMLANES: row.NUMLANES ? parseInt(row.NUMLANES, 10) : 0,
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
    validateResultsRows(planRows, "方案结果");

    baselineRowsAll = baseRows;
    planRowsAll = planRows;
    sortedTimeints = parseSortedTimeints(
      baselineRowsAll.length ? baselineRowsAll : planRowsAll
    );
    currentHour = getHourFromUrl();
    hourlyCacheBaseline = {};
    hourlyCachePlan = {};
    rebuildLinkMetrics();

    linkMeasures = measureRows;
    incidentSpeedIndex = buildIncidentSpeedIndex(incidentSpeedRows);
    nodeToLinks =
      global.LinkTopology && baseLinks.length
        ? LinkTopology.buildNodeIndex(baseLinks)
        : null;
    resolvePlanEventTime();

    const allCoords = baseLinks.flatMap((l) => l.coords.map((p) => [p[1], p[0]]));
    boundsLatLng = L.latLngBounds(allCoords);

    document.getElementById("loadingBox").hidden = true;
    document.getElementById("mapStage").hidden = false;

    updateHourUi();
    bindTimeToolbar();
    bindToolbar();
    bindIncidentSelect();
    updateCompareButton();
    await setViewMode("single");
    const incidentLinks = getProhibitedIncidentLinks();
    if (incidentLinks.length > 0) {
      selectIncidentForPropagation(incidentLinks[0]);
    } else {
      updateIncidentSelect();
    }
  }

  global.MapResults = { bootstrap };
})(window);
