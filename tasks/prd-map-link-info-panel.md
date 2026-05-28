# PRD: 路网页右侧方案与道路信息栏

| 字段 | 内容 |
|------|------|
| 版本 | 1.0 |
| 日期 | 2026-05-22 |
| 状态 | 草案 |
| 功能 slug | map-link-info-panel |

## 1. 概述

### 1.1 背景与问题

[plans.html](../plans.html) 新建/编辑模式（`body.view-create`）已支持点击路网路段，并通过 Leaflet 地图锚点弹窗（[prd-link-segment-popup.md](./prd-link-segment-popup.md)）配置禁行、拥堵费等措施。当前 **缺少固定右侧信息区**：用户无法在对照地图的同时稳定查看 **当前方案摘要** 与 **所选道路静态属性**（道路名称、等级、车道数、封闭车道等），需频繁依赖弹窗标题或工具栏一行提示。

参考标注（红线右侧约 25% 屏宽）期望：地图左侧为主视图，右侧为 **只读信息面板**；措施编辑仍由现有地图弹窗完成。

### 1.2 目标

- 点击路段后，在 **地图右侧固定栏** 展示 **方案基本信息** 与 **道路基本信息**。
- 方案区展示字段（已确认）：方案/事件名称、方案类型、天气、事件日期+时间、基础方案。
- 道路区展示字段：道路名称、道路等级、当前车道数、封闭车道（来自当前方案对该路段的措施，无配置时展示占位）。
- 与现有 **地图锚点弹窗** 并存：弹窗继续负责禁行/拥堵费编辑与保存/删除；右栏 **不承载** 措施表单（MVP）。

### 1.3 成功指标

| 指标 | 目标值 | 衡量方式 |
|------|--------|----------|
| 布局 | 红线右侧区域常驻信息栏，地图不被完全遮挡 | 本地 `python -m http.server` 人工验收 |
| 联动 | 点击不同路段，右栏道路信息 &lt; 200ms 更新 | 无控制台报错 |
| 数据一致 | 封闭车道与弹窗保存后的 `prohibited_lanes` 一致 | 保存后右栏同步刷新 |
| 空态 | 未选路段时右栏显示引导文案 | 首次进入路网页可见 |

### 1.4 非目标（明确不做）

- **不替代** 地图锚点弹窗作为措施编辑入口（见 [prd-link-segment-popup.md](./prd-link-segment-popup.md)）。
- **不在右栏** 实现禁行/拥堵费表单、保存、删除按钮（MVP）。
- **不实现** 后端 API 或自动写盘；数据仍来自 `fetch` CSV + `localStorage`。
- **不实现** 列表页（`view-list`）的右侧栏；仅路网页 `view-create`。
- **不实现** 独立道路中文名称 CSV；道路名称沿用 `路段 {link_id}（节点 A → B）` 规则。

---

## 2. 用户与场景

### 2.1 目标用户

| 角色 | 描述 | 核心诉求 |
|------|------|----------|
| 交通分析师 | 在路网下配置事件方案 | 点选路段时同时看到方案上下文与道路属性 |
| 演示人员 | 路演操作 | 布局清晰，信息稳定不随地图平移飘动 |

### 2.2 用户旅程（主路径）

```mermaid
flowchart LR
  A[进入路网页] --> B[右侧栏显示方案摘要 + 未选路段提示]
  B --> C[点击路段]
  C --> D[右侧栏更新道路信息]
  C --> E[地图锚点弹窗打开编辑措施]
  E -->|保存| F[右栏封闭车道等同步刷新]
  E -->|关闭| D
```

1. 用户从「新建方案」或「打开方案」进入路网页，右侧栏展示当前方案基本信息。
2. 用户点击某路段 → 右侧栏更新该路段道路信息；同时地图弹窗打开（现有行为保留）。
3. 用户在弹窗中修改禁行车道并保存 → 右侧栏「封闭车道」立即反映最新 `link_measures` / `pendingLinkMeasures` 数据。
4. 用户点击另一路段 → 右栏切换道路块，弹窗切换至新路段（现有 `selectLink` 逻辑）。

---

## 3. 功能需求

### 3.1 功能列表

