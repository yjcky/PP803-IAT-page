# PRD: 方案列表页（Page 1）第一次迭代

| 字段 | 内容 |
|------|------|
| 版本 | 1.0 |
| 日期 | 2026-05-29 |
| 状态 | 草案 |
| 功能 slug | plans-list-iteration-v1 |

## 1. 概述

### 1.1 背景与问题

`plans.html` 作为事故大模型交互评估工具的 **Page 1（方案列表入口）**，当前存在以下不足：

1. 页面标题仍为中文「事件预测」，与产品英文名 **Interactive Traffic Assessment Tool** 不一致。
2. 顶部仅有一个「新建方案」卡片，缺少参考设计中的多入口快捷区（评价体系、测试看板）。
3. Tab 仅有「最新方案 / 方案列表」，未按 **车道管控** 维度筛选方案；且车道禁行与拥堵费在数据层仍混在同一路段措施中，列表层需先按「含车道禁行措施」独立筛出方案，为后续 Page 逻辑拆分铺路。
4. 无搜索能力，方案较多时难以按序号、名称或创建人快速定位。

### 1.2 目标

- 将 Page 1 顶栏标题设为 **仅** `Interactive Traffic Assessment Tool`（无面包屑层级、无中文副标题），并对齐最新设计稿（1920×1080 基准，见 [docs/PRD.md §9.1](../docs/PRD.md)）。
- 保留「新建项目方案」现有完整流程（弹窗 → 路网编辑 → 预测写回 `localStorage`）。
- 新增「评价体系」「测试看板」占位入口，点击给出「敬请期待」类提示，不阻塞主流程。
- Tab 支持：**最新 10 条**、**全部方案**、**车道管控（含禁行/封车道措施的方案）**。
- 单搜索框支持按 **序号、方案名称、创建人** 前端即时筛选（与当前 Tab 叠加）。

### 1.3 成功指标

| 指标 | 目标值 | 衡量方式 |
|------|--------|----------|
| 标题更新 | 100% | 页面顶栏与 `<title>` **仅**显示 `Interactive Traffic Assessment Tool`，无其他文案 |
| 快捷入口 | 3 块同排展示 | 1920×1080 下「现在开始」区三卡片可见 |
| 最新方案 | 固定 Top 10 | `updated_at` 降序取前 10 条 |
| 车道管控筛选 | 准确 | 仅展示 `link_measures` 中含车道禁行记录的 `simu_no` |
| 搜索响应 | &lt; 100ms（100 条内） | 输入后列表即时刷新，无卡顿 |
| 回归 | 打开/删除/新建 | 原有底栏与行内操作行为不变 |

### 1.4 非目标（明确不做）

- **不**在本迭代实现「评价体系」「测试看板」的真实页面或路由。
- **不**在本迭代拆分新建路网弹窗中的「禁行车道」与「拥堵费」配置 UI（属后续 Page 逻辑，见用户说明）。
- **不**新增「拥堵费方案」独立 Tab（后续迭代）。
- **不**实现服务端搜索、分页、登录权限。
- **不**修改 `index.html` 预测结果页逻辑。
- **不**变更 `plans.csv` / `link_measures.csv` 表结构（筛选基于现有字段）。

---

## 2. 用户与场景

### 2.1 目标用户

| 角色 | 描述 | 核心诉求 |
|------|------|----------|
| 交通分析师 | 日常配置与打开方案 | 快速新建、按名称找到方案、查看含车道管控的方案 |
| 超级管理员 | 演示环境维护 | 浏览全部方案、按创建人筛选 |
| 演示观众 | 路演观看 | 理解产品英文名与三大入口布局 |

### 2.2 用户旅程（主路径）

