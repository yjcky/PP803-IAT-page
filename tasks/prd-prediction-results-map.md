# PRD: 预测结果地图展示页（第三页）

| 字段 | 内容 |
|------|------|
| 版本 | 1.0 |
| 日期 | 2026-05-25 |
| 状态 | 草案 |
| 功能 slug | prediction-results-map |

## 1. 概述

### 1.1 背景与问题

项目已完成 **方案管理**（`plans.html`）与 **路网页措施配置**（新建/编辑模式 + `link_measures.csv`）。用户已将虚拟基准路况 `data/link_results_0.csv` 与事故预测结果 `data/link_results_1.csv` 放入 `data/`，但 **尚无独立页面** 将结果以地图方式可视化对比。

`plans.html` 中「预测测试」「打开」已预留跳转 `index.html?simu_no=`，当前为 Toast 占位。需交付 **第三页** `index.html`：默认单屏展示预测结果，可切换双屏对比基准与方案，并叠加措施点与路段前后指标。

### 1.2 目标

- 新增 `index.html`，通过 `?simu_no=N` 加载方案 `result_file`（如 `link_results_1.csv`）与基准 `link_results_0.csv`。
- 左上工具栏切换 **流量 / 密度 / 速度 / 延误** 四类参数，路网按 [docs/PRD.md](../docs/PRD.md) §6.2 配色重绘。
- **默认单视图**（仅预测/方案结果）；左上提供按钮切换 **单视图 ↔ 对比视图**（左基准、右方案，标签对齐参考图）。
- 地图 **左下角图例** 随当前参数切换（各指标独立区间与色标；速度可选用五档路况别名展示）。
- 在方案地图上展示 **`link_measures.csv`** 措施点（禁行 / 拥堵费等图标区分）。
- 点击路段浮层展示：**道路名称**、当前参数下 **实施措施前（基准）** 与 **实施后（预测）** 数值。
- 补齐 `data/link_measures.csv` 演示数据，使 `simu_no=1` 与 `link_results_1.csv`、路网 `link_id` 可关联。

### 1.3 成功指标

| 指标 | 目标值 | 衡量方式 |
|------|--------|----------|
| 页面可访问 | `http.server` 下 200 | 访问 `index.html?simu_no=1` 无白屏 |
| 数据加载 | 三路 CSV 成功 | 控制台无 fetch 失败；路网可见 |
| 单/对比切换 | 默认单屏；一键双屏 | 布局与标签「基准模型」「交通组织方案」正确 |
| 参数切换 | 4 指标均可切换 | 路段颜色与图例同步更新 |
| 措施点 | simu_no 有措施的路段可见标记 | 与 `link_measures` 行数一致 |
| 路段信息 | 点击任意有结果路段 | 浮层含路名 + 前后数值 |
| 方案闭环 | 从 plans 可进入 | 「预测测试」「打开」跳转生效 |

### 1.4 非目标（明确不做）

- **不实现** 大模型/仿真计算、结果文件生成。
- **不实现** [docs/PRD.md](../docs/PRD.md) §4.4 底部全网 KPI 表、四指标影响度面板、左右地图 pan/zoom 同步（另立 P1/P2）。
- **不实现** 右侧「绝对值 | 与基准差值」差值着色模式（本版仅绝对值着色；差值模式 P2）。
- **不实现** `scenarios.csv` 加载与蓝线高亮总览（本页直达结果视图，无 V3 第 1 屏）。
- **不实现** 后端 API、写回 `link_results_*.csv`。
- **不实现** 独立中文路名表；道路名称沿用 `路段 {link_id}（节点 A → B）`。

---

## 2. 用户与场景

### 2.1 目标用户

| 角色 | 描述 | 核心诉求 |
|------|------|----------|
| 交通分析师 | 评估事件方案效果 | 直观看到措施前后路网指标变化 |
| 演示人员 | 路演方案 | 单屏讲预测结果，一键切对比说服力强 |

### 2.2 用户旅程（主路径）

```mermaid
flowchart LR
  A[plans.html 选中方案] -->|预测测试 / 打开| B[index.html?simu_no=N]
  B --> C[单视图: 仅方案结果地图]
  C -->|切换对比| D[双视图: 基准 + 方案]
  C --> E[切换流量/密度/速度/延误]
  D --> E
  E --> F[点击路段查看前后数值]
  C --> G[查看措施点标记]
```

