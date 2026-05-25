# PRD: 路网结果 24 小时时序数据与展示

| 字段 | 内容 |
|------|------|
| 版本 | 1.0 |
| 日期 | 2026-05-25 |
| 状态 | 草案 |
| 功能 slug | link-results-timeseries |

## 1. 概述

### 1.1 背景与问题

当前 `data/link_results_*.csv` 仅含 **单一** `TIMEINT`（如 `0-3600`），`index.html` 地图与路段弹层只能展示「全天聚合」指标，无法呈现早晚高峰等 **日内变化**。用户已提供参考图（全网/单链路流量、速度、延误的双峰日变曲线）及 `viz_synthetic` 中的合成思路（按步长组织 `flow/speed/delay` 数组），需在 **约 3758 条 link** 的全路网上生成可演示的 24 小时数据，并支持预测结果页按时刻浏览与 **点击路段查看该路段折线图**。

现有 `scripts/gen_demo_plan.py` 已能对 **单时段** 基准结果施加空间衰减影响并生成 `link_results_15.csv`，但尚未覆盖 24 步基准、也未覆盖 `simu_no=1` 的 `link_results_1.csv`。

### 1.2 目标

- 新增/扩展 Python 生成脚本：基于 `base_link_info.csv` 与现有分段模板，生成 **`link_results_0.csv`**（24 个 `TIMEINT` × 既有 `LINKEVALSEGMENT` 行，约 9.2 万行）。
- 日变曲线符合参考图规律：夜间低流量/高速度/低延误；**08:00、18:00** 双峰；午间平台；流量与速度负相关、延误与流量正相关。
- 在 **全天 24 步恒定** 施加措施影响的前提下，重写 **`link_results_1.csv`**（`link_measures` simu_no=1）与 **`link_results_15.csv`**（沿用 `gen_demo_plan` 空间衰减逻辑，输入改为 24 步基准）。
- 预测结果页（`index.html` + `js/map-results.js`）：**时间滑块** 切换当前 `TIMEINT` 重绘地图；**主图下方** 展示当前选中路段的 24 点折线图（流量/速度/延误，布局对齐参考图）。
- 更新 `docs/DATA_CSV.md` 中 `TIMEINT` 多时段约定与文件规模说明。

### 1.3 成功指标

| 指标 | 目标值 | 衡量方式 |
|------|--------|----------|
| 基准覆盖 | 3758 link × 24 时刻 | 脚本校验 `LINK_ID` 集合与 `base_link_info` 一致 |
| 行数规模 | `link_results_0` ≈ 3862×24 行 | 脚本输出 row count；首行表头合法 |
| 日变形态 | 全网聚合曲线双峰 | 对 0.csv 按时刻聚合后目视或脚本断言 8h/18h 为局部极大 |
| 方案可对比 | simu_no=1、15 与基准差异可见 | 措施点附近延误/密度相对基准可区分 |
| 前端时刻切换 | 滑块 0–23 地图着色变化 | 手动拖动 3 个时刻颜色不同 |
| 路段折线图 | 点击路段后下图更新 | 换路段曲线变化；标题含 `link_id` |
| 加载性能 | 单文件 fetch < 5s（本地 http.server） | 首次进入可接受加载提示，不白屏 |

### 1.4 非目标（明确不做）

- **不实现** 5 分钟步长（288 步/天）；MVP 固定 **1 小时 1 步、24 步**。
- **不实现** 按 `plans.event_time` 分时段放大措施影响（已确认：**全天恒定**）。
- **不实现** 主图下方「全网聚合」折线图（仅 **当前点击路段**）。
- **不生成** `link_results_2.csv` … `link_results_14.csv`（除非后续单独需求）。
- **不照搬** `viz_synthetic` 中具体 `link_id` 与数值；仅借鉴 **数组组织 + 日变算法思路**。
- **不实现** 后端 API、仿真引擎、写回 localStorage。
- **不实现** 对比视图下双图时间轴联动以外的 pan/zoom 同步（沿用既有 P2 范围）。

---

## 2. 用户与场景

### 2.1 目标用户

