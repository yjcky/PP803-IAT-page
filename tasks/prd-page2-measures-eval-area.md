# PRD: Page2 路段措施与评估区域（第一次迭代）

| 字段 | 内容 |
|------|------|
| 版本 | 1.0 |
| 日期 | 2026-05-29 |
| 状态 | 草案 |
| 功能 slug | page2-measures-eval-area |

## 1. 概述

### 1.1 背景与问题

`plans.html` 的 **Page2（路网编辑 / `view-create`）** 当前路段弹窗含「是否禁行」「是否收取拥堵费」开关，禁行车道为自由文本；右栏道路信息与底栏「预测」按钮布局分散；页面在 1920×1080 下可能出现纵向滚动。用户需在配置措施后框选评估展示范围，再进入预测结果页，但仿真仍基于**全路网**结果文件。

### 1.2 目标

- 简化路段措施录入：去掉禁行/收费开关；禁行车道改为 **1–3 下拉**；新增 **开始时间（HH:mm）** 与 **持续时间（15 分钟步长）**，写入 `link_measures.csv`。
- 右栏信息分区展示禁行与收费；**预测**按钮固定在「方案基本信息」框内。
- Page2 **占满视口、无页面级滚动**（1920×1080 基准）。
- 新增 **绘制评估区域**：地图矩形框选 → 命中路段高亮/记录 → 点击预测跳转 `index.html`，经 **URL 传参** 限定结果页展示路网；仿真数据仍读全量 `link_results_{N}.csv`。

### 1.3 成功指标

| 指标 | 目标值 | 衡量方式 |
|------|--------|----------|
| 措施保存 | 弹窗保存后 localStorage + 导出 CSV 含新字段 | 导出 `link_measures.csv` 检查列 |
| 布局 | Page2 无 `body`/`html` 纵向滚动条 | 1920×1080 Chrome 目测 + DevTools |
| 评估区域 | 框选后方案栏展示范围尺寸；预测 URL 带参 | 跳转 `index.html` 仅绘制框内路段 |
| 删除措施 | 弹窗「删除」后该路段无措施记录 | 道路信息恢复为无措施态 |

### 1.4 非目标（明确不做）

- **不实现** 真实后端仿真或改写 `link_results_*.csv` 裁剪逻辑。
- **不将** 评估区域写入 `plans.csv` / `link_measures.csv`（仅 URL）。
- **不改造** Page1 方案列表表格布局（本迭代仅 Page2）。
- **不强制** 同步更新 `scenarios.csv` 生成脚本（可后续迭代）。

---

## 2. 用户与场景

### 2.1 目标用户

| 角色 | 描述 | 核心诉求 |
|------|------|----------|
| 交通分析师 | 在地图上配置车道/收费措施 | 快速录入时段化措施，减少开关误操作 |
| 演示人员 | 路演从配置到结果 | 框选 CBD 等区域，结果页聚焦展示 |

### 2.2 用户旅程（主路径）

```mermaid
flowchart LR
  A[Page2 路网编辑] --> B[点击路段配置措施]
  B --> C[保存：车道/费用 + 开始时间 + 持续时间]
  C --> D[绘制评估区域]
  D --> E[矩形框选路网]
  E --> F[方案栏显示评估范围]
  F --> G[点击预测]
  G --> H[index.html 仅展示框选路段]
```

1. 用户进入 Page2，点击路段打开弹窗。
2. 按测试类型填写措施（车道管控：禁行车道下拉 + 时间；收费评估：费用 + 时间），保存。
3. 点击「绘制评估区域」，在地图上拖拽矩形；系统计算框内路段并预览高亮。
4. 方案基本信息栏显示评估范围（如宽高或路段数）；点击「预测」。
5. 短暂 loading 后跳转 `index.html?simu_no=N&eval_bbox=...`（及必要参数），结果地图**仅绘制**评估区域内路段；底层仍加载完整结果 CSV。

---

## 3. 功能需求

