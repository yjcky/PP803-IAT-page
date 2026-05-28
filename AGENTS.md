# AGENTS.md — 开发约定

## 项目定位

**静态演示页**：纯 HTML + JS，无后端。本地用 `python -m http.server` 提供 HTTP 即可（禁止 `file://`）。

## 数据

| 用途 | 方式 |
|------|------|
| 初始/演示数据 | `data/*.csv`，页面 `fetch` 加载 |
| 运行时增删改 | 浏览器 `localStorage`（键 `pp803-plans-v1`） |
| 同步到仓库 CSV | 用户点击「导出 CSV」，手动覆盖 `data/plans.csv` |

路网等只读数据：`data/base_link_info.csv`。字段见 [docs/DATA_CSV.md](docs/DATA_CSV.md)。

## 前端

- **目标分辨率**：**1920×1080**（设计/验收基准，见 [docs/PRD.md §9.1](docs/PRD.md)）；页面**允许纵向滚动**，不要求一屏展示全部内容
- 方案列表：`plans.html`；预测结果：`index.html?simu_no=N&hour=H` + `js/map-results.js`（24 步时段、路段折线图、第三列事故传播图）
- 事故传播：`data/incident_speed_series.csv`；`js/link-topology.js`；点击 ⛔ → `#incidentPropagationPanel`
- 地图：Leaflet 1.7.1 + `js/map-overview.js`（V3 `parseWKT` 原样移植）
- 路段措施：`MapOverview.showPopup` + `.link-measure-popup`；`link_measures.csv` 含 `prohibited_lanes`、`RESULT_FILE`（指向 `link_results_N.csv`）等
- 路网页右栏：`#linkInfoPanel` 只读展示方案/道路信息（`updateLinkInfoPanel`）；与地图弹窗并存
- 弹窗/面板 `z-index` 须高于 Leaflet pane（约 2000+）