| ID | 功能 | 优先级 | 说明 |
|----|------|--------|------|
| F-01 | 路网页分栏布局 | P0 | 地图区 + 右侧固定栏（约 320–400px 或 25% 屏宽，小屏可最小宽度 + 横向滚动） |
| F-02 | 方案基本信息区 | P0 | 只读展示：名称、类型、天气、日期、时间、基础方案 |
| F-03 | 道路基本信息区 | P0 | 点击路段后展示：道路名称、道路等级、当前车道数、封闭车道 |
| F-04 | 点击联动 | P0 | `MapOverview` 路段点击回调中刷新右栏；未创建方案时用 `pendingLinkMeasures` |
| F-05 | 保存后同步 | P0 | 弹窗保存/删除成功后刷新右栏封闭车道等字段 |
| F-06 | 空态与未配置态 | P1 | 未选路段 / 无措施时的文案与占位符 |
| F-07 | 打开已有方案 | P1 | `mapEditingSimuNo` 有值时方案区绑定 `allPlans` 对应行 |
| F-08 | 响应式 | P2 | 窄屏下右栏可折叠或改为底部抽屉（可选） |

---

## 4. 用户故事

### US-001: 路网页右侧分栏布局 — P0

**故事**  
作为分析师，我希望路网页地图右侧有固定信息栏，以便对照地图阅读方案与道路信息而不随地图平移。

**验收标准**

- [ ] AC1: Given `body.view-create`，When 页面渲染完成，Then 地图容器与 `#linkInfoPanel`（或等价 id）并排显示，右栏位于地图右侧（与用户标注红线一致）。
- [ ] AC2: When 视口宽度 ≥ 1024px，Then 右栏宽度约 25%–30% 或固定 360px，地图占据剩余空间；Leaflet 在 resize 后 `invalidateSize()` 正常。
- [ ] AC3: Given `view-list`，When 在列表页，Then 不显示右侧信息栏。

**技术要求**

- 在 `plans.html` `.map-section` 内增加 flex 容器：`#mapLayout` = `#mapOverview` + `#linkInfoPanel`。
- 右栏 `z-index` 无需高于 Leaflet pane（非浮层）；地图弹窗仍须高于路网（沿用现有 2000+ 约定）。
- 列表页布局不受影响。

**依赖**

- 现有 `body.view-create` 样式开关。

---

### US-002: 方案基本信息只读展示 — P0

**故事**  
作为分析师，我希望右侧栏顶部始终看到当前方案摘要，以便确认正在编辑哪一事件方案。

**验收标准**

- [ ] AC1: Given 已通过「新建事件方案」表单创建或处于编辑态，When 路网页展示，Then 右栏「方案基本信息」区显示：**方案名称**、**方案类型**（中文）、**天气**、**事件日期**、**事件时间**、**基础方案**。
- [ ] AC2: Given 用户仅进入地图尚未提交新建表单（`mapEditingSimuNo == null` 且无临时方案名），When 右栏展示，Then 方案名称等可用表单草稿或显示「待创建方案」类占位，不报错。
- [ ] AC3: Given 从列表「打开」已有方案（`mapEditingSimuNo` 有值），When 路网页展示，Then 字段来自 `allPlans` 对应行（`name`, `plan_type`, `weather`, `event_date`, `event_time`, `base_plan_name`）。

**技术要求**

- `plan_type` 使用现有 `PLAN_TYPE_MAP` 映射中文。
- 日期时间格式与列表/表单一致（`YYYY-MM-DD`、`HH:mm`）。
- 方案区字段只读（`dl`/`div` 标签列表即可），不提供编辑控件。

**依赖**

- [docs/DATA_CSV.md](../docs/DATA_CSV.md) §6 `plans.csv` 字段。

---

### US-003: 道路基本信息展示 — P0

**故事**  
作为分析师，我希望点击路段后右侧栏展示该道路静态属性与封闭车道，以便快速核对路网数据与已配置措施。

**验收标准**

