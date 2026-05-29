# PRD: 新建方案弹窗改造（测试类型 / 日期 / 天气）

| 字段 | 内容 |
|------|------|
| 版本 | 1.1 |
| 日期 | 2026-05-29 |
| 状态 | 草案 |
| 功能 slug | new-plan-modal-v2 |

## 1. 概述

### 1.1 背景与问题

`plans.html` 中「新建事件方案」弹窗（`#modalNew`）当前将 **车道禁行** 与 **拥堵费** 混在同一路段弹窗中编辑；用户在创建前即可点地图配置路段；天气为固定下拉选项；日期与时间均在弹窗内必填。

产品需将 **车道管控** 与 **收费评估** 在方案级分离：用户先选定测试类型，创建方案后才能在路网上编辑**唯一一种**措施属性；弹窗**移除时间**且本迭代**不写入时段**；日期仅用于推导 **工作日/周末** 并写入 `plans.csv`；天气改为 **默认数据** 或 **上传任意 `.csv` 文件**（格式待定）。

### 1.2 目标

- 弹窗顶部新增 **测试类型** 下拉：`车道管控` / `收费评估`（必填）。
- **移除**弹窗内「时间」字段；本迭代**不**在方案或路段措施中写入时段（`event_time` / `measure_time` 保持空或沿用旧数据兼容）。
- **保留**「日期」并自动计算 `day_type`（`weekday` | `weekend`）写入方案。
- **天气**区改为只读状态展示（默认 / 已上传文件名）+ 任意 `.csv` 上传入口，取消枚举下拉；**不校验** CSV 列格式（格式规范后续迭代）。
- **未点击「创建」**前：地图路段 **不可** 打开措施编辑弹窗。
- 弹窗标题保持 **「新建事件方案」** 不变。
- **创建后**：路段弹窗 **仅展示**与 `test_type` 对应的字段（车道管控 **或** 收费评估，互斥）。
- 与既有 `localStorage`、导出 CSV、`link_measures.csv` 流程兼容。

### 1.3 成功指标

| 指标 | 目标值 | 衡量方式 |
|------|--------|----------|
| 测试类型分流 | 100% | 车道管控方案的路段记录无 `has_congestion_fee=1`；收费评估方案无 `is_prohibited=1` |
| 创建前禁编辑 | 100% | 未创建时点路段仅提示，不弹出措施表单 |
| 日期推导 | 100% | 选定日期后 `day_type` 与手工校验一致（周一至五→weekday，周六日→weekend） |
| 天气来源 | 可演示 | 默认模式与上传 CSV 两种状态 UI 可切换 |
| 回归 | 通过 | 列表 Tab、搜索、打开已测试方案不退化 |

### 1.4 非目标（明确不做）

- **不**在本迭代改造 `index.html` 预测结果页的时刻/天气加载逻辑（可后续读取新字段）。
- **不**实现天气 CSV 的列格式校验、解析或仿真计算（MVP 接受任意 `.csv`，仅存文件名/内容引用）。
- **不**处理公共节假日特殊日历（MVP 仅按周一至周日判断工作日/周末）。
- **不**在弹窗内同时配置两种措施类型。
- **不**在本迭代新增或写入 `event_time`、`measure_time`（时段功能后续迭代）。
- **不**变更 `base_link_info.csv` 路网数据。

---

## 2. 用户与场景

### 2.1 目标用户

| 角色 | 描述 | 核心诉求 |
|------|------|----------|
| 交通分析师 | 配置车道管控或收费方案 | 创建时明确方案类型，路段编辑不混淆 |
| 数据工程师 | 维护 CSV | `plans.csv` 含可导出的 `test_type`、`day_type`、天气来源字段 |

### 2.2 用户旅程（主路径）