1. 用户在 `plans.html` 创建/选中 `simu_no=1` 的方案，点击「预测测试」或（已测试时）「打开」。
2. 进入 `index.html?simu_no=1`，页面加载路网、`link_results_0.csv`、`link_results_1.csv`、`link_measures`（simu_no=1）。
3. 默认 **单视图**：全宽地图展示预测结果着色；左上显示当前参数与「对比视图」开关。
4. 用户切换参数图标 → 路段颜色与左下图例更新。
5. 用户打开对比视图 → 左右分屏，左「基准模型」、右「交通组织方案」；措施点仅在右侧（或两侧均显示基准灰线、右侧带标记，以实现为准，见 US-005）。
6. 用户点击路段 → 浮层显示道路名称及该参数实施前后值。

---

## 3. 功能需求

### 3.1 功能列表

| ID | 功能 | 优先级 | 说明 |
|----|------|--------|------|
| F-01 | 页面与路由 | P0 | 新建 `index.html`，解析 `simu_no`，读 `plans.csv` 得 `result_file` |
| F-02 | 结果数据加载与聚合 | P0 | 加载 `link_results_0` + 方案结果；按 DATA_CSV §5.3 聚合到 link 级 |
| F-03 | 路网绘制与着色 | P0 | `base_link_info.csv` + 当前指标绝对值配色（PRD §6.2） |
| F-04 | 参数切换工具栏 | P0 | 左上圆形/图标按钮：流量、密度、速度、延误 |
| F-05 | 单视图 / 对比视图 | P0 | 默认单视图；按钮切换；对比时 50/50 分屏与角标 |
| F-06 | 动态图例 | P0 | 主地图左下角浮层；随 `currentMetric` 切换内容与色块 |
| F-07 | 措施点标记 | P0 | 读取 `link_measures`（当前 simu_no）；路段中点 Marker |
| F-08 | 路段点击信息浮层 | P0 | 路名 + 基准值 + 方案值（当前参数） |
| F-09 | link_measures 演示数据 | P0 | 仓库 `data/link_measures.csv` 含 simu_no=1 样例行 |
| F-10 | plans 入口打通 | P0 | `runPredictionTest`、`openPlan` 跳转 index |
| F-11 | 地图模块复用/抽取 | P1 | 复用 `js/map-overview.js` 的 parseWKT/CSV；可增 `js/map-results.js` |
| F-12 | 差值着色模式 | P2 | 方案侧相对基准红升绿降（PRD §6.3） |
| F-13 | 双图平移缩放同步 | P2 | 对比视图联动 |

### 3.2 界面线框（ASCII）

**单视图（默认）**

```
┌──────────────────────────────────────────────────────────────┐
│ [流量][密度][速度][延误]  [□ 对比视图]                        │
├──────────────────────────────────────────────────────────────┤
│  ┌ 交通组织方案 ─────────────────────────────────────────┐   │
│  │                    Leaflet 地图                        │   │
│  │              （路段按当前参数着色）                      │   │
│  │                    ⛔ 💰 措施点                         │   │
│  └──────────────────────────────────────────────────────┘   │
│  ┌ 图例（当前指标区间） ─┐                                    │
│  └─────────────────────┘                                    │
└──────────────────────────────────────────────────────────────┘
```

**对比视图**

```
┌──────────────────────────────────────────────────────────────┐
│ [流量][密度][速度][延误]  [■ 对比视图]                        │
├──────────────────────────┬───────────────────────────────────┤
│ [基准模型]               │ [交通组织方案]                     │
│  Leaflet（link_results_0）│  Leaflet（link_results_N）       │
│  图例（左下角）           │  措施点 + 点击浮层                │
└──────────────────────────┴───────────────────────────────────┘
```

---

## 4. 用户故事

### US-001: 结果页路由与数据加载 — P0

**故事**  
作为分析师，我希望从 URL 打开指定方案的预测结果页，以便无需手动选文件即可查看对应仿真输出。

**验收标准**

