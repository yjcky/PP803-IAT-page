# PRD: 事故传播速度时序图（第三列）

| 字段 | 内容 |
|------|------|
| 版本 | 1.1 |
| 日期 | 2026-05-26 |
| 状态 | 已确认 |
| 功能 slug | incident-propagation-chart |

## 1. 概述

### 1.1 背景与问题

预测结果页（`index.html`）已具备：**路网地图**（第一区域）、**路段 24 小时时序折线图**（点击路段触发，位于地图下方第二区域）。用户提供的参考图 **「Incident Propagation」** 展示以 **事故发生时刻为原点（t=0）** 的相对时间轴，对比 **事故路段** 与 **上游路段** 的速度变化，并用浅色区域标出 **事故发生后 1 小时** 的影响时段。

当前页面 **缺少** 该「事故传播」视角：无法从措施点（⛔ 禁行/事故图标）一键查看事故前后数小时的速度曲线，也无法在布局上独立占一列，与全路段 24h 图区分。

### 1.2 目标

- 在 `index.html` 仪表盘增加 **第三列** 面板「事故传播」，展示相对事故起点的速度时序图（样式对齐参考图）。
- **X 轴**：相对事故发生时刻的分钟数，范围 **[-180, +180]**（前后各 3 小时）。
- **Y 轴**：速度（km/h）；**曲线**：仅使用 **当前方案** `link_results_{simu_no}` 的速度（不叠加基准）；事故路段（实线）+ **左邻、上邻各一条** 上游（虚线，若存在）。
- **高亮**：在 t=0 至 t=+60 分钟绘制浅色矩形（事故发生后 1 小时作用范围）。
- **交互**：用户点击地图上的 **事故措施图标**（`link_measures.is_prohibited=1` 的 Marker）时，第三列显示/更新该事故对应的图表；未选中时显示占位说明。

### 1.3 成功指标

| 指标 | 目标值 | 衡量方式 |
|------|--------|----------|
| 布局可见 | 1920×1080 下主区域布局合理 | 1920px 宽下地图与事故传播区同屏可见；页面可纵向滚动 |
| 时间窗正确 | X 轴 -180～+180，0 为事故时刻 | 目视 + 单测 `buildRelativeMinutesAxis` |
| 高亮区间 | 0～+60 分钟有底色 | 目视检查矩形与图例说明 |
| 点击响应 | 点 ⛔ 后 300ms 内出图 | 手动点击 3 个不同事故 link |
| 上游识别 | 左/上邻与参考拓扑一致 | 对 simu_no=1、15 固定 link 做快照对比 |

### 1.4 非目标（明确不做）

- **不替代** 现有「路段时序」24h 图（点击路段触发）；二者并存，职责分离。
- **不实现** 拥堵费 💰 图标点击出本图（仅 `is_prohibited` 事故点）。
- **不实现** 后端 API、实时仿真、写回 CSV。
- **不实现** 参考图中 Plotly 全套工具栏（缩放/套索等为 P2）；MVP 可用 Chart.js + 基础缩放或固定视窗。
- **不实现** 多方案批量对比（仅当前 `simu_no` 方案结果）。
- **不实现** 本图叠加 **基准** `link_results_0` 曲线（已确认：仅方案曲线）。
- **不实现** 延误/密度/流量三指标同屏（本图 **仅速度**）。

---

## 2. 用户与场景

### 2.1 目标用户

| 角色 | 描述 | 核心诉求 |
|------|------|----------|
| 交通分析师 | 评估事件影响传播 | 看事故点与上游在事故前后速度如何变化 |
| 演示人员 | 路演事故方案 | 点地图事故图标即可讲清「传播」故事 |

### 2.2 用户旅程（主路径）

```mermaid
flowchart LR
  A[plans.html 打开方案] --> B[index.html?simu_no=N]
  B --> C[地图显示事故 Marker]
  C --> D[点击 ⛔ 事故图标]
  D --> E[第三列显示事故传播速度图]
  E --> F[切换另一事故点]
  F --> E
```

