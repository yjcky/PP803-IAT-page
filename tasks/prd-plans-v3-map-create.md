# PRD: 新建方案弹窗 + V3 路网总览（同页集成）

| 字段 | 内容 |
|------|------|
| 版本 | 1.0 |
| 日期 | 2026-05-20 |
| 状态 | 草案 |
| 功能 slug | plans-v3-map-create |

---

## 1. 概述

### 1.1 背景与问题

[plans.html](plans.html) 已具备方案列表、新建事件方案表单（事件名称 / 日期 / 时间 / 天气）及 localStorage 增删。用户已将全路网 **`data/base_link_info.csv`**（约 3759 条路段）放入项目，但新建流程仍停留在表格页弹窗，无法在地图上查看路网上下文。

[交通评估系统 V3](../Traffic%20Evaluation%20System%20V3/index.html) 的 **第 1 屏（路网总览）** 已实现基于 Leaflet + `base_link_info.csv` 的路网绘制与路段点击逻辑。需要将该能力 **集成进 plans.html 的新建流程**，实现「点新建 → 同时看到路网总览 + 填写方案弹窗」。

### 1.2 目标

- 点击「+」新建卡片后，**同一页面**进入「新建模式」：主区域 **全屏展示路网总览图**，**居中浮层**保留新建方案表单。
- 路网数据来自 **`data/base_link_info.csv`**（已就位），经 HTTP 服务加载。
- 创建方案后写入现有 `allPlans` + localStorage 逻辑，列表数据模型不变。
- 为后续「在地图上点选影响路段 `LINK_ID`」预留扩展点（MVP 可不做点选）。

### 1.3 成功指标

| 指标 | 目标值 | 衡量方式 |
|------|--------|----------|
| 新建入口响应 | 点击后 &lt; 3s 出现地图 | 本地 http.server，3759 路段可渐进/分批渲染 |
| 布局 | 弹窗 + 地图同时可见 | 列表区隐藏，地图占满主内容区，弹窗 z-index 高于地图 |
| 数据加载 | 无控制台报错 | 成功 fetch `data/base_link_info.csv` |
| 创建闭环 | 提交后方案出现在列表 | 退出新建模式后表格可见新行 |
| 取消/关闭 | 可回到列表视图 | 取消或创建成功后恢复列表布局 |

### 1.4 非目标（明确不做）

- **不实现** V3 第 2 屏双屏对比（本 PRD 仅第 1 屏总览）。
- **不实现** `link_results_*.csv` / `scenarios.csv` 加载与蓝线措施高亮（无数据时全网灰线即可）。
- **不实现** 后端 API、仿真计算。
- **不强制** 新建时必须点选路段（`LINK_ID` 为 P1 可选）。

---

## 2. 用户与场景

### 2.1 目标用户

| 角色 | 描述 | 核心诉求 |
|------|------|----------|
| 交通分析师 | 创建事件预测方案 | 新建时能看到全路网，理解空间范围 |
| 演示人员 | 路演操作 | 一条路径完成「新建 + 地图」展示 |

### 2.2 用户旅程（主路径）

```mermaid
flowchart LR
  A[plans.html 列表视图] -->|点击 +| B[新建模式]
  B --> C[全屏路网总览]
  B --> D[居中新建弹窗]
  D -->|填写并创建| E[写入方案并回列表]
  D -->|取消| A
  C -->|取消| A
```

1. 用户在列表视图点击「新建方案」卡片。
2. 页面切换为 **新建模式**：隐藏表格/Tabs/新建卡片区，显示 Leaflet 路网全屏；**新建弹窗自动打开**。
3. 用户填写事件名称、日期、时间、天气；可选浏览地图缩放平移。
4. 用户点击「创建」→ 方案加入列表并持久化 → **退出新建模式**，回到列表并 Toast 成功。
5. 用户点击「取消」或弹窗关闭 → 退出新建模式，不创建方案。

---

## 3. 功能需求

### 3.1 功能列表