1. 用户点击「新建项目方案」→ 进入路网 + 弹出「新建事件方案」。
2. 选择 **测试类型**（车道管控 / 收费评估），填写 **事件名称**、**日期**；天气区显示「默认天气」或上传 `.csv`。
3. 用户 **未创建** 时点击地图路段 → Toast「请先创建方案后再配置路段措施」。
4. 点击 **创建** → 方案写入 `allPlans`，`mapEditingSimuNo` 生效。
5. 点击路段 → 弹窗仅显示对应类型字段（车道：禁行/禁行车道；收费：费率），**不含时段输入**。
6. 导出 CSV 时 `plans.csv` 含 `test_type`、`day_type`、`weather_source` 等列。

---

## 3. 功能需求

### 3.1 功能列表

| ID | 功能 | 优先级 | 说明 |
|----|------|--------|------|
| F-01 | 测试类型下拉 | P0 | 弹窗首项，必填：`lane_control` / `toll_assessment` |
| F-02 | 移除弹窗时间 | P0 | 删除 `#inputEventTime`；创建校验不再要求时间 |
| F-03 | 日期→工作日/周末 | P0 | 根据 `event_date` 写 `day_type` 至方案对象与 CSV |
| F-04 | 天气默认/上传 | P0 | 替换下拉；支持默认与 `.csv` 上传二选一 |
| F-05 | 创建前禁路段编辑 | P0 | `mapEditingSimuNo == null` 时不打开措施弹窗 |
| F-06 | 路段弹窗按类型分流 | P0 | 仅展示一种措施 UI；保存时互斥写 `link_measures` |
| F-07 | plans.csv 字段扩展 | P0 | 新列 + 导出/导入 + `normalizePlan` |
| F-08 | 列表/信息栏展示 | P1 | 方案类型列可映射 `test_type`；信息面板展示 `day_type` |
| F-09 | DATA_CSV 文档 | P1 | 更新 `docs/DATA_CSV.md` |

### 3.2 测试类型与路段编辑规则

| test_type（存储值） | 界面文案 | 路段弹窗可见字段 | link_measures 写入 |
|---------------------|----------|------------------|-------------------|
| `lane_control` | 车道管控 | 是否禁行、禁行车道 | `is_prohibited`、`prohibited_lanes`；`has_congestion_fee=0` |
| `toll_assessment` | 收费评估 | 是否收费、费用金额 | `has_congestion_fee`、`fee_amount`；`is_prohibited=0` |

**互斥**：同一 `simu_no` + `link_id` 保存时，禁用类型的字段强制为 0/空。

**创建前**：`pendingLinkMeasures` 在创建前 **不再** 接受地图点击写入；若现有代码有预存逻辑，本迭代移除或忽略。

### 3.3 日期（弹窗保留）

- 输入：`#inputEventDate`（`YYYY-MM-DD`）。
- 推导规则（MVP）：
  - 周一(1)～周五(5) → `day_type = weekday`
  - 周六(6)、周日(0) → `day_type = weekend`
- 写入 `plans.csv` 新列 `day_type`；`event_date` 仍保留。
- 弹窗 **删除**「时间」字段；本迭代 **不写入** `event_time`（导出可为空；旧数据只读兼容）。

### 3.4 天气规则

| 模式 | 存储 | 界面 |
|------|------|------|
| **默认** | `weather_source=default`，`weather=晴天`（或配置常量） | 文案：「默认天气数据」 |
| **上传 CSV** | `weather_source=csv`，`weather_file={原始文件名}` | 显示文件名 +「更换文件」；文件内容存 `localStorage` 扩展或内存对象（MVP 不要求落盘 `data/`） |

- 取消 `#inputWeather` `<select>`。
- 上传限制：扩展名 `.csv`，单文件；**不校验**列格式与内容结构（天气 CSV 规范**待定**，后续迭代）。
- MVP：保存原始文件名；可选将文件文本存入 `localStorage` 供后续使用，不要求解析。

---

## 4. 用户故事

### US-001: 弹窗新增测试类型并必填 — P0

**故事**
作为分析师，我希望在创建方案时选择「车道管控」或「收费评估」，以便后续路段编辑不会混用两种措施。