1. 用户进入 `index.html?simu_no=1`（或 15 等多事故方案）。
2. 地图方案侧显示禁行/事故 Marker。
3. 用户点击某一 ⛔ → 第三列展示该 `link_id` 为 **事故路段** 的速度曲线，及 **左邻、上邻** 上游曲线；X 轴以 `plans.event_time`（或措施生效时刻）为 0。
4. 用户继续浏览地图时刻滑块时，第三列 **保持相对时间轴不变**（不随地图 `hour` 滑块平移整图，避免混淆）；可选 P1：在图上标出当前地图时刻对应竖线。

---

## 3. 功能需求

### 3.1 功能列表

| ID | 功能 | 优先级 | 说明 |
|----|------|--------|------|
| F-01 | 三列布局 | P0 | 宽屏：地图 \| 事故传播图；下方保留路段 24h 图 |
| F-02 | 事故 Marker 点击联动 | P0 | 仅 `is_prohibited` 触发 |
| F-03 | 相对时间速度曲线 | P0 | 事故路段 + 最多 2 条上游 |
| F-04 | 事故发生后 1h 高亮 | P0 | 矩形 shade t∈[0,60] |
| F-05 | 上游路段识别 | P0 | 基于几何：左邻、上邻 |
| F-06 | 多事故切换 | P1 | 第三列标题旁下拉，同参考图 Incident 下拉 |
| F-07 | 方案结果序列 | P0 | **仅**当前方案 `link_results_{simu_no}`，不叠加基准 |
| F-08 | 分钟级演示数据 | P0 | 见 §6.2；无则无法画出平滑曲线 |

---

## 4. 用户故事

### US-001: 三列布局与事故传播面板 — P0

**故事**  
作为 **交通分析师**，我希望在预测结果页右侧看到独立的「事故传播」图区域，以便与下方「路段 24 小时时序」区分。

**验收标准**

- [ ] AC1: Given 视口为 **1920×1080**（设计基准），When 进入 `index.html`，Then 主区域为 **至少两列**：左侧路网地图占主要宽度，右侧为 `#incidentPropagationPanel`（第三列）；下方仍为 `#timeSeriesPanel` 路段时序；页面**允许纵向滚动**。
- [ ] AC2: Given 视口宽度 &lt; 1280px，When 进入页面，Then 第三列与地图 **纵向堆叠**（地图 → 事故传播 → 路段时序），无横向溢出。
- [ ] AC3: When 未选中任何事故，Then 第三列显示占位文案（如「点击地图上事故图标查看传播时序」）。

**技术要求**

- 修改 `index.html`：在 `.results-dashboard` 内将首行改为 `grid-template-columns: minmax(0, 1fr) minmax(280px, 34%)`（数值可微调）；`#timeSeriesPanel` 保持 `grid-column: 1 / -1` 跨全宽。
- 新增 `css/results-map.css` 类：`.panel-incident-propagation`、`.incident-chart-wrap`。
- 面板标题：**事故传播**（或英文副标题 Incident Propagation，与参考图一致二选一，实现时统一）。

**依赖**

- 现有 `results-dashboard` 网格定义。

---

### US-002: 点击事故图标显示速度时序 — P0

**故事**  
作为 **演示人员**，我希望 **点击地图上的事故（禁行）图标** 即可在第三列看到该事故的速度传播图，以便讲解，而无需先找到对应路段折线。

**验收标准**

- [ ] AC1: Given 当前方案存在 `is_prohibited=1` 的 `link_measures` 行，When 用户点击方案地图上的 ⛔ Marker，Then 第三列图表更新且标题含 `link_id` 与道路名（`formatRoadName`）。
- [ ] AC2: When 用户点击 💰 拥堵费 Marker，Then **不** 切换事故传播图（可仍打开原费率弹窗）。
- [ ] AC3: When 用户点击普通路段折线，Then 仅更新下方 24h 路段时序，**不强制清除** 第三列已选事故图（除非产品确认需清除——MVP 保持独立）。
- [ ] AC4: Given 对比模式双地图，When 点击任一侧 ⛔，Then 第三列同样更新（以被点击 Marker 的 `link_id` 为准）。

**技术要求**

- 在 `js/map-results.js` 的 `renderMeasureMarkers` 中，对 `is_prohibited` 的 `marker.on("click")` 增加 `selectIncidentForPropagation(linkId)`，与现有 `selectLinkForChart`、`openMeasurePopup` 并存。
- 状态变量：`selectedIncidentLinkId`（与 `selectedChartLinkId` 分离）。

**依赖**

- US-001 面板 DOM。

---

