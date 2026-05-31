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
- 方案列表：`plans.html`；预测结果：`index.html?simu_no=N&slot=S`（或兼容 `?hour=H`）+ `js/map-results.js`（96 步 15min、路段时序 scrubber、第三列事故传播）
- Page3：**无工具栏时刻条**；默认 slot=32（08:00）；「交通扰动」切换方案−基准 Δ 着色；时序图仅绘当前指标
- Page3 方案交通：基准 + 泊松扰动（5%，速度/流量↓、延误↑）；事故刚发生扰动最大并随时间衰减；**hop 越远生效越晚**（每 hop 延迟 15min）；λ∝路段权重×hop 衰减
- Page3 方案指数侧栏：`#schemeIndexPanel` 在 `#mapWorkspace` 地图右侧；前/中/后 Tab 切换 Δ 指数 + 事故中均值 + 路段 Top5；流量展示 **veh/h**（15min×4）；速度 **km/h**
- 事故传播：`data/incident_speed_series.csv`；`js/link-topology.js`；点击 ⛔ → `#incidentPropagationPanel`
- 地图：Leaflet 1.7.1 + `js/map-overview.js`（V3 `parseWKT` 原样移植）
- 路段措施：`MapOverview.showPopup` + `.link-measure-popup`；`link_measures.csv` 含 `prohibited_lanes`、`RESULT_FILE`（指向 `link_results_N.csv`）等
- 路网页右栏：`#linkInfoPanel` 只读展示方案/道路信息（`updateLinkInfoPanel`）；与地图弹窗并存
- 弹窗/面板 `z-index` 须高于 Leaflet pane（约 2000+）

## Git（Ralph / 功能提交）

参照仓库历史，不用官方 Ralph 的 `feat: US-00X - Title`：

- `feat(预测结果): US-001 至 US-008 …` — `index.html` / `map-results.js`
- `feat(方案管理): US-001 至 US-008 …` — `plans.html`
- `feat(Page2): US-001 至 US-007 …` — Page2 措施与评估区
- `docs(预测结果): …` / `fix(预测结果): …` — 仅文档或修复

Story 范围用 **至**（如 `US-003 前端延误秒解析`）；scope 用中文括号。