**验收标准**
- [ ] AC1: Given 打开 `#modalNew`，When 查看表单，Then 首项为「测试类型」下拉，选项为「车道管控」「收费评估」，带必填标识。
- [ ] AC2: Given 未选测试类型，When 点击「创建」，Then 阻止提交并提示。
- [ ] AC3: Given 选择「车道管控」，When 创建成功，Then 方案对象 `test_type` 为 `lane_control`；选择「收费评估」则为 `toll_assessment`。

**技术要求**
- 新增 `#inputTestType`；`createPlanFromForm` / `normalizePlan` 读写 `test_type`。
- 可与 `plan_type` 映射：`lane_control` → `event_impact`，`toll_assessment` → `congestion_pricing`（列表「方案类型」列可继续用 `PLAN_TYPE_MAP`）。

**依赖**
- 无

---

### US-002: 移除弹窗时间字段 — P0

**故事**
作为分析师，我希望新建弹窗不再填写时间，本迭代也不在数据中写入时段。

**验收标准**
- [ ] AC1: Given 打开弹窗，When 查看表单，Then **无**「时间」表单项（`#inputEventTime` 已移除）。
- [ ] AC2: Given 仅填名称、日期、测试类型，When 点击「创建」，Then 可成功创建（不要求 `event_time`）。
- [ ] AC3: Given 创建成功或保存路段措施，When 查看 `plan.event_time`，Then 为空字符串（本迭代不写入）；路段弹窗 **无**时段输入项。

**技术要求**
- 删除 HTML 与 `resetNewPlanForm`、`createPlanFromForm`、`runPredictionTest` 中对 `#inputEventTime` 的必填校验。
- `formatUpdatedAt` 在无时间时使用 `00:00` 或仅日期部分（实现时统一并在注释说明）。
- **不**新增 `link_measures.measure_time` 列。

**依赖**
- 无

---

### US-003: 日期推导工作日/周末并写入 plans.csv — P0

**故事**
作为数据工程师，我希望方案日期自动标识工作日或周末，以便仿真数据按日型选取。

**验收标准**
- [ ] AC1: Given 用户选择 `2026-05-27`（周三），When 创建方案，Then `day_type=weekday`。
- [ ] AC2: Given 用户选择周六或周日，When 创建，Then `day_type=weekend`。
- [ ] AC3: Given 导出 CSV，When 打开 `plans.csv`，Then 含列 `day_type`，值为 `weekday` 或 `weekend`。

**技术要求**
- 实现 `deriveDayType(dateStr)`；加入 `PLANS_EXPORT_COLUMNS` 与 `normalizePlan`。
- 旧 CSV 无 `day_type` 时导入：由 `event_date` 回算或默认 `weekday`。

**依赖**
- US-001

---

### US-004: 天气改为默认或上传 CSV — P0

**故事**
作为分析师，我希望使用系统默认天气或上传自己的天气 CSV，而不是从固定下拉中选择。

**验收标准**
- [ ] AC1: Given 打开弹窗，When 查看天气区，Then **无**天气下拉框；显示「默认天气数据」单选/状态为默认。
- [ ] AC2: Given 用户选择任意 `.csv` 文件（扩展名为 csv），When 上传成功，Then 界面显示文件名，且 `weather_source=csv`、`weather_file` 有值（**不**校验文件内容列格式）。
- [ ] AC3: Given 用户切回默认，When 确认，Then `weather_source=default`，上传文件引用清除。
- [ ] AC4: Given 导出方案，When 查看 `plans.csv`，Then 含 `weather_source`（及可选 `weather_file`）列。

**技术要求**
- 新增 `#weatherDefault`、`#weatherFileInput` 等 UI；文件读取用 `FileReader`，内容可存 `localStorage` 键 `pp803-weather-files-v1`（按 `plan_id` 或 `simu_no` 索引）。
- `weather` 列在 default 模式下可写 `default` 或保留 `晴天` 作展示兼容。

**依赖**
- 无

---

### US-005: 未创建方案时禁止编辑路段 — P0