1. 用户打开 `plans.html`，看到标题 **Interactive Traffic Assessment Tool** 与「现在开始」三功能块。
2. 点击 **新建项目方案** → 进入现有新建流程（与当前「+」卡片行为一致）。
3. 默认 Tab **最新方案**，列表展示按更新时间排序的最近 10 条方案。
4. 用户在搜索框输入创建人「超级管理员」→ 列表在 Tab 结果上进一步过滤。
5. 用户切换到 **车道管控** Tab → 仅看到至少有一条路段配置了 `is_prohibited=1` 或 `prohibited_lanes` 非空的方案。
6. 用户点击 **评价体系** 或 **测试看板** → 轻提示「功能开发中，敬请期待」，停留列表页。

---

## 3. 功能需求

### 3.1 功能列表

| ID | 功能 | 优先级 | 说明 |
|----|------|--------|------|
| F-01 | 页面标题 | P0 | 顶栏与 `<title>` **仅**显示 `Interactive Traffic Assessment Tool`（无面包屑层级、无中文副标题） |
| F-02 | 「现在开始」快捷区 | P0 | 三卡片横排：新建项目方案 / 评价体系 / 测试看板 |
| F-03 | 新建项目方案 | P0 | 绑定现有 `#btnNewPlan` 逻辑，功能零回归 |
| F-04 | 占位功能块 | P0 | 评价体系、测试看板：视觉可点，逻辑仅 Toast |
| F-05 | Tab：最新方案 | P0 | `updated_at` 降序 Top 10（`CONFIG.LATEST_LIMIT=10`） |
| F-06 | Tab：全部方案 | P0 | 原「方案列表」改名，展示全部方案 |
| F-07 | Tab：车道管控 | P0 | 筛选含车道禁行措施的方案 |
| F-08 | 搜索框 | P0 | 单输入框，支持序号 / 方案名称 / 创建人 |
| F-09 | 搜索与 Tab 叠加 | P0 | 先 Tab 筛选，再搜索过滤 |
| F-10 | 空态文案 | P1 | 各 Tab + 搜索无结果时的提示区分 |
| F-11 | 1920×1080 布局 | P1 | 快捷区、Tab 行、搜索框对齐设计稿 |

### 3.2 车道管控筛选规则（业务定义）

方案 `simu_no = N` 出现在 **车道管控** Tab，当且仅当 `link_measures` 中存在至少一行满足：

```
simu_no = N AND (
  is_prohibited 为真（1 / "1" / true）
  OR prohibited_lanes 去空格后非空
)
```

**排除**：仅配置 `has_congestion_fee=1` 且无禁行字段的方案 **不** 出现在车道管控 Tab。

数据来源：页面已加载的 `allLinkMeasures`（与 `localStorage` 合并后的内存数据）。

### 3.3 搜索规则（业务定义）

| 字段 | 匹配方式 |
|------|----------|
| **序号** | 与当前 Tab+搜索上下文下表格「序号」列（1-based 行号）**精确匹配**；同时支持 `simu_no` 字符串精确匹配 |
| **方案名称** | `plan.name` **子串**匹配（不区分大小写，中文按包含） |
| **创建人** | `plan.creator` **子串**匹配（不区分大小写） |

- 单关键词：满足任一字段即保留（OR）。
- 搜索框清空：仅按 Tab 规则展示。
- 建议实现：`input` 事件 + 150ms debounce；无需单独「搜索」按钮（设计稿仅有输入框 + 放大镜图标）。

---

## 4. 用户故事

### US-001: 页面标题仅显示 Interactive Traffic Assessment Tool — P0

**故事**
作为演示观众，我希望在 Page 1 看到英文产品名，以便与对外品牌一致。

**验收标准**
- [ ] AC1: Given 打开 `plans.html`，When 查看浏览器标签与页面顶栏标题区，Then **仅**显示 `Interactive Traffic Assessment Tool`（不出现「事件预测」或任何其他标题/面包屑文案）。
- [ ] AC2: Given 进入新建方案视图（`body.view-create`），When 查看顶栏标题区，Then 仍 **仅**显示 `Interactive Traffic Assessment Tool`（不追加「新建方案」等子路径或分隔符）。