| 角色 | 描述 | 核心诉求 |
|------|------|----------|
| 交通分析师 | 查看方案全日变化 | 拖动时刻看拥堵空间分布，点路段看曲线 |
| 演示人员 | 路演预测效果 | 早高峰时刻 + 事故路段曲线对比基准 |

### 2.2 用户旅程（主路径）

```mermaid
flowchart TB
  A[plans.html 打开方案] --> B[index.html?simu_no=N]
  B --> C[加载 24 步 link_results_0 + 方案 CSV]
  C --> D[默认时刻 08:00 或当前 URL hour]
  D --> E[地图按当前指标着色]
  E --> F[拖动时间滑块]
  F --> G[地图颜色更新]
  E --> H[点击路段]
  H --> I[主图下方显示该 link 24h 折线图]
  F --> I
```

1. 用户从方案列表进入 `index.html?simu_no=15`。
2. 页面加载路网与带 24 个 `TIMEINT` 的结果 CSV；默认选中一个高峰时刻（建议 **08:00**，与 `plans.event_time` 可配置常量，MVP 固定 8）。
3. 用户拖动底部时间轴 → 地图按所选小时聚合结果重绘。
4. 用户点击路段 → 下方折线图切换为该 `link_id` 的基准/方案序列（对比视图时双系列或分色，见 US-006）。
5. 用户切换流量/速度/延误指标 → 地图与图例更新；折线图高亮轴与系列与当前指标一致（或三指标同屏如参考图）。

---

## 3. 功能需求

### 3.1 功能列表

| ID | 功能 | 优先级 | 说明 |
|----|------|--------|------|
| F-01 | 24 步日变曲线模板 | P0 | 全局 24 点 flow/speed/delay 归一化曲线，形态对齐参考图 |
| F-02 | 生成 link_results_0.csv | P0 | 全 link × 分段 × 24 TIMEINT |
| F-03 | 生成 link_results_1.csv | P0 | 基于基准 + simu_no=1 措施（link 1 禁行、link 2 拥堵费）恒定空间衰减 |
| F-04 | 生成 link_results_15.csv | P0 | 重构 `gen_demo_plan` 读取 24 步基准并输出 |
| F-05 | 数据校验脚本/自检 | P1 | link 覆盖、TIMEINT 数量、空值率 |
| F-06 | 前端按 TIMEINT 聚合 | P0 | `aggregateResults(rows, timeint)` |
| F-07 | 时间滑块 UI | P0 | 0–23 或 24 标签，与 `TIMEINT` 映射 |
| F-08 | 路段时序折线图（主图下） | P0 | 点击路段更新；三指标或主次双轴 |
| F-09 | DATA_CSV / README 更新 | P1 | 多时段格式与生成命令 |
| F-10 | 加载态与体积提示 | P1 | 大 CSV 加载进度或「数据较大」提示 |

---

## 4. 用户故事

### US-001: 定义 24 小时日变曲线模板 — P0

**故事**  
作为 **数据脚本维护者**，我希望有一套可复现的 24 点 `flow/speed/delay` 归一化曲线，以便全网路段共享同一日变形态且与参考图一致。

**验收标准**

- [ ] AC1: Given 24 个时刻索引 `h=0..23`，When 生成模板数组，Then `flow[h]` 在 `h=8` 与 `h=18` 为全日两个最大值（允许 ±1 小时平滑偏移），夜间 `h=0..5` 与 `h=22..23` 为低谷。
- [ ] AC2: When 同一模板，`speed[h]` 与 `flow[h]` 整体负相关（高峰时刻 speed 低于夜间）。
- [ ] AC3: When 同一模板，`delay[h]` 与 `flow[h]` 正相关，且 `delay` 以 **相对延误百分比** 表达（与现有 `DELAYREL(ALL)` 一致，非秒）。
- [ ] AC4: 曲线数值 **不得** 从外部 `viz_data.json` 逐字复制；须在仓库脚本内以参数化函数生成（如双峰高斯 + 午间平台 + 微噪声）。

**技术要求**

