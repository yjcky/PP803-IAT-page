# PRD: 路段点选地图锚点弹窗（禁行 / 拥堵费）

| 字段 | 内容 |
|------|------|
| 版本 | 1.1 |
| 日期 | 2026-05-22 |
| 状态 | 已确认产品决策 |
| 功能 slug | link-segment-popup |

---

## 1. 概述

### 1.1 背景与问题

[plans.html](../plans.html) 新建模式已支持点击路网路段，但当前 **「路段信息」为页面右侧固定面板**，与参考交互（弹窗锚定在路段上、底部保存/删除）不一致。字段仅为「封闭车道」文本，未覆盖 **是否禁行、禁行车道数、是否收取拥堵费、费用金额** 等业务项。

用户希望点选路段时，弹窗 **出现在该路段附近**（参考交通评估类产品的路段 Tooltip/Popup），便于对照空间位置配置措施。

### 1.2 目标

- 点击路段后，在 **地图坐标锚点** 显示浮层弹窗（非右侧固定栏）。
- 弹窗内可配置：**是否禁行**、**禁行几条车道**、**是否收取拥堵费**、**费用金额**；底部 **保存**、**删除**。
- 配置与当前编辑中的方案关联，写入现有 **localStorage**（`pp803-plans-v1`）；支持 **导出 CSV** 手动同步到 `data/`（静态演示，无后端写盘）。
- 与 [docs/DATA_CSV.md](../docs/DATA_CSV.md) 中 `scenarios.csv` 字段语义对齐，便于后续接第 2 屏对比。

### 1.3 成功指标

| 指标 | 目标值 | 衡量方式 |
|------|--------|----------|
| 弹窗位置 | 出现在点击路段附近，随地图平移/缩放合理更新或关闭 | 本地 http.server 人工验收 |
| 表单闭环 | 保存后刷新页面数据仍在 | localStorage 中对应方案含路段措施 |
| 删除 | 删除后该路段措施清空，地图高亮恢复默认 | 再次点击路段为空表单 |
| 性能 | 点击弹窗 &lt; 200ms 出现（路网已加载后） | 无卡顿、无控制台报错 |

### 1.4 非目标（明确不做）

- **不实现** 后端 API 或自动写 `data/scenarios.csv` 到磁盘。
- **不实现** V3 第 2 屏双屏对比、仿真结果加载（另立 PRD）。
- **不实现** 参考图中的「方向」「禁行车辆类型（货车/小客车图标）」——纳入开放问题，MVP 不做。
- **不实现** 同方案多路段并存（**每方案仅保留一条路段措施**；点选新路段 **覆盖** 旧配置，见 §1.5）。

### 1.5 已确认产品决策（2026-05-22）

| 编号 | 问题 | 决定 |
|------|------|------|
| Q1 | 关闭弹窗（×）时未保存的修改 | **直接丢弃**，不二次确认 |
| Q2 | 数据落盘格式 | **`plans.csv` 扩列**（见 §6.2）；`closed_lanes` 列为遗留列，新数据以结构化列为准，导入时若仅有 `closed_lanes` 可尝试解析为 `prohibited_lane_count`（可选） |
| Q4 | 同方案点选第二个路段 | **覆盖**：新 `link_id` 与措施字段替换原值，不追加多行 |

---

## 2. 用户与场景

### 2.1 目标用户

| 角色 | 描述 | 核心诉求 |
|------|------|----------|
| 交通分析师 | 在路网背景下配置事件/收费 | 点哪段路，就在哪段路上改参数 |
| 演示人员 | 路演操作 | 交互与参考系统一致，保存/删除清晰 |

### 2.2 用户旅程（主路径）

```mermaid
flowchart TD
  A[新建模式 / 路网页] -->|点击路段折线| B[地图锚点弹窗打开]
  B --> C[填写禁行/拥堵费]
  C -->|保存| D[写入当前方案 localStorage]
  C -->|删除| E[清除该路段措施]
  B -->|点 × 或点地图空白| F[关闭弹窗不保存或按产品约定]
  D --> G[可选: 导出 CSV 覆盖 data/]
```

1. 用户进入新建模式（或已创建方案后继续点选路段）。
2. 点击某条灰色/蓝色路段 → 弹窗锚定在该路段中点或点击点附近。
3. 用户设置是否禁行、禁行车道数、是否拥堵费、费用 → **保存**。
4. 若需取消该路段配置 → **删除**。
5. 关闭弹窗继续浏览地图；底栏 **导出 CSV** 可将数据带出到 `data/`。