### 3.1 功能列表

| ID | 功能 | 优先级 | 说明 |
|----|------|--------|------|
| F-01 | 路段弹窗字段简化 | P0 | 去掉是否禁行/是否收费；禁行车道下拉 1–3 |
| F-02 | 开始时间 + 持续时间 | P0 | HH:mm + 15min 步长整数；写入措施与 CSV |
| F-03 | 右栏信息分区 | P0 | 禁行与收费分块展示；导出表逻辑分列 |
| F-04 | 预测按钮入栏 + 满屏布局 | P0 | 按钮在方案基本信息内；Page2 无滚动 |
| F-05 | 绘制评估区域 | P0 | 矩形框选、路段命中、URL 传参 |
| F-06 | 结果页按评估区域展示 | P0 | `index.html` / `map-results.js` 读取 URL 过滤绘制 |
| F-07 | 旧数据兼容 | P1 | 导入含 `is_prohibited` 的旧 CSV 仍可编辑 |

---

## 4. 用户故事

### US-001: 路段弹窗去掉开关并改下拉 — P0

**故事**  
作为交通分析师，我希望配置路段措施时不再选择「是否禁行/是否收费」，而是直接填写具体车道或费用，以便减少多余步骤并与业务语义一致（无措施 = 无记录）。

**验收标准**

- [ ] AC1: Given 测试类型为「车道管控」，When 打开路段弹窗，Then **不显示**「是否禁行」单选；显示「禁行车道」**下拉框**，选项为 `1`、`2`、`3`（单选）。
- [ ] AC2: Given 测试类型为「收费评估」，When 打开路段弹窗，Then **不显示**「是否收取拥堵费」单选；**直接显示**费用数字输入框（必填，≥0）。
- [ ] AC3: Given 某路段从未保存措施，When 查看弹窗，Then 车道下拉默认空或占位「请选择」；保存前须选车道/填费用。
- [ ] AC4: Given 用户点击弹窗「删除」，When 确认删除，Then 该 `simu_no + link_id` 措施从内存与 localStorage 移除；地图标记与右栏恢复无措施态。

**技术要求**

- 修改 `plans.html` 中 `buildLinkPopupHtml`、`bindLinkPopupEvents`、保存校验逻辑。
- 保存车道管控措施时：`prohibited_lanes` 存单值字符串如 `"2"`；不再写入 `is_prohibited`（或导出时由 `prohibited_lanes` 非空推导为 `1`，见 US-002）。
- 车道号仍校验 `1 ≤ n ≤ link.NUMLANES`（若 NUMLANES &lt; 3，下拉仅展示有效选项）。
- `refreshMeasureVisual`：有 `prohibited_lanes` 即视为禁行展示；有 `fee_amount` 即视为收费展示。

**依赖**

- 现有 `MapOverview.setMeasureMarkers`。

---

### US-002: 开始时间与持续时间 — P0

**故事**  
作为交通分析师，我希望为每条路段措施指定生效开始时间与持续时长，以便后续仿真与展示能对齐时段。

**验收标准**

- [ ] AC1: Given 路段弹窗（任一侧试类型），When 查看表单，Then 显示「开始时间」（`type="time"` 或等价，格式 **HH:mm**）与「持续时间」（整数输入，单位 **15 分钟**，最小 1）。
- [ ] AC2: When 用户保存措施，Then 内存对象含 `start_time`、`duration`；导出 `link_measures.csv` 含对应列。
- [ ] AC3: When 重新打开已保存路段，Then 开始时间与持续时间回显正确。
- [ ] AC4: Given 开始时间为空或持续时间 &lt; 1，When 点击保存，Then Toast 提示校验失败且不写入。

**技术要求**

- **CSV 列扩展**（`LINK_MEASURES_COLUMNS`）：
  - `start_time`：字符串，`HH:mm`（如 `07:30`）
  - `duration`：整数，表示持续多少个 **15 分钟**（如 `4` = 1 小时）