- 新建 `scripts/gen_link_results_timeseries.py`（或拆分 `diurnal_profile.py`），导出可单元测试的 `build_diurnal_profile(steps=24) -> dict`。
- 参考思路对齐 `viz_synthetic/generate_viz_data.py`：`profiles['flow']`, `['speed']`, `['delay']` 长度为 24（原 288 则按比例下采样或重算）。
- 可选：对 `delay` 叠加小幅逐小时噪声（种子固定）以呈现参考图中午间锯齿，幅度受控（如 ±5% 相对变化）。

**依赖**

- 无（纯算法）

---

### US-002: 生成 link_results_0.csv（全路网 24 步）— P0

**故事**  
作为 **演示数据工程师**，我希望从 `base_link_info.csv` 生成 PP803 兼容的基准结果文件，以便地图可按小时展示全网交通状态。

**验收标准**

- [ ] AC1: Given `base_link_info.csv` 含 3758 条 `link_id`，When 运行生成命令，Then `data/link_results_0.csv` 中 **distinct `LINK_ID` = 3758**。
- [ ] AC2: When 检查 `TIMEINT`，Then 恰好 **24** 个互异值，编码为秒区间：`0-3600`, `3600-7200`, …, `82800-86400`（与 V3/现有 `0-3600` 风格一致）。
- [ ] AC3: When 检查分段，Then 每个 `(LINK_ID, TIMEINT)` 的 `LINKEVALSEGMENT` 行集合与 **当前单时段** `link_results_0.csv` 模板一致（从旧文件或首次解析保留 `link_id-seg` 结构，禁止引入 viz 工程中的 link id）。
- [ ] AC4: When 对单条活跃路段按 24 小时聚合 `VOLUME(ALL)`，Then 曲线形态与 US-001 模板相关（经 link 系数缩放后仍保留双峰）。
- [ ] AC5: When `NUMLANES=0` 或历史为零流量路段，Then 允许 `VOLUME=0`、空 `SPEED/DELAY`，与现网一致。

**技术要求**

- **列名** 严格符合 [docs/DATA_CSV.md](../docs/DATA_CSV.md) §5：`TIMEINT,LINKEVALSEGMENT,LINK_ID,DENSITY(ALL),DELAYREL(ALL),SPEED(ALL),VOLUME(ALL)`。
- **Link 级缩放**（示例，实现可调整）：  
  `scale_vol = f(NUMLANES, LENGTH2D)`，`scale_spd = g(FREESPD)`，可选 `centrality` 用 WKT 质心距路网中心衰减。  
  `VOLUME_seg = template_flow(h) * scale_vol * segment_length_factor`  
  `SPEED_seg = template_speed(h) * scale_spd`（上限 `FREESPD`）  
  `DELAYREL_seg = template_delay(h) * lane_factor`，格式 `"{x:.2f} %"`。  
  `DENSITY(ALL)` 由 `VOLUME / (SPEED * effective_width)` 推导，保持与 V3 同量级（可参考现 0.csv 中位数校准）。
- **输出规模**：约 `3862 × 24 ≈ 92,688` 行；UTF-8、LF；写入前备份或 `--force` 确认。
- **命令**：`python scripts/gen_link_results_timeseries.py --baseline`（具体 flag 以实现为准）。

**依赖**

- US-001
- 现有 `data/link_results_0.csv`（作分段模板）
- `data/base_link_info.csv`

---

### US-003: 生成 link_results_1.csv（simu_no=1 措施，全天恒定）— P0

**故事**  
作为 **演示数据工程师**，我希望 `link_results_1.csv` 在 24 个时刻均体现 `link_measures.csv` 中 simu_no=1 的措施影响，以便方案 1 在任意时刻对比基准均有可见差异。

**验收标准**

- [ ] AC1: Given `link_measures` 中 `simu_no=1` 含 `link_id=1`（禁行）与 `link_id=2`（拥堵费），When 生成完成，Then 事故点及其 **BFS 衰减邻域** 内路段的延误/密度相对同时刻基准升高，速度降低；收费点呈现拥堵费逻辑（流量下降、速度略升或延误下降等，与 `gen_demo_plan` 中 toll 分支一致）。
- [ ] AC2: When 检查行数，Then 与 `link_results_0.csv` 行数相同（每行一一对应除指标列外）。
- [ ] AC3: When 任意 `TIMEINT`，Then 影响系数 **不随时段变化**（同一 link 在 8 点与 20 点应用相同乘子/加性项）。
- [ ] AC4: 非措施影响路段在数值上可与基准接近但不强制相等（允许全局种子噪声 ≤1% 若实现）。