**故事**
作为分析师，我希望必须先创建方案才能配置路段，避免未落库数据丢失或类型不明。

**验收标准**
- [ ] AC1: Given 已进入新建路网且弹窗打开、**尚未**点击「创建」，When 点击地图路段，Then **不**打开 `link-measure-popup`，Toast「请先创建方案后再配置路段措施」。
- [ ] AC2: Given 已创建方案（`mapEditingSimuNo` 有值），When 点击路段，Then 正常打开措施弹窗。
- [ ] AC3: Given 创建前，When 查看地图，Then 不写入 `pendingLinkMeasures`（或点击无效）。

**技术要求**
- 在 `openLinkMeasurePopup` / `onLinkClick` 入口增加 `mapEditingSimuNo == null` 守卫。
- 移除或禁用创建前向 `pendingLinkMeasures` 追加的逻辑。

**依赖**
- US-001

---

### US-006: 路段弹窗按测试类型仅展示一种措施 — P0

**故事**
作为分析师，我希望路段编辑界面只出现与方案测试类型一致的字段，以免误配另一种措施。

**验收标准**
- [ ] AC1: Given 方案 `test_type=lane_control`，When 打开路段弹窗，Then 仅显示禁行相关字段，**不显示**拥堵费相关表单项，**不显示**时段输入。
- [ ] AC2: Given 方案 `test_type=toll_assessment`，When 打开路段弹窗，Then 仅显示收费相关字段，**不显示**禁行相关表单项，**不显示**时段输入。
- [ ] AC3: Given 保存车道管控路段，When 查看 `link_measures`，Then `has_congestion_fee=0` 且 `fee_amount` 为空。
- [ ] AC4: Given 保存收费评估路段，When 查看 `link_measures`，Then `is_prohibited=0` 且 `prohibited_lanes` 为空。

**技术要求**
- 重构 `buildLinkPopupHtml(link, measure, testType)`，按类型生成 HTML。
- `bindLinkPopupEvents` 校验逻辑随可见字段调整。
- 从当前编辑方案的 `test_type` 读取（`mapEditingSimuNo` → `allPlans`）。

**依赖**
- US-001、US-005

---

### US-007: 数据层与 CSV 导入导出 — P0

**故事**
作为数据工程师，我希望新字段进入 `plans.csv` / `link_measures.csv` 导入导出链路，以便演示数据可迁移。

**验收标准**
- [ ] AC1: Given 新建并导出，When 检查 CSV 表头，Then `plans.csv` 含 `test_type`、`day_type`、`weather_source`（及 `weather_file` 如有）。
- [ ] AC2: Given 旧版 `plans.csv` 无新列，When 加载页面，Then 不报错，缺省 `test_type=lane_control`、`day_type` 由日期推导、`weather_source=default`。

**技术要求**
- 更新 `normalizePlan`、`parsePlansCsv`、`plansToCsv`。
- 更新 `docs/DATA_CSV.md` §6；**不**扩展 `link_measures.csv` 时段列。

**依赖**
- US-001～US-004

---

### US-008: 列表与信息面板展示适配 — P1

**故事**
作为分析师，我希望在列表和信息栏看到测试类型与工作日/周末信息。

**验收标准**
- [ ] AC1: Given 列表「方案类型」列，When 渲染，Then 车道管控/收费评估方案显示可区分文案（可用 `test_type` 或 `plan_type` 映射）。
- [ ] AC2: Given 路网页右侧 `#linkInfoPanel`，When 展示方案信息，Then 含 `day_type` 中文（工作日/周末）与天气来源摘要。

**技术要求**
- `updateLinkInfoPanel` / `getPlanFormContext` 增加字段。
- 列表「天气」列：default 显示「默认」；csv 显示「自定义」或文件名缩写。

**依赖**
- US-003、US-004、US-007

---

## 5. 非功能需求