| ID | 功能 | 优先级 | 说明 |
|----|------|--------|------|
| F-01 | 新建模式布局切换 | P0 | 列表视图 ↔ 新建模式（地图+弹窗） |
| F-02 | 加载并绘制路网 | P0 | 读取 `data/base_link_info.csv`，Leaflet Simple CRS |
| F-03 | 新建弹窗联动 | P0 | 点 + 时自动 `openNewPlanModal` + 进入新建模式 |
| F-04 | 取消/创建后退出新建模式 | P0 | 恢复列表 UI，销毁或隐藏地图实例 |
| F-05 | WKT 解析 | P0 | **直接复用 V3 `parseWKT`**（已支持 `MultiLineString`）；实测不通过再改 |
| F-06 | 顶栏与返回 | P1 | 新建模式显示「事件预测」+「返回列表」 |
| F-07 | 地图点选 LINK_ID | P1 | 点击路段写入隐藏字段，创建时写入 plan |
| F-08 | 已有方案蓝线高亮 | P2 | 依赖 `scenarios.csv` 后迭代 |

### 3.2 界面线框（新建模式 · 同页）

```
┌─────────────────────────────────────────────────────────────┐
│ 事件预测                              [ 返回列表 ]  (P1)     │
├─────────────────────────────────────────────────────────────┤
│                                                             │
│              Leaflet 全屏路网（灰线，V3 page1 风格）          │
│                                                             │
│         ┌─────────────────────────────┐                     │
│         │   新建事件方案（浮层 Modal）   │                     │
│         │   事件名称 / 日期 / 时间 / 天气 │                     │
│         │        [取消]  [创建]         │                     │
│         └─────────────────────────────┘                     │
│                                                             │
├─────────────────────────────────────────────────────────────┤
│ [打开] [删除] [导出 CSV]  （列表模式显示；新建模式可隐藏）      │
└─────────────────────────────────────────────────────────────┘
```

**视图状态**

| 状态 | 可见元素 | 隐藏元素 |
|------|----------|----------|
| `list` | 面包屑、新建卡片、Tab、表格、底栏 | 地图容器 |
| `create` | 面包屑、地图容器、Modal、返回列表(P1) | 新建卡片、Tab、表格 |

---

## 4. 用户故事

### US-001: 新建模式布局与切换 — P0

**故事**  
作为分析师，我希望点击「+」后页面切换到路网总览并弹出新建表单，以便在地图背景下创建方案。

**验收标准**

- [ ] AC1: Given 列表视图，When 点击「+」卡片，Then 表格/Tab/新建卡片隐藏，地图区域显示且高度 ≥ 主内容区 70vh。
- [ ] AC2: When 进入新建模式，Then 新建弹窗自动打开（`modalNew.show`）。
- [ ] AC3: When 点击取消或创建成功，Then 恢复列表视图，地图容器隐藏或卸载。
- [ ] AC4: 切换过程无 JavaScript 控制台报错。

**技术要求**

- `body` 或根容器增加状态类：`view-list` / `view-create`。
- 新增 DOM：`#mapOverview`（地图挂载点）、可选 `#mapToolbar`（返回列表）。
- 底栏在 `view-create` 时可 `display:none` 或保持仅「返回」。

**依赖**

- 无

---

### US-002: 加载 data/base_link_info.csv 并绘制路网 — P0

**故事**  
作为分析师，我希望在新建模式下看到完整路网，以便理解新加坡（或项目）道路网络范围。

**验收标准**

- [ ] AC1: Given `data/base_link_info.csv` 存在，When 进入新建模式，Then 通过 `fetch('data/base_link_info.csv')` 加载并解析。
- [ ] AC2: When 解析完成，Then Leaflet 显示全部路段折线（默认灰色 `#555`，线宽 2）。
- [ ] AC3: When 路段数 &gt; 1000，Then 仍可在 10s 内完成首次绘制或显示「加载中」后完成（允许分批 `requestAnimationFrame` 渲染）。
- [ ] AC4: 地图支持缩放、平移；使用 `L.CRS.Simple`；坐标来自 WKT 顶点。
- [ ] AC5: `file://` 打开时提示使用 http.server（沿用现有逻辑）。

**技术要求**