- 列顺序建议：`simu_no,link_id,prohibited_lanes,fee_amount,start_time,duration,RESULT_FILE`；`is_prohibited`、`has_congestion_fee` **从界面与导出新列中移除**；导入旧文件时若存在旧列，按非空 `prohibited_lanes` / `fee_amount` 迁移，忽略或丢弃布尔列。
- 更新 `docs/DATA_CSV.md` §7 `link_measures.csv` 字段说明。
- 演示数据 `data/link_measures.csv` 补充新列样例行。

**依赖**

- localStorage 结构 `linkMeasures` 同步扩展。

---

### US-003: 右栏与导出表禁行/收费分列 — P0

**故事**  
作为用户，我希望在道路基本信息中清楚区分禁行与收费两类措施，导出 CSV 时字段语义也分离，以便阅读与对接。

**验收标准**

- [ ] AC1: Given 测试类型为车道管控且路段有措施，When 查看右栏「道路基本信息」，Then 展示 **禁行措施** 区块：禁行车道、开始时间、持续时间；**不展示**费率行（或显示「—」）。
- [ ] AC2: Given 测试类型为收费评估且路段有措施，When 查看右栏，Then 展示 **收费措施** 区块：费率、开始时间、持续时间；**不展示**禁行车道行。
- [ ] AC3: When 导出 CSV，Then 每行仅填充与该 `test_type` 相关的措施列（另一类型列为空）；不再依赖 `is_prohibited` / `has_congestion_fee` 列。

**技术要求**

- 重构 `renderRoadInfoSection`：按 `test_type` 渲染两个逻辑区块（可用小标题「禁行措施」「收费措施」）。
- `linkMeasuresToCsv` / `parseLinkMeasures` 适配新 schema。

---

### US-004: 预测按钮固定与 Page2 满屏无滚动 — P0

**故事**  
作为演示人员，我希望预测入口固定在方案信息旁，且编辑页一屏展示完整，以便 1920×1080 演示不出现页面滚动条。

**验收标准**

- [ ] AC1: Given `body.view-create`，When 查看右栏，Then 「预测」按钮位于 **方案基本信息** `section` 底部（`#planInfoDl` 下方），右对齐或全宽主按钮样式与现有 `.btn-primary` 一致。
- [ ] AC2: Given Page2，When 在 1920×1080 视口，Then **页面级**（`html`/`body`）无纵向滚动条；地图 + 右栏在顶栏下方填满剩余高度。
- [ ] AC3: When 不在 `view-create`，Then 原列表页底栏行为不变；浮动 `#mapPredictBar` 移除或不再用于 Page2。
- [ ] AC4: Given 预测进行中，Then 按钮禁用并显示「预测中…」；overlay 仍覆盖地图区。

**技术要求**

- CSS：`body.view-create { height: 100vh; overflow: hidden; }`；`.map-layout` 使用 `flex: 1` + `min-height: 0` 替代 `calc(100vh - 100px)` 引发溢出的组合。
- 将 `#btnPredictTest` DOM 移入 `#linkInfoPanel` 第一个 `section`；删除右下角 `#mapPredictBar` 在 create 模式下的展示。
- 右栏若内容过多，仅 **右栏内部** 可 `overflow-y: auto`（优先压缩间距使预测按钮可见）。

**依赖**

- 现有 `runPredictionTest`、`setPredictRunning`。

---

### US-005: 绘制评估区域（框选路网） — P0

**故事**  
作为交通分析师，我希望在预测前用矩形框选需要关注的路网范围，以便结果页聚焦展示，而仿真仍使用全路网结果。

**验收标准**