**技术要求**
- 修改 `CONFIG.breadcrumbTitle` 及 `<title>` 节点，取值固定为 `Interactive Traffic Assessment Tool`。
- `renderBreadcrumb()` 仅渲染上述单行标题，不输出 `>` 分隔符或多级路径。

**依赖**
- 无

---

### US-002: 「现在开始」三功能块布局 — P0

**故事**
作为分析师，我希望在列表页顶部看到三个并列入口，以便区分「新建方案」与未来「评价 / 看板」能力。

**验收标准**
- [ ] AC1: Given 列表视图，When 页面加载完成，Then 显示区块标题「现在开始」及三个卡片：**新建项目方案**、**评价体系**、**测试看板**（文案与设计稿一致）。
- [ ] AC2: Given 视口 1920×1080，When 查看快捷区，Then 三卡片横向排列、间距合理，不挤压下方 Tab 与表格。
- [ ] AC3: Given 点击 **新建项目方案**，When 触发，Then 行为与改版前点击「+」新建方案完全一致（打开新建弹窗 / 进入 `view-create`）。

**技术要求**
- 替换原 `.section-title`「新建方案」+ 单张 `.new-plan-card` 结构。
- 新建卡片保留渐变/图标风格；评价体系列图标 + 彩色圆环风格；测试看板列柱状图风格（可用 CSS/SVG/emoji 占位，对齐设计稿气质即可）。
- `#btnNewPlan` 的 `id` 或事件绑定保持不变或等价迁移。

**依赖**
- 无

---

### US-003: 评价体系与测试看板占位 — P0

**故事**
作为产品负责人，我希望预留两个入口但不实现业务，以便后续迭代接入而不改布局。

**验收标准**
- [ ] AC1: Given 点击 **评价体系** 或 **测试看板**，When 触发，Then 显示 Toast「功能开发中，敬请期待」（或同等中文提示），且 **不** 跳转、 **不** 进入新建流程。
- [ ] AC2: Given 占位卡片，When 悬停，Then 可有轻微视觉反馈（边框/阴影），但无 `disabled` 灰掉（保持可发现性）。

**技术要求**
- 新增两个可点击元素及 `click` 处理器，调用现有 `showToast()`。
- 卡片 `cursor: pointer`；无需新路由或 HTML 文件。

**依赖**
- US-002

---

### US-004: Tab 调整为最新 / 全部 / 车道管控 — P0

**故事**
作为分析师，我希望按不同维度浏览方案，尤其是单独查看含车道禁行措施的方案。

**验收标准**
- [ ] AC1: Given 默认进入页面，When 查看 Tab，Then 显示「最新方案」「全部方案」「车道管控」，默认激活「最新方案」。
- [ ] AC2: Given Tab 为「最新方案」，When 渲染表格，Then 按 `updated_at` 降序展示 **最多 10 条**。
- [ ] AC3: Given Tab 为「全部方案」，When 渲染表格，Then 展示 `allPlans` 全部记录（按 `updated_at` 降序）。
- [ ] AC4: Given Tab 为「车道管控」，When 渲染表格，Then 仅展示满足 §3.2 车道禁行规则的计划，按 `updated_at` 降序。
- [ ] AC5: Given 某方案仅有拥堵费、无任何禁行记录，When 查看车道管控 Tab，Then 该方案 **不出现**。

**技术要求**
- `data-tab` 建议值：`latest` | `all` | `lane_control`（原 `all` 保留键名，仅改显示文案为「全部方案」）。
- 扩展 `getDisplayPlans()`：先按 Tab 过滤，再应用搜索（US-005）。
- 抽取 `planHasLaneControl(simuNo)` 纯函数，基于 `allLinkMeasures` 判断。

**依赖**
- `link_measures.csv` 已加载至 `allLinkMeasures`