- 从 V3 **原样移植**：`parseCSV` / `parseCSVLine`、**`parseWKT`**、`loadBaseLinks`（仅改 `fetch` 路径为 `data/base_link_info.csv`）。
- **`parseWKT` 不修改**：项目方确认 V3 实现已支持 `data/base_link_info.csv` 中的 `MultiLineString`；集成后若抽样路段缺失/错位，再单独修复。
- **字段映射**（当前 PP803 CSV 表头）：

| CSV 列 | 用途 |
|--------|------|
| `link_id` | 路段 ID |
| `LENGTH2D` | 段长（影响后续加权；总览可不显示） |
| `NUMLANES` | 可选标签 |
| `FREESPD` | 可选 |
| `wkt_geom` | 交由 V3 `parseWKT` 解析为坐标数组 |
- Leaflet CDN：`leaflet@1.7.1` CSS/JS（与 V3 一致）。
- 地图实例单例：进入 `create` 时 `initMapOnce()`，`destroy` 时 `map.remove()` 避免重复初始化。

**依赖**

- [data/base_link_info.csv](../data/base_link_info.csv)

---

### US-003: 新建弹窗与创建流程不变 — P0

**故事**  
作为分析师，我希望在地图背景下仍用现有表单创建方案，以便字段与列表一致。

**验收标准**

- [ ] AC1: 弹窗字段仍为：事件名称、日期、时间、天气（默认晴天）。
- [ ] AC2: When 提交创建，Then 行为与现网一致：`allPlans.push` + `savePlansToStorage` + Toast + 退出新建模式 + 刷新表格。
- [ ] AC3: When 取消，Then 关闭弹窗并退出新建模式，不新增方案。

**技术要求**

- 复用 `createPlanFromForm`、`resetNewPlanForm`、`openNewPlanModal`、`closeNewPlanModal`。
- 调整 `btnNewPlan` 点击处理：`enterCreateMode()` → `openNewPlanModal()`。
- `createPlanFromForm` 末尾调用 `exitCreateMode()`。

**依赖**

- US-001

---

### US-004: 返回列表与导航 — P1

**故事**  
作为用户，我希望在新建模式中能明确返回方案列表，而不必刷新页面。

**验收标准**

- [ ] AC1: 新建模式顶栏或地图上方显示「返回列表」按钮。
- [ ] AC2: When 点击返回，Then 等同取消：关闭弹窗、退出新建模式，不保存草稿（MVP）。

**技术要求**

- 面包屑仍为单一「事件预测」（与 US-007 已定规范一致）。

**依赖**

- US-001

---

### US-005: 地图点选影响路段（可选）— P1

**故事**  
作为分析师，我希望在新建时点击地图上的路段，以便记录该方案的 `LINK_ID`。

**验收标准**

- [ ] AC1: When 在新建模式点击某条路段，Then 该路段高亮（蓝色加粗），弹窗内显示「已选路段：{link_id}」。
- [ ] AC2: When 创建方案，Then `plan` 对象增加 `link_id` 字段并写入 localStorage/导出 CSV。
- [ ] AC3: When 未点选路段，Then 仍允许创建（`link_id` 为空）。

**技术要求**

- 为后续 `scenarios.csv` 集成预留；导出 CSV 可增加列 `link_id`。

**依赖**

- US-002、US-003

---

## 5. 非功能需求

| 类别 | 要求 |
|------|------|
| 性能 | 3759 路段：优先一次性 Polyline；若卡顿则每帧最多渲染 N 条（如 200） |
| 内存 | 退出新建模式时移除 LayerGroup，避免泄漏 |
| 兼容 | Chrome / Edge 最新版；与现有 plans.html 样式共存 |
| 部署 | 仅静态资源 + `python -m http.server`，路径前缀 `data/` |
| 安全 | 地图弹窗内容 HTML 转义；无 eval |

---

## 6. 技术说明

### 6.1 架构与集成

```mermaid
flowchart TB
  subgraph plansHtml [plans.html]
    ListView[列表视图]
    CreateView[新建模式]
    Modal[新建弹窗]
    MapLib[map-overview.js 或内联模块]
  end
  CSV[data/base_link_info.csv]
  LS[localStorage pp803-plans-v1]
  ListView -->|点击 +| CreateView
  CreateView --> Modal
  CreateView --> MapLib
  CSV --> MapLib
  Modal -->|创建| LS
  Modal -->|创建| ListView
```