- [ ] AC1: Given Page2，When 用户点击「绘制评估区域」，Then 进入框选模式：光标变为十字/框选样式，可在 `#mapOverview` 上拖拽绘制 **axis-aligned 矩形**。
- [ ] AC2: When 用户完成拖拽，Then 计算与矩形 **相交** 的所有路段（线段与矩形相交或任一端点在矩形内，实现可统一为：折线任一点在矩形内或线段与矩形边相交）；命中路段 **高亮预览**（如加粗/半透明填充），并在方案基本信息显示 **评估范围**（建议：`宽 × 高` 平面坐标单位，或 `约 W×H` + **命中路段数**）。
- [ ] AC3: Given 未框选评估区域，When 点击「预测」，Then Toast 提示须先绘制评估区域（**阻塞跳转**）。
- [ ] AC4: When 再次点击「绘制评估区域」，Then 清除旧矩形与命中集，可重新框选。
- [ ] AC5: When 框选完成，Then 内存保存 bbox：`{ xmin, ymin, xmax, ymax }`（与 `base_link_info` / Leaflet `CRS.Simple` 坐标一致）。

**技术要求**

- 工具栏或方案栏增加按钮 `#btnDrawEvalArea`（文案：**绘制评估区域**）；与 Leaflet 地图交互可用 `L.Draw` 简易矩形或自研 `mousedown/move/up` + `L.rectangle`。
- 命中算法遍历 `MapOverview` 已加载 `baseLinks` 几何，避免重复 fetch。
- 方案栏新增只读项：**评估范围**（未框选显示「未绘制」）。
- **不写 CSV / localStorage 持久化**（刷新 Page2 可丢失，用户需重框；可接受）。

**依赖**

- `js/map-overview.js` 暴露链接几何或选中回调。

---

### US-006: 预测跳转携带评估区域并在结果页过滤展示 — P0

**故事**  
作为用户，我希望点击预测后结果页只展示框选范围内的路网，同时速度/指标仍来自全量仿真文件。

**验收标准**

- [ ] AC1: When 用户完成框选并点击预测，Then 跳转 URL 形如：  
  `index.html?simu_no={N}&eval_bbox={xmin},{ymin},{xmax},{ymax}`  
  （坐标保留合理精度，如 1 位小数；须 `encodeURIComponent`）
- [ ] AC2: Given 带 `eval_bbox` 的 URL，When `index.html` 加载，Then 地图 **仅绘制** bbox 内命中路段；图例/统计可注明「评估区域展示」。
- [ ] AC3: Given 带 `eval_bbox`，When 读取 `link_results_{N}.csv`，Then **仍加载全文件**；仅渲染子集；点击、折线图、事故传播等交互限定在子集路段（子集外不可点或不存在）。
- [ ] AC4: Given URL 无 `eval_bbox`，When 打开结果页，Then 行为与现网一致（全路网绘制）。

**技术要求**

- 修改 `plans.html` `runPredictionTest`：使用当前编辑方案的 `simu_no`（非写死 `CONFIG.showcaseSimuNo`，除非演示兜底）；拼接 `eval_bbox`。
- 修改 `js/map-results.js`：解析 `eval_bbox`；在 `drawLinksOnLayer` 或加载后过滤 `baseLinks` / 绘制列表；复用与 Page2 一致的命中规则。
- 结果页标题或副标题可显示评估范围尺寸（只读，与 Page2 一致）。

**依赖**

- US-005 bbox 数据在点击预测时可用。

---

### US-007: 旧数据与导出兼容 — P1

**故事**  
作为维护人员，我希望旧版 `link_measures.csv` 仍可导入编辑，避免演示数据中断。

**验收标准**

- [ ] AC1: Given CSV 含 `is_prohibited=1` 与 `prohibited_lanes`，When 导入，Then 弹窗正确回显下拉车道与时间（时间为空则须用户补填后保存）。
- [ ] AC2: When 导出新 CSV，Then 文件含 `start_time`、`duration` 列；不含 `is_prohibited`、`has_congestion_fee`（或文档标明废弃）。

**技术要求**

- `parseLinkMeasuresRow` 兼容读旧列；写出新 schema only。

---

## 5. 非功能需求