---

### US-005: 搜索框（序号 / 方案名称 / 创建人）— P0

**故事**
作为管理员，我希望用单一搜索框快速定位方案，以便在方案较多时提高效率。

**验收标准**
- [ ] AC1: Given 列表视图，When 查看 Tab 行右侧，Then 显示搜索输入框，placeholder 为「请输入序号/方案名称/创建人搜索」（或与设计稿等价的中文提示）。
- [ ] AC2: Given 用户在搜索框输入方案名称子串，When 输入变化，Then 当前 Tab 下的列表仅保留名称匹配项。
- [ ] AC3: Given 用户输入创建人子串，When 输入变化，Then 列表按创建人过滤。
- [ ] AC4: Given 用户输入序号 `3`，When 当前过滤后列表第 3 行存在或某方案 `simu_no` 为 3，Then 对应行保留。
- [ ] AC5: Given 搜索无匹配，When 渲染，Then 显示空态（如「未找到匹配方案」），与「暂无方案」区分。
- [ ] AC6: Given 切换 Tab，When Tab 变化，Then **保留**搜索关键词并重新过滤（或清空搜索——实现时选 **保留** 并在注释说明；推荐保留以符合用户心智）。

**技术要求**
- 新增状态变量 `searchQuery`（trim 后使用）。
- Tab 行布局：`display: flex; justify-content: space-between; align-items: center`，左侧 Tabs、右侧搜索框（对齐设计稿）。
- 搜索为纯前端，不请求后端。
- 放大镜图标可用 CSS 背景或 Unicode `🔍`，置于输入框右侧。

**依赖**
- US-004

---

### US-006: 空态与回归测试 — P1

**故事**
作为测试人员，我希望各筛选组合有空态提示，且原有打开/删除能力不退化。

**验收标准**
- [ ] AC1: Given 车道管控 Tab 下无任何方案含禁行措施，When 渲染，Then 空态提示车道管控相关文案。
- [ ] AC2: Given 选中行并点击底栏「打开」，When 方案 `status=tested`，Then 仍跳转 `index.html?simu_no={n}`。
- [ ] AC3: Given 底栏删除、行内删除/查看、导出 CSV、`localStorage` 读写，When 本迭代完成后回归，Then 行为与迭代前一致。

**技术要求**
- 更新 `#emptyState` 文案逻辑：根据 `activeTab` 与 `searchQuery` 动态生成。
- 不修改 `openPlan`、`deletePlan`、`saveDataToStorage` 核心逻辑，除非为筛选所必需。

**依赖**
- US-004、US-005

---

## 5. 非功能需求

| 类别 | 要求 |
|------|------|
| 性能 | 100 条方案 + 500 条 `link_measures` 内，Tab 切换与搜索 &lt; 100ms |
| 安全 | 搜索与渲染继续经 `escapeHtml` 输出，防 XSS |
| 可用性 | 占位入口 Toast 3s 自动消失；搜索框支持 Esc 清空（P1 可选） |
| 兼容性 | Chrome / Edge 最新；`python -m http.server`；目标分辨率 **1920×1080**（允许纵向滚动，见 [docs/PRD.md §9.1](../docs/PRD.md)） |
| 可维护性 | 车道管控判定、搜索匹配抽成命名函数，便于后续 Page 拆分拥堵费 Tab |

---

## 6. 技术说明

### 6.1 架构与集成

- **改动范围**：仅 `plans.html` 内联样式与脚本（本页无独立 CSS 文件）。
- **数据流不变**：`fetch(data/plans.csv)` + `fetch(data/link_measures.csv)` → 合并 `localStorage` → 内存 `allPlans` / `allLinkMeasures`。
- **与后续迭代关系**：车道管控 Tab 为「措施类型分离」在列表层的第一步；新建弹窗内拥堵费字段保留，不在本 PRD 移除。

### 6.2 数据模型（概要）