- [ ] AC1: Given `data/plans.csv` 含 `simu_no=1` 且 `result_file=link_results_1.csv`，When 访问 `index.html?simu_no=1`，Then 页面标题或副标题展示方案名称（来自 `plans.name`）。
- [ ] AC2: When 页面初始化，Then 成功 `fetch` `base_link_info.csv`、`link_results_0.csv`、`link_results_1.csv`（或 plans 指定文件）；失败时展示可读错误而非白屏。
- [ ] AC3: Given 缺少 `simu_no` 参数，When 打开 `index.html`，Then 默认 `simu_no=1` 或提示选择方案（二选一，实现时优先默认 1 并 console 提示）。
- [ ] AC4: Given `simu_no` 在 plans 中不存在，When 加载，Then 显示「未找到方案」类提示。

**技术要求**

- 解析 `URLSearchParams` 得 `simu_no`；读取 `data/plans.csv`（与 `plans.html` 相同解析逻辑，可抽公共函数或内联复用）。
- 基准文件固定 `data/link_results_0.csv`（对应 `SIMU_NO=0`）；方案文件取 `plan.result_file`。
- 结果按 [docs/DATA_CSV.md](../docs/DATA_CSV.md) §5.3：`VOLUME` 求和；`DENSITY`/`SPEED`/`DELAYREL` 按段长加权；`DELAYREL` 解析 `%` 为数值。
- `TIMEINT`：若 CSV 仅一种时段（如 `0-3600`），使用该时段；多时段时取首条或配置常量（MVP 取文件内第一条 distinct）。

**依赖**

- `data/link_results_0.csv`、`data/link_results_1.csv` 已就位
- `data/plans.csv`

---

### US-002: 参数切换与路网着色 — P0

**故事**  
作为分析师，我希望在左上角切换流量、密度、速度、延误，以便从不同维度观察预测路况。

**验收标准**

- [ ] AC1: Given 地图已加载，When 用户点击「速度」，Then 所有路段颜色按 [docs/PRD.md](../docs/PRD.md) §6.2 速度区间更新（≥120 绿 … &lt;20 红）。
- [ ] AC2: When 切换至「密度」「延误」「流量」，Then 着色分别遵循 §6.2 对应表（流量可用紫色系+线宽）。
- [ ] AC3: When 切换参数，Then 当前选中按钮有高亮态；切换耗时在演示数据量下可接受（&lt; 2s 重绘或增量更新）。
- [ ] AC4: Given 某 link 无结果数据，When 着色，Then 显示默认灰色细线，不参与图例极值计算。

**技术要求**

- 内部状态 `currentMetric`: `volume` | `density` | `delay` | `speed`。
- CSV 字段映射：`VOLUME(ALL)`、`DENSITY(ALL)`、`DELAYREL(ALL)`、`SPEED(ALL)`。
- 聚合后存入 `Map<linkId, { baseline, plan }>` 结构供着色与浮层复用。
- Leaflet `L.CRS.Simple`；坐标解析复用 `map-overview.js` 的 `parseWKT`（支持 `MultiLineString`）。

**依赖**

- US-001

---

### US-003: 动态图例（左下角） — P0

**故事**  
作为演示人员，我希望左下角图例随当前参数变化，以便观众理解颜色含义。

**验收标准**

- [ ] AC1: When `currentMetric=speed`，Then 左下角图例展示速度区间与色块（可与截图一致增加中文别名：如 ≥120「畅通」、80–120「基本畅通」等，别名 optional）。
- [ ] AC2: When `currentMetric=density`，Then 图例展示 0–20 / 20–40 / 40–80 / 80–120 / ≥120 等 §6.2 区间。
- [ ] AC3: When 切换参数，Then 图例标题与条目在 200ms 内更新，且 `z-index` ≥ 2000（高于 Leaflet pane）。
- [ ] AC4: Given 对比视图，Then 图例锚定在 **左侧地图** 或 **单地图容器** 左下角（不遮挡右上工具栏）。

**技术要求**

- 图例 DOM：`.map-legend`，绝对定位 `bottom: 12px; left: 12px`。
- 图例配置表驱动：`LEGEND_CONFIG[metric] = [{ label, color, min, max }]`，与着色函数共用阈值，避免双份常量。

**依赖**

- US-002

---

### US-004: 单视图与对比视图切换 — P0

**故事**  
作为分析师，我希望默认只看预测结果，需要时再打开基准对比，以便汇报时先聚焦方案效果。

**验收标准**