**技术要求**

- 复用 `gen_demo_plan.py` 中 `load_network`、`bfs_distances`、`decay`、`build_impacts` 等；**输入** 改为逐行读取新基准 0.csv。
- 措施源：**固定** `link_id=1` 为事故、`link_id=2` 为 toll（与现 `data/link_measures.csv` 一致）；禁止重新随机选点覆盖已配置的 link_id。
- 命令：`python scripts/gen_link_results_timeseries.py --plan 1` 或 `gen_demo_plan.py --simu 1`（实现二选一，文档写清）。

**依赖**

- US-002
- `data/link_measures.csv`（simu_no=1）

---

### US-004: 重写 link_results_15.csv（CBD 演示方案）— P0

**故事**  
作为 **演示数据工程师**，我希望 simu_no=15 的结果与新版 24 步基准对齐，并保持中央网格双事故 + 拥堵费联动的空间模式。

**验收标准**

- [ ] AC1: When 运行 15 号方案生成，Then `link_results_15.csv` 含 24 个 `TIMEINT` 且行数与基准一致。
- [ ] AC2: When 对比 `link_measures`（11086、392 禁行，1047 拥堵费），Then 三条措施 link 在 **24 小时各时刻** 均满足 US-003 同类可见差异。
- [ ] AC3: When 使用 `gen_demo_plan.py` 选点逻辑，Then 仍输出中央网格附近事故/收费 link（**允许** 与现 CSV 中 link_id 相同，但不得从 viz 样例拷贝坐标或数值）。

**技术要求**

- 重构 `generate_result()`：遍历基准每一行，按 `LINK_ID` 查影响字典后写回；**禁止** 仅复制单时段旧文件。
- 保持 `merge_link_measures` 行为可选（`--no-merge` 默认不改 measures CSV）。
- 命令：`python scripts/gen_demo_plan.py` 或统一入口 `--plan 15`。

**依赖**

- US-002
- `data/link_measures.csv`（simu_no=15）

---

### US-005: 前端按当前时刻聚合结果 — P0

**故事**  
作为 **交通分析师**，我希望拖动时间滑块时地图展示对应小时的交通指标，而不是全天混合值。

**验收标准**

- [ ] AC1: Given 已加载含 24 个 `TIMEINT` 的 CSV，When 选择小时 `h`，Then `aggregateResults` 仅聚合 `TIMEINT` 映射到 `h` 的行（`h=0` → `0-3600`）。
- [ ] AC2: When 切换 `h`，Then 地图配色在 **3 秒内** 更新（分批绘制逻辑保持）。
- [ ] AC3: When 对比视图开启，Then 基准图与方案图使用 **同一** 当前时刻。
- [ ] AC4: When 路段在某时刻无数据，Then 显示灰色/默认样式，不抛异常。

**技术要求**

- `js/map-results.js`：内存保留 `baselineRows` / `planRows` 或 `Map<timeint, rows[]>`；`currentHour` 状态默认 `8`。
- 修改 `aggregateResults(rows, timeintFilter)`；启动时解析 distinct `TIMEINT` 并排序。
- 切换时刻调用 `rebuildLinkMetrics()` + `refreshMapStyles()`，避免全量重绘 Leaflet（仅改 style）。

**依赖**

- US-002、US-003 或 US-004 至少一种方案 CSV 就绪

---

### US-006: 主图下方路段时序折线图 — P0

**故事**  
作为 **交通分析师**，我希望点击某路段后，在主地图下方看到该路段 24 小时的流量/速度/延误曲线，以便理解日内变化与方案影响。

**验收标准**