**plans.csv**（已有，本迭代只读筛选）

| 字段 | 搜索/展示用途 |
|------|----------------|
| `name` | 方案名称搜索 |
| `creator` | 创建人搜索 |
| `simu_no` | 车道管控关联键；序号搜索辅助 |
| `updated_at` | 排序 |

**link_measures.csv**（已有，车道管控判定）

| 字段 | 用途 |
|------|------|
| `simu_no` | 关联方案 |
| `is_prohibited` | 是否禁行 |
| `prohibited_lanes` | 禁行车道列表 |
| `has_congestion_fee` | 本迭代 **不** 用于车道管控 Tab |

### 6.3 UI 结构（概要）

```
.page
├── 页面标题（单行）: Interactive Traffic Assessment Tool
└── .list-panel
    ├── .quick-start-section
    │   ├── h2: 现在开始
    │   └── .quick-start-cards (flex)
    │       ├── [新建项目方案] → 现有新建
    │       ├── [评价体系] → toast
    │       └── [测试看板] → toast
    ├── .tabs-toolbar (flex)
    │   ├── .tabs (最新 | 全部 | 车道管控)
    │   └── .search-box
    └── .table-wrap (不变列)
```

### 6.4 建议实现伪代码

```javascript
function planHasLaneControl(simuNo) {
  return allLinkMeasures.some((m) => {
    if (Number(m.simu_no) !== Number(simuNo)) return false;
    const prohibited = m.is_prohibited === 1 || m.is_prohibited === "1" || m.is_prohibited === true;
    const lanes = String(m.prohibited_lanes || "").trim();
    return prohibited || lanes.length > 0;
  });
}

function getTabFilteredPlans() {
  const sorted = [...allPlans].sort((a, b) => b.updated_at.localeCompare(a.updated_at));
  if (activeTab === "latest") return sorted.slice(0, CONFIG.LATEST_LIMIT);
  if (activeTab === "lane_control") return sorted.filter((p) => planHasLaneControl(p.simu_no));
  return sorted; // all
}

function matchesSearch(plan, displayIndex, query) {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  if (String(displayIndex) === q || String(plan.simu_no) === q) return true;
  if ((plan.name || "").toLowerCase().includes(q)) return true;
  if ((plan.creator || "").toLowerCase().includes(q)) return true;
  return false;
}
```

---

## 7. 依赖、风险与假设

| 类型 | 描述 | 缓解措施 |
|------|------|----------|
| 假设 | 车道管控 = 存在 `is_prohibited` 或 `prohibited_lanes`，与用户描述一致 | PRD §3.2 写死规则；样例数据 `link_measures.csv` 可验证 |
| 假设 | 搜索为单框多字段 OR 匹配 | 与用户提供字段一致；placeholder 不写「项目名称」 |
| 风险 | 旧 `localStorage` 中措施缺字段导致误判 | 导入/合并时沿用现有 `normalizeMeasure` 逻辑 |
| 风险 | 序号搜索与 `simu_no` 歧义 | 文档明确：两者均支持精确匹配 |
| 依赖 | 既有 `plans.html` 新建/预测/导出流程 | US-006 回归 |

---

## 8. 里程碑（建议）

| 阶段 | 范围 | 交付物 |
|------|------|--------|
| MVP | US-001～US-005（P0） | 可演示的 Page 1 第一次迭代 |
| 打磨 | US-006 + 空态/样式微调 | 1920×1080 验收通过 |

---

## 9. 开放问题

- [x] Q1: 顶栏标题是否仅保留 `Interactive Traffic Assessment Tool`？——**是**；列表视图与新建视图均不追加其他文案。
- [ ] Q2: 后续是否增加「拥堵费方案」Tab？——本迭代不做，留待 Page 逻辑迭代 PRD。
- [ ] Q3: 搜索框切换 Tab 时保留关键词（已推荐）还是清空？——已推荐保留，开发可按此实现。