**代码组织建议（实现阶段）**

| 方案 | 说明 |
|------|------|
| A（推荐 MVP） | `plans.html` 内增加 `#mapOverview` + 引入 Leaflet CDN + 新建 `js/map-overview.js` 抽取 V3 绘图逻辑 |
| B | 复制 V3 `index.html` 仅 page1 片段为 template — 维护成本高，不推荐 |

**与 V3 差异处理**

| 项 | V3 | PP803 集成 |
|----|-----|------------|
| 数据路径 | 同目录 CSV | `data/base_link_info.csv` |
| WKT | `parseWKT` 通用实现 | PP803 CSV 为 **`MultiLineString`**，**直接复用 V3 函数** |
| 蓝线 | `traffic_measures.csv` | MVP 全灰；P2 接 `scenarios.csv` |
| 页面 | 独立 index.html | **同页** 视图切换 |

### 6.2 数据模型（概要）

**路网段（内存）**

```typescript
interface BaseLink {
  link_id: number;
  from_node: number;
  to_node: number;
  LENGTH2D: number;
  NUMLANES: number;
  FREESPD: number;
  coords: [number, number][]; // 仿真平面坐标 x,y
}
```

**PlanRow 扩展（P1）**

```typescript
link_id?: number; // 地图点选
```

### 6.3「接口」与文件

| 资源 | 路径 | 说明 |
|------|------|------|
| 路网 | `GET data/base_link_info.csv` | 已存在 |
| 方案列表 | `GET data/plans.csv` | 已有 |
| 页面 | `plans.html` | 集成改造目标 |

---

## 7. 依赖、风险与假设

| 类型 | 描述 | 缓解措施 |
|------|------|----------|
| 假设 | 用户通过 http.server 访问项目根目录 | 文档与 file:// 检测 |
| 假设 | `base_link_info.csv` 表结构稳定 | 解析层做列名兼容 |
| 假设 | **V3 `parseWKT` 可直接用于 PP803 路网 CSV** | 实现阶段先原样拷贝验证；不通过再改 |
| 风险 | 3759 线段首次渲染卡顿 | 分批渲染或 zoom 简化 |
| 风险 | `parseWKT` 个别路段异常（低概率） | 加载后抽样 3～5 条 link 目视 + 控制台计数 |
| 依赖 | V3 源码参考 | [Traffic Evaluation System V3/index.html](../Traffic%20Evaluation%20System%20V3/index.html) |
| 依赖 | 已有 plans 增删与导出 | [plans.html](../plans.html) |

---

## 8. 里程碑（建议）

| 阶段 | 范围 | 交付物 |
|------|------|--------|
| **MVP（P0）** | US-001 ~ US-003 | 同页新建模式 + 路网总览 + 弹窗创建闭环 |
| **V0.2（P1）** | US-004 ~ US-005 | 返回列表、点选 LINK_ID |
| **V0.3（P2）** | F-08 | scenarios 蓝线、跳转第 2 屏对比（另立 PRD） |

---

## 9. 开放问题

- [ ] Q1: 创建成功后是否停留在新建模式查看地图，还是 **默认回列表**？（PRD 默认：**回列表**）
- [ ] Q2: P1 点选路段是否 **必填**？（PRD 默认：**选填**）
- [ ] Q3: 是否需要从 V3 目录 **复制** `link_results_0.csv` 作为基准结果预览？（本 PRD **不包含**）

---

## 修订记录

| 版本 | 日期 | 说明 |
|------|------|------|
| 1.0 | 2026-05-20 | 初稿 |
| 1.1 | 2026-05-20 | 明确 `parseWKT` 直接复用 V3，不预先改造 MultiLineString |

---

## 附录：参考文件

| 文件 | 说明 |
|------|------|
| [plans.html](../plans.html) | 方案列表与新建弹窗（改造宿主） |
| [data/base_link_info.csv](../data/base_link_info.csv) | 全路网（3759 行） |
| [docs/DATA_CSV.md](../docs/DATA_CSV.md) | CSV 规范 |
| [Traffic Evaluation System V3/index.html](../Traffic%20Evaluation%20System%20V3/index.html) | V3 第 1 屏参考实现 |