### US-003: 相对时间轴与 ±3 小时速度曲线 — P0

**故事**  
作为 **交通分析师**，我希望横轴以 **事故发生时刻为 0**，前后各 3 小时共 6 小时窗内的速度曲线，以便对齐参考图「Time relative to incident start (minutes)」。

**验收标准**

- [ ] AC1: When 展示某事故，Then X 轴标签为「相对事故发生时刻（分钟）」，刻度范围 **-180 至 +180**（端点可留白 5% 边距）。
- [ ] AC2: Then 显示 **事故路段** 一条实线系列（建议红色，图例如 `L1（事故路段）` 或 `link_id` + 路名）。
- [ ] AC3: Then 对识别到的 **左邻**、**上邻** 各一条虚线系列（建议蓝色系，图例 `上游-左` / `upstream-上`）；若某方向无邻接 link，则不绘制该系列。
- [ ] AC4: Y 轴单位为 **km/h**，数据 **仅**来自当前方案 `link_results_{simu_no}.csv`（或 `incident_speed_series.csv` 中 `simu_no` 对应行）聚合后的 `SPEED(ALL)`；**不读取、不绘制** `link_results_0` 基准系列。
- [ ] AC5: Then 同图固定 **最多 3 条**方案曲线：事故 1 条实线 + 左邻虚线 + 上邻虚线（左、上各一条，已确认）。

**技术要求**

- 事故时刻 `t0`：优先 `plans.csv` 中当前方案的 `event_date` + `event_time`；缺失时回退 URL `hour` 对应日期的整点或常量 `08:00`（与 `map-results.js` 默认时刻一致），并在 UI 副标题注明「默认时刻」。
- 将绝对时间映射为 `minutes = (t - t0) / 60000`；仅保留 [-180, 180] 内采样点。
- 图表库：**Chart.js 4**（与现页一致）；单 Y 轴；X 为线性数值轴（非 category 24 点）。

**依赖**

- US-008 分钟级（或插值）数据管线。

---

### US-004: 事故发生后 1 小时高亮区域 — P0

**故事**  
作为 **交通分析师**，我希望在图上直观看到 **事故发生后 1 小时** 的影响时段，以便与参考图浅红矩形一致。

**验收标准**

- [ ] AC1: When 图表渲染，Then 在 X 轴 **0 至 +60 分钟** 绘制半透明矩形（建议 `rgba(255, 99, 132, 0.15)`），层级在曲线下方。
- [ ] AC2: Then 图例或面板脚注说明：「 shaded：事故发生后 1 小时」。
- [ ] AC3: When `t0` 导致 +60 分钟超出当日 24h 数据末尾，Then 矩形 **裁剪至可用数据末端**，不报错。

**技术要求**

- Chart.js `plugin` 自定义 `beforeDraw` 或使用 `chartjs-plugin-annotation`（若引入 CDN 需锁定版本）；优先轻量自定义 plugin 避免新依赖。

**依赖**

- US-003。

---

### US-005: 上游路段（左邻、上邻）识别 — P0

**故事**  
作为 **数据工程师**，我希望系统自动选出事故路段 **左侧与上方** 的相邻路段作为上游曲线，以便无需手工配置 `link_measures`。

**验收标准**

- [ ] AC1: Given `base_link_info.csv` 中事故 `link_id` 的 `wkt_geom`，When 计算邻接，Then **左邻** 定义为：与事故路段共享端点或距离 &lt; ε，且邻段几何中心 **X 坐标小于** 事故段中心的所有候选中取 **距离最近** 的一条；若无候选则左邻为空。
- [ ] AC2: **上邻** 定义为：同样邻接规则下，几何中心 **Y 坐标小于** 事故段中心（屏幕坐标系向上为 Y 减小，与 Leaflet `L.CRS.Simple` 一致）的最近一条。
- [ ] AC3: When 左邻与上邻为同一 `link_id`，Then 仅绘制一条上游曲线。
- [ ] AC4: When 上游 link 在 `link_results` 中无数据，Then 该系列省略并在副标题提示「上游 Lxxx 无数据」。

**技术要求**