| 类别 | 要求 |
|------|------|
| 性能 | 框选命中 ≤3759 路段时计算 &lt; 200ms（同步遍历可接受） |
| 可用性 | 框选模式 Esc 取消；按钮状态明确（绘制中/已绘制） |
| 兼容性 | Chrome/Edge 最新版；1920×1080 为验收基准，允许纵向滚动仅出现在右栏内部 |
| 可访问性 | 按钮保留 `aria-label`；时间输入可键盘操作 |

---

## 6. 技术说明

### 6.1 架构与集成

| 模块 | 变更 |
|------|------|
| `plans.html` | 弹窗 HTML/保存逻辑、右栏渲染、布局 CSS、评估区域交互、预测 URL |
| `js/map-overview.js` | 可选：框选层、路段几何查询辅助 |
| `js/map-results.js` | 解析 `eval_bbox`，过滤绘制 |
| `data/link_measures.csv` | 新列样例 |
| `docs/DATA_CSV.md` | §7 更新 |

### 6.2 数据模型（概要）

**措施对象（内存 / localStorage）**

```javascript
{
  simu_no: number,
  link_id: number,
  prohibited_lanes: string,  // "1"|"2"|"3" 或 ""
  fee_amount: string|number, // 收费评估时必填
  start_time: string,        // "HH:mm"
  duration: number,          // 15min 为单位，>=1
  RESULT_FILE: string
}
```

**评估区域（仅会话 / URL）**

```javascript
// Page2 内存
evalBbox: { xmin, ymin, xmax, ymax } | null

// URL
eval_bbox=xmin,ymin,xmax,ymax
```

**命中规则**：路段折线任意相邻两点连线段与矩形相交，或任意顶点 `(x,y)` 满足 `xmin≤x≤xmax && ymin≤y≤ymax`。

### 6.3 界面线框（要点）

```
┌─────────────────────────────────────────────┬──────────────────┐
│ 路网总览 + 框选矩形                          │ 方案基本信息      │
│                                             │  …               │
│                                             │  评估范围: 1200×800│
│                                             │  [绘制评估区域]    │
│                                             │  [预测]            │
│                                             ├──────────────────┤
│                                             │ 道路基本信息      │
│                                             │  【禁行措施】/【收费】│
└─────────────────────────────────────────────┴──────────────────┘
```

### 6.4 API / 接口（概要）

| 方法 | 路径 | 说明 |
|------|------|------|
| — | 无后端 | 静态页 + CSV + localStorage |

---

## 7. 依赖、风险与假设

| 类型 | 描述 | 缓解措施 |
|------|------|----------|
| 风险 | `map-results.js` 多处假定全路网绘制，过滤遗漏 | 集中 `getDisplayLinks()` 单点过滤 |
| 风险 | 去掉布尔列后旧脚本依赖 `is_prohibited` | 导入兼容 + 文档注明废弃 |
| 假设 | 评估区域仅用平面坐标 bbox，与 V3 `CRS.Simple` 一致 | 与 `parseWKT` 坐标系对齐 |
| 假设 | 每条措施必须填开始时间与持续时间 | 保存时强校验 |
| 依赖 | Leaflet 1.7.1 已加载 | 框选层 z-index &gt; 路网 |

---

## 8. 里程碑（建议）

| 阶段 | 范围 | 交付物 |
|------|------|--------|
| MVP | US-001～006 P0 | 可演示完整路径 Page2 → index |
| V1.1 | US-007 + 文档 | 旧 CSV 迁移说明、演示数据更新 |

---

## 9. 开放问题

- [ ] Q1: 持续时间 UI 是否显示换算提示（如「4 = 1 小时」）？默认 **显示**。
- [ ] Q2: 框选是否允许与路段点击弹窗同时操作？默认 **框选模式禁用路段弹窗**，退出框选后恢复。
- [ ] Q3: `index.html` 无 `eval_bbox` 时是否 Toast 警告？默认 **静默全路网**（兼容旧链接）。