- [ ] AC1: When 首次进入页面，Then 为 **单视图**：仅一个地图容器占满主区域，展示 **方案/预测** 结果（`link_results_N`）。
- [ ] AC2: When 用户点击「对比视图」开关，Then 布局变为左右 50%：左标签 **「基准模型」**（`link_results_0`），右标签 **「交通组织方案」**（`link_results_N`）。
- [ ] AC3: When 再次关闭对比，Then 恢复单视图且保留当前 `currentMetric` 与地图视野（fitBounds 可重新执行）。
- [ ] AC4: When 处于对比视图，Then 左右地图均按当前参数绝对值着色（非差值模式）。

**技术要求**

- 状态 `viewMode`: `single` | `compare`。
- 单视图：一个 Leaflet 实例；对比视图：两个实例（`mapBaseline`, `mapPlan`），或单实例双图层（优先双实例便于角标与图例锚定）。
- 工具栏按钮文案：`对比视图` / `单视图` 或图标+aria-label。
- 面板角标样式：参考截图蓝色胶囊标签 `position: absolute; top: 8px; left: 8px`。

**依赖**

- US-001、US-002

---

### US-005: 措施点展示 — P0

**故事**  
作为分析师，我希望在方案地图上看见禁行、拥堵费等措施位置，以便将空间措施与指标变化对应。

**验收标准**

- [ ] AC1: Given `link_measures.csv` 含 `simu_no=1, link_id=100` 且 `is_prohibited=1`，When 加载 `simu_no=1`，Then 在 link 100 路段中点显示 **禁行** 类图标（如 ⛔ 或红色禁止符号）。
- [ ] AC2: Given `has_congestion_fee=1`，Then 显示 **拥堵费** 类图标（如 💰）；同路段同时具备时叠加或优先级：禁行优先（产品可定）。
- [ ] AC3: When **单视图**，Then 措施点显示在该单地图上；When **对比视图**，Then 措施点仅显示在 **右侧方案地图**（与参考图一致）。
- [ ] AC4: Given 某 `link_id` 无几何，When 渲染措施点，Then 跳过并在 console 警告，不阻断整图。

**技术要求**

- 措施来源：优先 `fetch('data/link_measures.csv')`；若存在与 `plans.html` 相同 `localStorage` 键 `pp803-plans-v1` 中 `linkMeasures`，可选合并（MVP 以 CSV 为准，localStorage 为 P1 增强）。
- 过滤：`allLinkMeasures.filter(m => m.simu_no === currentSimuNo)`。
- Marker 使用 `L.divIcon` 或 PNG sprite；`z-index` 高于折线。
- 坐标：路段折线中点（与 `map-overview.js` `getLatLngForLink` 一致）。

**依赖**

- US-001、F-09 演示数据

---

### US-006: 点击路段 — 道路名称与前后指标 — P0

**故事**  
作为分析师，我希望点击路段后看到道路名称以及当前参数在措施前后的数值，以便量化方案影响。

**验收标准**

- [ ] AC1: When 用户点击某路段，Then 在点击位置附近出现白色浮层，包含：**道路名称**（`路段 {id}（节点 {from} → {to}）`）、**参数中文名**、**实施前**（基准 aggregated 值）、**实施后**（方案 aggregated 值）。
- [ ] AC2: When 用户切换参数后再次点击同路段，Then 浮层中前后数值更新为新区间 metric 的值，路名不变。
- [ ] AC3: Given 基准与方案值相同，Then 仍展示两项（允许展示「无变化」或相同数字）。
- [ ] AC4: Given 缺省数据（如 `SPEED` 为空），Then 显示「—」；浮层 `z-index` ≥ 2500。

**技术要求**

- 道路名称复用 `plans.html` 中 `formatRoadName(link)` 规则（可抽到 `js/road-format.js` 或复制最小函数）。
- 数值格式：速度/密度/流量保留 1–2 位小数；延误带 `%` 时保留百分号展示。
- 对比视图：点击 **左侧** 仅显示基准值+路名；点击 **右侧** 显示完整前后对比（推荐）；或两侧点击均显示前后（实现时采用右侧完整、左侧仅基准，并在 AC 中写死）。
- 使用 Leaflet `L.popup` 或自定义 `L.Tooltip` permanent=false。

**依赖**

- US-001、US-002

---

### US-007: link_measures.csv 演示数据关联 — P0