---

## 3. 功能需求

### 3.1 功能列表

| ID | 功能 | 优先级 | 说明 |
|----|------|--------|------|
| F-01 | 地图锚点弹窗 | P0 | Leaflet `L.popup` 或自绘 div + `latLng`，替换右侧 `#linkDetailPanel` |
| F-02 | 禁行配置 | P0 | 是否禁行 + 禁行车道数（数字，≤ 当前车道数） |
| F-03 | 拥堵费配置 | P0 | 是否收取拥堵费 + 费用金额（启用时必填） |
| F-04 | 保存 / 删除 | P0 | 底部蓝「保存」、红「删除」；右上角 × 关闭 |
| F-05 | 标题与只读信息 | P1 | 标题为道路名称（路段 ID + 节点）；可选展示道路等级、当前车道数 |
| F-06 | 地图视觉反馈 | P1 | 已配置禁行路段显示禁行图标或加粗红色样式（参考图 ⛔） |
| F-07 | 导出 scenarios.csv | P2 | 导出时生成/合并 `scenarios` 片段供手动放入 `data/` |

---

## 4. 用户故事

### US-001: 路段锚点弹窗 — P0

**故事**  
作为分析师，我希望点击路段后弹窗出现在该路段旁边，以便对照地理位置填写参数。

**验收标准**

- [ ] AC1: Given 新建模式且路网已绘制，When 点击某路段，Then 弹窗锚点在该路段附近（Leaflet popup 或等效），**不再使用** 右侧固定 `#linkDetailPanel` 作为主交互。
- [ ] AC2: When 弹窗打开，Then 显示路段标题（至少含 `link_id`，推荐 `路段 {id}（节点 A → B）`）。
- [ ] AC3: When 点击弹窗右上角 × 或地图其他区域关闭弹窗，Then **丢弃**本次未点「保存」的表单修改，不写入 localStorage，且不弹出确认框。
- [ ] AC4: When 地图缩放/平移，Then 弹窗随 Leaflet 行为更新位置或关闭，无错位穿帮。
- [ ] AC5: Given `python -m http.server` 访问，When 完整操作，Then 控制台无报错。

**技术要求**

- 在 `js/map-overview.js` 的 `selectLink` 中传入点击 `latLng` 或计算折线中点 `latLng`。
- 弹窗 `z-index` 高于路网图层；样式：白底、圆角、阴影、底部三角指向路段（参考截图）。
- 移除或隐藏现有 `position: fixed; right: 24px` 的 `#linkDetailPanel` 交互入口。

**依赖**

- 已有 `MapOverview.init`、`getLinkById`、`base_link_info.csv`。

---

### US-002: 禁行与拥堵费表单 — P0

**故事**  
作为分析师，我希望在弹窗中选择是否禁行、填写禁行车道数，并配置是否收取拥堵费及金额，以便表达事件占道与拥堵费政策。

**验收标准**

- [ ] AC1: When 弹窗打开，Then 包含控件：**是否禁行**（是/否，单选或开关）、**禁行几条车道**（数字输入，默认 1）。
- [ ] AC2: When 「是否禁行」为否，Then 「禁行几条车道」禁用或隐藏。
- [ ] AC3: When 「是否禁行」为是，Then 「禁行几条车道」必填，且为整数 ≥ 1，且 ≤ 该路段 `NUMLANES`（来自 `base_link_info`）。
- [ ] AC4: When 弹窗打开，Then 包含：**是否收取拥堵费**（是/否）、**费用是多少**（数字输入，单位 SGD 或无量纲数值，MVP 仅数字）。
- [ ] AC5: When 「是否收取拥堵费」为否，Then 「费用」禁用或隐藏。
- [ ] AC6: When 「是否收取拥堵费」为是，Then 「费用」必填且 ≥ 0。

**技术要求**

- 表单字段命名建议（存入 plan 对象）：

```javascript
{
  link_id: number,
  is_prohibited: boolean,      // 是否禁行
  prohibited_lane_count: number, // 禁行几条车道
  has_congestion_fee: boolean,   // 是否收取拥堵费
  fee_amount: number | ""        // 费用是多少
}
```