- 在 `map-results.js` 或独立 `js/link-topology.js` 实现 `findUpstreamLinks(incidentLinkId, baseLinks)`，启动时基于 `baseLinks` 建索引（端点 → link 列表）以 O(1) 查邻。
- ε 默认：共享 `from_node`/`to_node` 即视为拓扑相邻；若无拓扑邻接，可用 WKT 端点距离 &lt; 1m 判断。
- 单元测试（可选脚本）：对 simu_no=1 的 `link_id=1`、simu_no=15 的中央网格事故点输出期望左/上邻 id 快照。

**依赖**

- `base_link_info.csv` 已加载。

---

### US-006: 多事故点切换下拉 — P1

**故事**  
作为 **分析师**，当方案含 **多个事故点**（如 simu_no=15）时，我希望在第三列用下拉切换事故，而不必每次都点地图。

**验收标准**

- [ ] AC1: Given 当前 `simu_no` 有 ≥2 条 `is_prohibited=1` 措施，When 第三列已显示图表，Then 标题栏右侧出现下拉，每项文案为 **`{link_id} · {路名}`**（不重复展示相同的 `event_time`）。
- [ ] AC2: When 用户切换下拉项，Then 曲线与上游、高亮区同步更新。
- [ ] AC3: When 仅 1 个事故点，Then 隐藏下拉或禁用。

**技术要求**

- 下拉变更调用同一 `selectIncidentForPropagation(linkId)`。

**依赖**

- US-002、US-003。

---

### US-007: 分钟级时序数据生成（演示） — P0

**故事**  
作为 **演示数据工程师**，我希望有 **≤5 分钟步长** 的速度序列覆盖事故前后 3 小时，以便曲线平滑且满足 ±180 分钟窗口，而不是仅 7 个整点。

**验收标准**

- [ ] AC1: When 运行数据生成脚本，Then 为每个含事故的方案，至少为 **事故 link + 其左/上邻** 输出 `[-180, +180]` 分钟内、步长 **5 分钟**（共 73 点）的 `SPEED` 序列（可写入扩展现有 CSV 或新文件 `data/incident_speed_series.csv`）。
- [ ] AC2: Then 事故时刻附近速度 **低于** 前后常态（与参考图形态一致：t=0 附近骤降，约 30～60 分钟后恢复）。
- [ ] AC3: Then 上游曲线整体低于事故段或滞后下降（传播延迟可合成 5～15 分钟）。
- [ ] AC4: When 前端 `fetch` 该数据，Then 首屏额外请求 &lt; 200KB（单方案几条 link）。

**技术要求**

- 新增脚本如 `scripts/gen_incident_speed_series.py`：输入 `plans.csv`、`link_measures.csv`、`link_results_{N}.csv`（取 `t0` 小时邻域作锚点）、`base_link_info.csv`。
- CSV 建议列：`simu_no`, `link_id`, `role`（`incident`/`upstream_left`/`upstream_top`）, `offset_min`, `speed_kmh`；或宽表 `speed_m_-180`…`speed_m_180`（实现取一种并写入 DATA_CSV.md）。
- 若 MVP 暂用 **1 小时步长**：仅 7 点折线，须在 US-003 AC 中降级验收并标注 **技术债**——本 PRD 默认 **P0 要求 5 分钟步长**。

**依赖**

- 现有 `gen_link_results_timeseries.py` 与 24h 基准。

---

## 5. 非功能需求

| 类别 | 要求 |
|------|------|
| 性能 | 选中事故后图表渲染 &lt; 200ms；邻接计算在路网加载时一次性完成 |
| 可用性 | 色盲友好：事故/上游除颜色外区分线型（实/虚）；高亮区附带文字说明 |
| 兼容性 | Chrome/Edge 最新两版；目标分辨率 **1920×1080**（允许纵向滚动，见 docs/PRD.md §9.1） |
| 可维护性 | 第三列逻辑集中在 `map-results.js` 或 `js/incident-propagation.js`，不复制 `map-overview.js` |

---

## 6. 技术说明

### 6.1 架构与集成

```mermaid
flowchart TB
  subgraph index [index.html]
    Map[地图 + Measure Markers]
    Col3[#incidentPropagationPanel]
    Bottom[#timeSeriesPanel 24h]
  end
  subgraph data [data/]
    Plans[plans.csv event_time]
    Measures[link_measures.csv]
    Base[base_link_info.csv]
    Series[incident_speed_series.csv 或扩展 results]
  end
  Map -->|click prohibited| Col3
  Plans --> Col3
  Measures --> Col3
  Base -->|upstream| Col3
  Series --> Col3
  Map -->|click link| Bottom
```