**故事**  
作为开发者，我希望仓库内 `link_measures.csv` 与 `simu_no=1` 及真实 `link_id` 对齐，以便克隆仓库即可演示措施点与方案 1。

**验收标准**

- [ ] AC1: `data/link_measures.csv` 至少包含 **2 行** `simu_no=1` 记录，其 `link_id` 均存在于 `base_link_info.csv` 且出现在 `link_results_1.csv` 的 `LINK_ID` 中。
- [ ] AC2: 样例中至少一行 `is_prohibited=1` 含 `prohibited_lanes`；至少一行 `has_congestion_fee=1` 含 `fee_amount`（可同 link 不同行，或分两 link）。
- [ ] AC3: `plans.csv` 中 `simu_no=1` 的 `result_file` 为 `link_results_1.csv`（已满足则不改）。
- [ ] AC4: 文档 [docs/DATA_CSV.md](../docs/DATA_CSV.md) §7 无需改字段，仅在 README 或 data/README 增加一句「结果页演示用 simu_no=1」。

**技术要求**

- 建议选用在 WKT 视野内较集中的 `link_id`（如 1、2 或用户已配置措施的路段）；禁止编造不存在的 `link_id`。
- 若 `link_results_0` 与 `link_results_1` 数值相同，演示仍可验收 UI；鼓励后续替换为差异明显的虚拟数据。

**依赖**

- 无

---

### US-008: plans.html 入口跳转 — P0

**故事**  
作为用户，我希望在方案页一键进入预测结果，以便形成「配置 → 预测 → 查看」闭环。

**验收标准**

- [ ] AC1: When 用户在新建/编辑模式点击「预测测试」，Then 跳转 `index.html?simu_no={mapEditingSimuNo}`（不再 Toast「开发中」）。
- [ ] AC2: When 用户在列表选中 `status=tested` 方案并点击「打开」，Then 跳转 `index.html?simu_no={simu_no}`（已有逻辑保持）。
- [ ] AC3: When `status=untested` 点击打开，Then 仍提示未测试（或产品改为允许查看虚拟结果，本 PRD **维持** 未测试不可打开，预测测试走编辑态入口）。

**技术要求**

- 修改 `plans.html` 中 `runPredictionTest()`：`window.location.href = 'index.html?simu_no=' + mapEditingSimuNo`。
- `index.html` 不依赖 localStorage 即可用仓库 CSV 演示；与 plans 存储合并为 P1。

**依赖**

- US-001

---

### US-009: 地图脚本结构与性能 — P1

**故事**  
作为维护者，我希望结果页绘图逻辑独立可测，以便不膨胀 `plans.html` 且与 V3 逻辑一致。

**验收标准**

- [ ] AC1: 新增 `js/map-results.js`（或等价模块）导出初始化函数，供 `index.html` 调用。
- [ ] AC2: `parseWKT`、`parseCSV`、`loadCSV` 与 `map-overview.js` 行为一致，避免重复实现第三份。
- [ ] AC3: 路网折线分批渲染（如每批 200 条）或 requestAnimationFrame，3759 路段首屏 &lt; 5s 可交互。

**技术要求**

- `index.html` 引入 Leaflet 1.7.1 CDN（与 `plans.html` 版本一致）。
- 可选：将 `parseWKT`/CSV 抽到 `js/csv-geo.js` 供两页共用（P1 重构，非 MVP 阻塞）。

**依赖**

- US-001 ~ US-006

---

## 5. 非功能需求

| 类别 | 要求 |
|------|------|
| 性能 | 3759 路段 + 2 份结果聚合；首屏可渐进渲染；参数切换 &lt; 2s |
| 安全 | 纯静态页，无上传；仅 fetch 同源 CSV |
| 可用性 | 工具栏图标带 `title`/aria；对比开关状态可见 |
| 兼容性 | Chrome / Edge 最新；`python -m http.server` 访问，禁止 `file://`；目标分辨率 **1920×1080**（允许纵向滚动，见 docs/PRD.md §9.1） |
| 可维护性 | 配色阈值与图例共用配置；metric / viewMode 集中管理 |

---

## 6. 技术说明

### 6.1 架构与集成