- [ ] AC1: When 用户 **未点击** 路段，Then 折线图区显示占位文案（如「点击地图路段查看时序」），不占满过高空间。
- [ ] AC2: When 用户点击有数据的 `link_id`，Then 主图 **下方** 出现折线图，标题含路段名称（沿用 `formatRoadName`）。
- [ ] AC3: When 单视图（仅方案），Then 至少展示 **方案** 三指标；可选叠加基准虚线（P1）。
- [ ] AC4: When 对比视图，Then 基准与方案各一组系列或双色同图，图例标明「基准」「方案」。
- [ ] AC5: When 用户拖动时间滑块，Then 图上加 **竖线或高亮点** 标示当前时刻（与地图联动）。
- [ ] AC6: When 用户点击另一路段，Then 曲线数据切换且 **300ms 内** 完成重绘（缓存 per-link 聚合结果）。

**技术要求**

- `index.html`：在 `#mapStage` 下增加 `#timeSeriesPanel`（高度建议 220–280px）；`css/results-map.css` 适配小屏纵向堆叠。
- 图表库：优先 **Chart.js 4** CDN（与静态页一致）；三系列：流量（左轴）、速度（右轴）、延误（右轴虚线），样式对齐用户参考图。
- 数据：由 `buildHourlySeries(linkId, source)` 从已加载 CSV 聚合到 link 级（与地图同一 `aggregateResults` 规则），长度 24。
- 点击路段：`openPopupForLink` 之外增加 `selectLinkForChart(linkId)`；措施点 Marker 点击同样触发。

**依赖**

- US-005

---

### US-007: 时间滑块与默认时刻 — P0

**故事**  
作为 **用户**，我希望用直观的时间轴选择当前小时，并在进入页面时看到早高峰附近的默认路况。

**验收标准**

- [ ] AC1: When 页面加载完成，Then 时间滑块显示 `00:00`–`23:00`（或 `01:00`–`24:00` 标签），默认停在 **08:00**（`hour=8`）。
- [ ] AC2: When 拖动滑块，Then 标签显示当前 `HH:00` 且地图与折线图当前时刻标记同步。
- [ ] AC3: When URL 带 `?hour=17`，Then 初始时刻为 17（合法范围 0–23，非法回退 8）。

**技术要求**

- 控件置于工具栏下方或地图上方；`aria-valuemin/max/now` 可访问。
- `TIMEINT` 与 hour 互转：`hourToTimeint(h) => `${h*3600}-${(h+1)*3600}``。

**依赖**

- US-005

---

### US-008: 文档与生成说明 — P1

**故事**  
作为 **协作者**，我希望文档说明如何再生成三份 CSV，以便替换演示数据时不踩坑。

**验收标准**

- [ ] AC1: `docs/DATA_CSV.md` §5 增加「24 时段 `TIMEINT` 编码」与行数估算。
- [ ] AC2: `data/README.md` 增加生成命令与依赖（Python 3、种子、备份）。
- [ ] AC3: `AGENTS.md` 数据节补充「结果文件含 24 步时段」。

**技术要求**

- 记录固定随机种子（如 `20260525`）保证可复现。

**依赖**

- US-002–US-004

---

## 5. 非功能需求

| 类别 | 要求 |
|------|------|
| 性能 | 单 CSV ~90k 行；前端解析 < 3s（现代桌面 Chrome）；地图 style 更新优先于全量重绘 |
| 兼容 | 列名与 V3 `link_results_*.csv` 一致；`fetch` + `http.server` |
| 可用性 | 加载中提示；解析失败明确报错；折线图区折叠不挡地图操作 |
| 可维护性 | 生成脚本一次命令产出 0/1/15；diurnal 曲线参数集中在单文件 |
| 体积 | 三文件合计 < 30MB（未压缩）；可选后续 gzip 由服务器配置，非 MVP |

---

## 6. 技术说明

### 6.1 架构与集成

```mermaid
flowchart LR
  subgraph gen [离线生成]
    BL[base_link_info.csv]
    TPL[旧 link_results_0 分段模板]
    P[diurnal 24 点模板]
    S[gen_link_results_timeseries.py]
    G[gen_demo_plan.py]
    BL --> S
    TPL --> S
    P --> S
    S --> R0[link_results_0.csv]
    S --> R1[link_results_1.csv]
    R0 --> G
    G --> R15[link_results_15.csv]
  end
  subgraph fe [前端 index.html]
    R0 --> MR[map-results.js]
    R1 --> MR
    R15 --> MR
    MR --> Map[Leaflet 着色]
    MR --> Chart[Chart.js 折线图]
    MR --> Slider[时间滑块]
  end
```