- 与 `scenarios.csv` 映射（导出/后续集成）：
  - `is_prohibited` + `prohibited_lane_count` → `NUMLANES_ORIG` / `NUMLANES_NEW`（`NUMLANES_NEW = NUMLANES_ORIG - count`，全禁行时 `NUMLANES_NEW = 0`）
  - `has_congestion_fee` + `fee_amount` → `PLAN_TYPE=congestion_pricing` 时 `FEE_RATE`
- **`plans.csv` 扩列**（`EXPORT_COLUMNS`）：`link_id`、`is_prohibited`、`prohibited_lane_count`、`has_congestion_fee`、`fee_amount`；保留 `closed_lanes` 列但 **不再写入新数据**（遗留兼容，导入可读）。
- CSV 布尔列建议：`0`/`1` 或 `true`/`false`（实现时统一一种并写入 DATA_CSV.md）。

**依赖**

- US-001。

---

### US-003: 保存与删除 — P0

**故事**  
作为分析师，我希望点击保存将路段配置写入当前方案，点击删除可清除该路段配置，以便管理措施。

**验收标准**

- [ ] AC1: When 已创建方案（`mapEditingPlanId` 有值）且点击 **保存**，Then 将 US-002 字段写入该方案并 `savePlansToStorage()`，Toast「已保存」。
- [ ] AC2: When 尚未创建方案且点击 **保存**，Then 写入 `pendingLinkSelection`（或等价缓存），Toast「已记录，创建方案时将一并保存」；创建方案时合并进新方案。
- [ ] AC3: When 点击 **删除**，Then 清空当前方案（或 pending）中该 `link_id` 的措施字段；关闭弹窗；地图路段恢复未配置样式。
- [ ] AC4: When 删除后再次点击同路段，Then 表单为默认空值（否/空）。
- [ ] AC5: When 保存校验失败（如禁行车道数 &gt; NUMLANES），Then 不写入并 Toast 提示原因。
- [ ] AC6: When 当前方案已有路段 A 的配置且用户点选路段 B 并保存，Then **覆盖**为路段 B 的措施（仅保留一个 `link_id`），路段 A 配置不再保留。

**技术要求**

- 替换现有 `saveLinkDetailPanel` / `closed_lanes` 主逻辑；`closed_lanes` 仅作 CSV 遗留列。
- 不改变列表页其他 UI（表格、批量操作、新建弹窗 × 等）行为。

**依赖**

- US-001、US-002；现有 `mapEditingPlanId`、`pendingLinkSelection`。

---

### US-004: 地图视觉反馈（禁行标识）— P1

**故事**  
作为演示人员，我希望已配置禁行的路段在地图上有明显标记，以便观众识别。

**验收标准**

- [ ] AC1: Given 某路段已保存且 `is_prohibited=true`，When 查看地图，Then 该路段显示禁行相关样式（如红色加粗、或中点 ⛔ 图标，参考用户截图）。
- [ ] AC2: When **删除** 该路段措施，Then 样式恢复默认灰色路段。

**技术要求**

- 可在 `linkLayer` 上增加 `L.marker` 或 `setStyle`；注意 3759 路段性能，仅对已配置路段加 marker。

**依赖**

- US-003。

---

### US-005: Export 与数据文档 — P1

**故事**  
作为维护人员，我希望导出 CSV 能带上路段措施字段，并能在文档中找到字段说明，以便手动更新 `data/`。

**验收标准**

- [ ] AC1: When 点击「导出 CSV」，Then 下载文件包含扩列：`is_prohibited`、`prohibited_lane_count`、`has_congestion_fee`、`fee_amount`（及 `link_id`）；含空列 `closed_lanes` 表头以兼容旧文件。
- [ ] AC2: [docs/DATA_CSV.md](../docs/DATA_CSV.md) 更新 `plans.csv` 或说明 `scenarios.csv` 与弹窗字段对照表。

**技术要求**

- 静态演示：仍为用户手动覆盖 `data/plans.csv`；不引入 `dev_server`。

**依赖**

- US-003。

---

## 5. 非功能需求

| 类别 | 要求 |
|------|------|
| 性能 | 弹窗打开不触发全路网重绘；仅更新当前路段样式 |
| 可用性 | 表单标签中文；保存/删除按钮颜色区分（蓝/红） |
| 兼容性 | Chrome/Edge 最新版；Leaflet 1.7.1；目标分辨率 **1920×1080**（允许纵向滚动，见 docs/PRD.md §9.1） |
| 可维护性 | 弹窗 HTML/CSS 可集中在 `plans.html` 或拆 `js/link-popup.js` |

---