```mermaid
flowchart TB
  Plans[plans.html] -->|?simu_no=N| Index[index.html]
  Index --> BL[base_link_info.csv]
  Index --> R0[link_results_0.csv]
  Index --> RN[link_results_N.csv]
  Index --> LM[link_measures.csv]
  Index --> PL[plans.csv]
  Index --> MR[js/map-results.js]
  MR --> MO[js/map-overview.js 复用 parseWKT]
```

- **页面**：`index.html`（第三页 / 地图对比页）。
- **入口**：`plans.html` → `index.html?simu_no={n}`。
- **Leaflet**：`L.CRS.Simple`，与现有路网页一致。

### 6.2 数据模型（概要）

| 实体 | 来源 | 用途 |
|------|------|------|
| `baseLinks[]` | `base_link_info.csv` | 折线几何、路名、LEVEL |
| `baselineByLink` | `link_results_0.csv` 聚合 | 左图 / 实施前数值 |
| `planByLink` | `link_results_N.csv` 聚合 | 右图 / 实施后数值 |
| `measures[]` | `link_measures.csv` 过滤 simu_no | Marker |
| `planMeta` | `plans.csv` 按 simu_no | 标题、result_file 路径 |

**link_measures.csv 演示样例（写入仓库）**

```csv
simu_no,link_id,is_prohibited,prohibited_lanes,has_congestion_fee,fee_amount
1,1,1,"1,2",0,
1,2,0,,1,3.5
```

（实现时确认 link_id 1、2 在路网与结果中存在；若不存在则替换为有效 id。）

### 6.3 API / 接口（概要）

| 方法 | 路径 | 说明 |
|------|------|------|
| GET | `index.html?simu_no=N` | 结果展示页 |
| fetch | `data/plans.csv` | 解析方案元数据 |
| fetch | `data/base_link_info.csv` | 路网 |
| fetch | `data/link_results_0.csv` | 基准结果 |
| fetch | `data/{result_file}` | 方案结果 |
| fetch | `data/link_measures.csv` | 措施点 |

---

## 7. 依赖、风险与假设

| 类型 | 描述 | 缓解措施 |
|------|------|----------|
| 风险 | `link_results_0` 与 `_1` 数值相同，演示对比不明显 | 后续替换差异化虚拟数据；UI 仍可验收 |
| 风险 | 3759 路段双屏内存与渲染压力 | 分批渲染、单视图默认 |
| 假设 | 基准恒为 `link_results_0.csv` | 与 DATA_CSV、PRD 一致 |
| 假设 | 道路名称无独立 CSV | 沿用节点拼接 |
| 假设 | 图例随参数切换（用户已确认） | §6.2 配置表驱动 |
| 依赖 | Leaflet 1.7.1、现有 CSV 规范 | AGENTS.md、DATA_CSV.md |
| 依赖 | `plans.html` 跳转改造 | US-008 |

---

## 8. 里程碑（建议）

| 阶段 | 范围 | 交付物 |
|------|------|--------|
| MVP | US-001 ~ US-008（P0） | `index.html`、`js/map-results.js`、`link_measures.csv` 样例、plans 跳转 |
| V1 | US-009 + localStorage 措施合并 | 性能与数据与 plans 同步 |
| V2 | F-12、F-13 + 底部 KPI 面板 | 对齐 docs/PRD.md §4.4 完整对比屏 |

---

## 9. 开放问题

- [ ] Q1: 对比视图下点击 **左侧** 基准地图是否也需要「前后对比」浮层，还是仅右侧点击展示完整信息？（建议：仅右侧完整，左侧仅基准值）
- [ ] Q2: 「预测测试」是否应对 `untested` 方案开放列表页入口？（当前：仅编辑态按钮）
- [ ] Q3: 速度图例是否必须显示截图中的五档中文路况文案，还是仅显示 km/h 区间？（MVP 允许仅区间，别名 P1）

---

## 10. 参考

| 资源 | 说明 |
|------|------|
| [docs/PRD.md](../docs/PRD.md) §4.4、§6 | 双屏对比与指标配色 |
| [docs/DATA_CSV.md](../docs/DATA_CSV.md) §5、§7 | 结果聚合、link_measures |
| [plans.html](../plans.html) | 入口、formatRoadName、跳转 |
| [js/map-overview.js](../js/map-overview.js) | WKT/CSV/Leaflet 基线 |
| 参考截图 | 双屏对比、路况图例、措施点、路段浮层 |