### 6.2 数据模型（概要）

| 实体 | 键 | 说明 |
|------|-----|------|
| 时段 | `TIMEINT` | `start-end` 秒，24 档/天 |
| 分段行 | `LINK_ID` + `LINKEVALSEGMENT` + `TIMEINT` | 与 V3 相同粒度 |
| Link 日序 | `link_id` × `hour[0..23]` | 前端聚合后的 `volume/speed/delay` |
| 措施影响 | `link_id` → 乘子/加性 | 来自 `build_impacts`，全天常量 |

**全网日变（校验用）**  
对某一 `hour`，将所有分段 `VOLUME` 求和得到近似「全网流量」曲线，应与参考图双峰一致（不要求绝对单位等于 veh/5min，仅形态）。

### 6.3 生成算法要点（禁止照搬 viz 数值）

1. `build_diurnal_profile(24)` 生成归一化 `flow, speed, delay ∈ [0,1]`。
2. 对每个 `link_id` 计算标量 `α_vol, α_spd, α_delay`（车道、长度、自由流速度、可选中心距离）。
3. 对每个分段，按小时写入：  
   `metric_seg = α * profile[h] * jitter(link, h, seed)``，`jitter` 幅度 ≤3%。
4. 方案 CSV：对基准每行应用 `impact[link_id]`（与 `gen_demo_plan.build_impacts` 相同）。

### 6.4 前端接口（概要）

| 函数 | 说明 |
|------|------|
| `parseTimeints(rows)` | 返回排序后 24 个 TIMEINT 字符串 |
| `hourFromTimeint(t)` / `timeintFromHour(h)` | 互转 |
| `aggregateResults(rows, timeint)` | 现有逻辑 + 时段过滤 |
| `buildHourlySeries(linkId, rows)` | 24 点 link 级序列 |
| `setCurrentHour(h)` | 更新地图 + 图表光标 |
| `renderTimeSeriesChart(linkId)` | Chart.js 渲染 |

---

## 7. 依赖、风险与假设

| 类型 | 描述 | 缓解措施 |
|------|------|----------|
| 风险 | CSV 增至 ~90k 行，低端机解析卡顿 | 按时刻索引预处理；加载提示；可选 Web Worker（P2） |
| 风险 | 密度公式不准导致图例失真 | 用现网 0.csv 分位数校准 `α` |
| 风险 | simu_no=1 措施 link 不在路网中心，演示视觉效果弱 | 文档说明；后续可改 measures 不改算法 |
| 假设 | 保留现 `LINKEVALSEGMENT` 切分 | 从旧 0.csv 读取模板 |
| 假设 | `DELAYREL` 仍为百分比字符串 | 与 `parseDelay` 一致 |
| 假设 | `viz_synthetic` 仓库路径不在本 repo | 仅文档引用思路，不 git 依赖 |

---

## 8. 里程碑（建议）

| 阶段 | 范围 | 交付物 |
|------|------|--------|
| MVP | US-001–US-005、US-007 | 三份 CSV + 地图时刻切换 |
| V1 | US-006、US-008 | 折线图 + 文档 |
| V1.1 | P1 校验脚本、对比视图基准曲线叠加 | `scripts/validate_link_results.py` |

---

## 9. 开放问题

- [ ] Q1: 折线图默认是否 **始终叠加基准**（单视图）？当前 US-006 将叠加标为 P1，可在实现前确认。
- [ ] Q2: `link_results_1` 是否沿用 link 1/2 作为措施点，还是改为与 15 类似的中央网格选点？（现 PRD 假定 **不改** `link_measures.csv`）
- [ ] Q3: 是否在 `plans.html` 预测入口传递 `?hour=` 与方案 `event_time` 对齐？（MVP 可选，US-007 仅支持 URL 参数）

---

*质量自检：P0 故事均含 ≥2 条 AC；技术要求落到脚本/文件/函数；非目标已列；文件路径 `tasks/prd-link-results-timeseries.md`。*