- [ ] AC1: Given 路网已加载，When 用户点击某路段，Then 右栏「道路基本信息」更新且包含：**道路名称**、**道路等级**、**当前车道数**、**封闭车道**。
- [ ] AC2: When 展示道路名称，Then 格式为 `路段 {link_id}（节点 {from_node} → {to_node}）`（复用 `formatRoadName`）。
- [ ] AC3: When 展示道路等级，Then 使用 `base_link_info.LEVEL` 经 `LEVEL_NAME` 映射为「一级道路」等；缺失时显示「—」。
- [ ] AC4: When 展示当前车道数，Then 取 `base_link_info.NUMLANES`；缺失显示「—」。
- [ ] AC5: When 展示封闭车道，Then 取当前方案下该 `link_id` 的 `prohibited_lanes`（`link_measures` 或 `pendingLinkMeasures`）；若 `is_prohibited` 为否或为空，Then 显示「无」或「—」。
- [ ] AC6: Given 未点击任何路段，When 路网页展示，Then 道路区显示「请点击地图路段查看道路信息」类引导文案。

**技术要求**

- 在 `MapOverview.init` 的 `onLinkSelect` 回调中增加 `updateLinkInfoPanel(linkId, latLng)`（`latLng` 可选，右栏不依赖坐标）。
- 从 `MapOverview` 或本地缓存的 link 列表解析 `LEVEL`、`NUMLANES`（`js/map-overview.js` 已解析 `LEVEL`）。
- 「封闭车道」与弹窗中「禁行车道」数据源一致，展示原始字符串（如 `1,2`），不做二次计算。

**依赖**

- `data/base_link_info.csv` 含 `LEVEL`、`NUMLANES`。
- `link_measures.csv` / `localStorage` 措施结构。

---

### US-004: 与地图弹窗并存 — P0

**故事**  
作为分析师，我希望右侧只看信息、弹窗继续改措施，以便职责分离且不打断现有工作流。

**验收标准**

- [ ] AC1: When 点击路段，Then 地图锚点弹窗仍按现有逻辑打开（`buildLinkPopupHtml` + `MapOverview.showPopup`），右栏同步更新。
- [ ] AC2: When 用户在弹窗点击「保存」或「删除」，Then 右栏「封闭车道」及关联展示在 100ms 内刷新，无需再次点击路段。
- [ ] AC3: When 用户关闭弹窗未保存，Then 右栏道路信息仍保留上次点击路段的只读数据（封闭车道仍为已保存值）。

**技术要求**

- 在 `bindLinkPopupEvents` 保存/删除成功回调末尾调用 `updateLinkInfoPanel(linkId)`。
- 右栏不监听弹窗内表单 change 做实时预览（非目标，可列入开放问题）。

**依赖**

- [prd-link-segment-popup.md](./prd-link-segment-popup.md) 已实现弹窗。

---

### US-005: 路段选中视觉反馈 — P1

**故事**  
作为分析师，我希望当前在右栏展示的路段在地图上有高亮，以便确认选中对象。

**验收标准**

- [ ] AC1: When 点击路段更新右栏，Then 该路段保持现有 `selectLink` 高亮样式（加粗/变色，与现网一致）。
- [ ] AC2: When 切换路段，Then 仅一条路段为选中高亮。

**技术要求**

- 复用 `js/map-overview.js` 现有 `selectLink` 样式逻辑，不重复实现。

---

### US-006: 工具栏文案收敛 — P2

**故事**  
作为分析师，我希望避免地图上方重复显示过长路段提示，信息以右栏为准。

**验收标准**

- [ ] AC1: When 右栏已展示道路名称，Then `#mapSelectedLinkHint` 可精简为「已选路段 {link_id}」或隐藏，避免与右栏完全重复（产品可二选一，实现时择一）。

**技术要求**

- 可选：保留一行短提示便于无右栏时的降级（非 P0）。

---

## 5. 非功能需求

| 类别 | 要求 |
|------|------|
| 性能 | 右栏 DOM 更新 &lt; 50ms；不阻塞 Leaflet 点击 |
| 安全 | 右栏文本经 `escapeHtml` 输出 |
| 可用性 | 标签左、值右或上下结构清晰；分区标题「方案基本信息」「道路基本信息」 |
| 兼容性 | Chrome/Edge 近期版本；`python -m http.server` 访问；目标分辨率 **1920×1080**（允许纵向滚动，见 docs/PRD.md §9.1） |

---

## 6. 技术说明

### 6.1 架构与集成