- **页面**：仅 `index.html` + `js/map-results.js`（或拆分模块）+ `css/results-map.css`。
- **与现有功能关系**：地图 `hour` 滑块驱动着色；事故传播图 **独立时间基准**（相对 t0），默认不随滑块重算 X 轴。

### 6.2 数据模型（概要）

| 实体 | 来源 | 用途 |
|------|------|------|
| `t0` | `plans.event_date` + `event_time` | X=0 |
| 事故 `link_id` | `link_measures` where `is_prohibited=1` | 实线系列 |
| 上游 link | 几何算法 | 虚线系列 |
| 速度序列 | 新 CSV 或从 results 插值 | Y 值 |

**与现有 `link_results_*.csv` 关系**：24×`TIMEINT` 为全日快照；本功能需要 **以 t0 为中心的 6 小时窗、细粒度** 序列。优先 **专用 incident 序列文件** 避免膨胀全量 results。

### 6.3 API / 接口（概要）

| 方法 | 路径 | 说明 |
|------|------|------|
| GET | `data/incident_speed_series.csv` | 演示用相对分钟速度（建议） |
| GET | `data/plans.csv` | 读取 `event_time` |
| GET | `data/link_measures.csv` | 事故点列表 |

---

## 7. 依赖、风险与假设

| 类型 | 描述 | 缓解措施 |
|------|------|----------|
| 假设 | 用户所称「第三列」指 `index.html` 预测结果页右侧栏 | 若实为 `plans.html` 路网页，需迁移 DOM 至 `#mapLayout` 第三栏并复用本 PRD 图表逻辑 |
| 假设 | 「事故图标」= 现有 ⛔ `is_prohibited` Marker | 若需独立 SVG 图标，仅改 `measure-marker` 样式 |
| 风险 | 现有仅 24 整点数据，无法满足 ±3h 平滑曲线 | US-007 生成 5min 数据；短期可 7 点折线并标「低分辨率」 |
| 风险 | 网格路网左/上邻定义在复杂立交处歧义 | 拓扑共享节点优先；歧义时取距离最近并记录日志 |
| 依赖 | Chart.js 4、Leaflet 1.7.1 | 已存在 |
| 依赖 | `plans.event_time` 填写 | 缺省时用 URL `hour` 并提示 |

---

## 8. 里程碑（建议）

| 阶段 | 范围 | 交付物 |
|------|------|--------|
| MVP | US-001～005、007、US-003 方案曲线 | 三列 UI + 点击 ⛔ + 5min 数据 + 高亮 |
| V1 | US-006、地图时刻竖线 | 下拉 + 当前时刻标注线 |
| V2 | Plotly 式工具栏、导出 PNG | 可选 CDN |

---

## 9. 已确认决策（2026-05-26）

| # | 问题 | 决策 |
|---|------|------|
| D1 | 曲线数据来源 | **仅方案曲线**：使用当前 `simu_no` 的 `link_results_N` / `incident_speed_series`，不叠加基准 `link_results_0` |
| D2 | 上游条数 | **左 + 上两条**：左邻、上邻各一条虚线；若某侧无邻接则省略该系列；左上与同一 `link_id` 时只绘一条 |
| D3 | 多事故下拉文案 | 每项 **`{link_id} · {路名}`**（`formatRoadName`）；方案级 `event_time` 相同也不重复写时间 |

## 10. 开放问题

（暂无）

---

## 11. 参考 UI（验收对照）

| 元素 | 参考图 | 本 PRD |
|------|--------|--------|
| 标题 | Incident Propagation | 事故传播 |
| X 轴 | Time relative to incident start (minutes) | 相对事故发生时刻（分钟） |
| X 范围 | 约 -125～+175 | **-180～+180**（用户要求 ±3h） |
| 高亮 | 0～约 +55 min 浅红 | **0～+60 min**（用户要求 1h） |
| 事故线 | L1 solid red | 事故路段实线 |
| 上游线 | L0 dashed blue（参考为 1 条） | **左邻 + 上邻** 各一条虚线（方案速度） |
| 数据 | — | **仅方案**，无基准叠加 |
| 触发 | 下拉选 Incident | **点击 ⛔**；下拉为 P1 |