## 6. 技术说明

### 6.1 架构与集成

```
plans.html (新建模式)
    → MapOverview.init / onLinkSelect(linkId, latLng)
    → openLinkPopup(linkId, latLng)   // 新建
    → saveLinkMeasure() / deleteLinkMeasure()
    → savePlansToStorage()
```

- **移除**：右侧固定 `#linkDetailPanel` 作为主 UI（可删 DOM 或仅保留调试）。
- **推荐**：`L.popup({ closeButton: true, className: 'link-measure-popup' })` + `bindPopup` 动态 `setContent`，或 `openOn(map)` 单次打开。

### 6.2 数据模型（概要）

**运行时（每方案一条措施，嵌在 plan 对象）**

| 字段 | 类型 | 说明 |
|------|------|------|
| `link_id` | number | 路段 ID（点选新路段保存时 **覆盖**） |
| `is_prohibited` | boolean | 是否禁行 |
| `prohibited_lane_count` | number | 禁行几条车道 |
| `has_congestion_fee` | boolean | 是否收取拥堵费 |
| `fee_amount` | number | 费用金额 |
| `closed_lanes` | string | **遗留**，新保存不写；导入旧 CSV 时可读 |

**`plans.csv` 导出列（扩列，已确认）**

```
..., link_id, closed_lanes, is_prohibited, prohibited_lane_count, has_congestion_fee, fee_amount
```

| CSV 列 | 类型 | 说明 |
|--------|------|------|
| `is_prohibited` | 0/1 | 是否禁行 |
| `prohibited_lane_count` | 整数 | 禁行车道数；未禁行时为空或 0 |
| `has_congestion_fee` | 0/1 | 是否收取拥堵费 |
| `fee_amount` | 数值 | 费用；未收费时为空或 0 |
| `closed_lanes` | 字符串 | 遗留列，导出留空 |

**与 scenarios.csv 对齐（后续）**

| 弹窗字段 | scenarios 列 |
|----------|----------------|
| 禁行 + 车道数 | `NUMLANES_ORIG`, `NUMLANES_NEW` |
| 拥堵费 + 金额 | `FEE_RATE`, `PLAN_TYPE` |
| 路段 | `LINK_ID`, `SIMU_NO` |

### 6.3 UI 线框（弹窗）

```
┌─────────────────────────────┐
│ 路段 11111（节点 2652→1781） │  ×
├─────────────────────────────┤
│ 是否禁行    ○ 是  ○ 否       │
│ 禁行几条车道  [  1  ]        │
│ 是否收取拥堵费 ○ 是  ○ 否    │
│ 费用是多少    [  3.0 ]       │
├─────────────────────────────┤
│      [ 保存 ]    [ 删除 ]    │
└──────────────▼──────────────┘
        （指向路段）
```

---

## 7. 依赖、风险与假设

| 类型 | 描述 | 缓解措施 |
|------|------|----------|
| 决策 | 每方案仅 **一条** 路段措施，新点选 **覆盖** | 已实现于 US-003 AC6 |
| 假设 | 道路名称仍用 `link_id` + 节点，无独立路名 CSV | 标题格式与现网一致 |
| 风险 | Leaflet popup 内表单事件与地图 click 冲突 | `L.DomEvent.disableClickPropagation` |
| 风险 | 同时选拥堵费与禁行时的 `PLAN_TYPE` 语义 | MVP 允许并存；导出时以主 `plan_type` 为准，措施字段都保留 |
| 依赖 | `base_link_info.csv` 含 `NUMLANES`、`LEVEL` | 已有 |

---

## 8. 里程碑（建议）

| 阶段 | 范围 | 交付物 |
|------|------|--------|
| MVP | US-001～003 | 锚点弹窗 + 表单 + 保存删除 + localStorage |
| V1 | US-004～005 | 地图图标 + 导出列 + 文档 |
| V2 | F-07 | scenarios 导出 |

---

## 9. 开放问题

- [x] Q1: 关闭弹窗（×）时未保存的修改 → **丢弃**（§1.5）
- [x] Q2: `plans.csv` → **扩列**；`closed_lanes` 遗留只读兼容（§6.2）
- [ ] Q3: 是否需要在弹窗中恢复参考图的 **方向**、**禁行车辆类型（货车/小客车）**？若需要，列入 V1 并定义 CSV 字段。
- [x] Q4: 同方案第二个路段 → **覆盖**（§1.5、US-003 AC6）