- **页面**：仅 [plans.html](../plans.html) 路网页（`#mapSection`）。
- **地图**：Leaflet + [js/map-overview.js](../js/map-overview.js)；`onLinkSelect(linkId, latLng)` 扩展刷新右栏。
- **数据**：
  - 方案：`allPlans` / 新建表单字段 / `mapEditingSimuNo`
  - 路网：`MapOverview` 内 `links` 或新增 `getLinkById(linkId)`
  - 措施：`getSavedMeasureForLink(linkId)`（已有）

### 6.2 数据模型（概要）

| 展示项 | 来源字段 | 说明 |
|--------|----------|------|
| 方案名称 | `plans.name` / 表单 `inputEventName` | 新建前用表单草稿 |
| 方案类型 | `plans.plan_type` | 默认 `event_impact` |
| 天气 | `plans.weather` | 默认「晴天」 |
| 事件日期 | `plans.event_date` | |
| 事件时间 | `plans.event_time` | |
| 基础方案 | `plans.base_plan_name` | `CONFIG.defaultBasePlan` |
| 道路名称 | `link_id`, `from_node`, `to_node` | 拼接 |
| 道路等级 | `base_link_info.LEVEL` → `LEVEL_NAME` | |
| 当前车道数 | `base_link_info.NUMLANES` | |
| 封闭车道 | `link_measures.prohibited_lanes` | 展示层命名「封闭车道」；存储列名不变 |

### 6.3 UI 结构（建议）

```html
<div class="map-layout">
  <div id="mapOverview"></div>
  <aside id="linkInfoPanel" class="link-info-panel">
    <section class="info-section">
      <h3>方案基本信息</h3>
      <dl><!-- name, type, weather, date, time, base --></dl>
    </section>
    <section class="info-section">
      <h3>道路基本信息</h3>
      <dl><!-- road name, level, lanes, closed lanes --></dl>
    </section>
  </aside>
</div>
```

### 6.4 API / 接口（概要）

| 方法 | 路径 | 说明 |
|------|------|------|
| — | — | 无后端；纯前端 DOM 更新 |

---

## 7. 依赖、风险与假设

| 类型 | 描述 | 缓解措施 |
|------|------|----------|
| 风险 | 右栏分栏后地图宽度变化导致 Leaflet 瓦片/折线错位 | `invalidateSize()` on layout + resize |
| 风险 | 与 [prd-link-segment-popup.md](./prd-link-segment-popup.md) 产品方向曾冲突（右栏 vs 弹窗） | 已确认 **并存**，本 PRD 只读、弹窗编辑 |
| 假设 | 「封闭车道」= 已保存的 `prohibited_lanes` 字符串 | 与弹窗「禁行车道」同源 |
| 假设 | 截图标题「事件复刻」为产品别名，实现仍以 `plans.html` 为准 | 标题走 `CONFIG.breadcrumbTitle` |
| 依赖 | `base_link_info.csv` 含 `LEVEL` | 已存在 |
| 依赖 | 弹窗保存逻辑 `upsertMeasure` | 已有 |

---

## 8. 里程碑（建议）

| 阶段 | 范围 | 交付物 |
|------|------|--------|
| MVP | US-001 ~ US-004（P0） | 分栏 + 方案/道路只读 + 点击与保存联动 |
| V1 | US-005 ~ US-006（P1/P2） | 高亮确认 + 工具栏文案优化 |
| 后续 | — | 右栏实时预览弹窗未保存草稿（开放问题） |

---

## 9. 开放问题

- [ ] Q1: 新建地图模式、尚未填写新建表单时，方案区是否显示表单实时值（监听 input）还是仅显示占位？
- [ ] Q2: `DISPLAYTYPE` 是否需要在道路区展示（当前 MVP 不做）？
- [ ] Q3: 窄屏（&lt; 768px）右栏改为底部抽屉还是允许横向滚动？

---

## 质量检查（生成后自检）

- [x] 每个 P0 故事有 ≥2 条可测试验收标准
- [x] 技术要求具体到实现层
- [x] 非目标与开放问题已区分
- [x] 文件已写入 `tasks/prd-map-link-info-panel.md`
- [x] 已提示用户使用 `/ralph-convert`（已转化为根目录 `prd.json`）