| 类别 | 要求 |
|------|------|
| 性能 | 上传天气 CSV &lt; 1MB；`FileReader` 异步不阻塞 UI |
| 安全 | 文件名与单元格继续 `escapeHtml`；不上传至外部服务 |
| 可用性 | 测试类型、日期变更后信息面板即时刷新（若已创建） |
| 兼容性 | Chrome/Edge；`python -m http.server`；1920×1080（见 PRD §9.1） |
| 兼容旧数据 | 缺列默认值；列表「车道管控」Tab 筛选逻辑不变（仍看 `link_measures` 禁行字段） |

---

## 6. 技术说明

### 6.1 架构与集成

- **改动文件**： primarily `plans.html`（弹窗 HTML、路段弹窗、`normalizePlan`、`link_measures` 逻辑）；`docs/DATA_CSV.md`。
- **存储**：延续 `localStorage` `pp803-plans-v1`；天气文件内容可扩展为 `{ plans, linkMeasures, weatherFiles }` 或独立键。
- **与 Page1 迭代关系**：列表「车道管控」Tab 仍按 `is_prohibited`/`prohibited_lanes` 筛选；`test_type=lane_control` 方案应出现在该 Tab。

### 6.2 数据模型（概要）

**plans.csv 新增/调整**

| 字段 | 类型 | 说明 |
|------|------|------|
| `test_type` | `lane_control` \| `toll_assessment` | 测试类型（新建必填） |
| `day_type` | `weekday` \| `weekend` | 由 `event_date` 推导 |
| `weather_source` | `default` \| `csv` | 天气数据来源 |
| `weather_file` | 字符串 | 上传文件名；default 时为空 |
| `event_time` | 字符串 | 本迭代新建方案 **不写入**；导出可为空；旧数据只读保留 |
| `weather` | 字符串 | 展示用；default 时可为 `default` 或保留 `晴天` |

**link_measures.csv**

- 本迭代 **不新增** 字段；结构保持现有禁行/收费列。

### 6.3 弹窗 UI 结构（目标）

弹窗标题固定为 **「新建事件方案」**。

```
#modalNew
├── 测试类型 * [select: 车道管控 | 收费评估]
├── 事件名称 *
├── 日期 *  （旁可只读展示：工作日 / 周末）
├── [路段提示 #selectedLinkHint]
├── 天气
│   ├── (•) 默认天气数据
│   └── ( ) 上传 CSV [选择文件]
└── [取消] [创建]
```

---

## 7. 依赖、风险与假设

| 类型 | 描述 | 缓解措施 |
|------|------|----------|
| 假设 | 工作日=周一至周五，不含节假日 | PRD 写明；后续可接假日历 |
| 假设 | 天气 CSV 格式待定；MVP 接受任意 `.csv` 扩展名 | §9 Q1 已关闭；Phase 2 定 schema |
| 风险 | 旧方案无 `test_type`，路段弹窗不知展示哪种 UI | 导入默认 `lane_control`；或按已有 measures 推断 |
| 风险 | 移除创建前 `pendingLinkMeasures` 影响老用户习惯 | Toast 明确提示 |
| 依赖 | `plans-list-iteration-v1` 已完成 | 列表页布局不变 |

---

## 8. 里程碑（建议）

| 阶段 | 范围 | 交付物 |
|------|------|--------|
| MVP | US-001～US-007（P0） | 可演示的弹窗 + 路段分流 + CSV |
| V1 | US-008 + 天气 CSV 规范与解析 | 文档与面板完善 |

---

## 9. 开放问题（已决）

- [x] **Q1 天气 CSV**：格式**尚未确定**，本迭代搁置 schema；MVP **可上传任意 `.csv` 文件**（仅校验扩展名，保存文件名，不解析内容）。
- [x] **Q2 时段**：本迭代 **不写入** `event_time` / `measure_time`；弹窗与路段弹窗均不提供时段输入（后续迭代再定）。
- [x] **Q3 弹窗标题**：保持 **「新建事件方案」**，不改名。

### 9.1 后续迭代（待办）

- [ ] 天气 CSV 列定义与解析、仿真接入
- [ ] 路段/方案级时段（`event_time` 或 `measure_time`）录入与导出
