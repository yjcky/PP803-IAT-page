# PRD: 预测结果页（Page3）第一次迭代

| 字段 | 内容 |
|------|------|
| 版本 | 1.0 |
| 日期 | 2026-05-30 |
| 状态 | 已确认 |
| 功能 slug | page3-iteration-v1 |
| 页面 | `index.html` + `js/map-results.js` |

## 1. 概述

### 1.1 背景与问题

预测结果页（Page3 / `index.html`）当前具备：24 步（1 小时）路网结果、工具栏时刻滑块、左右双屏「对比」模式、路段 24h 三指标时序图、第三列事故传播图（左/上邻 2 条上游、±180 分钟窗口）。存在以下问题：

1. **时间粒度粗**：1 小时步长无法支撑 15 分钟级演示与 `link_measures.duration`（15min 单位）对齐。
2. **时刻控件重复**：工具栏时刻条与路段时序 scrubber 功能重叠。
3. **方案类型未区分**：费率方案仍显示事故传播面板；事故传播高亮区固定「事故后 1h」，未反映事故持续时间与「前 1h + 后 1h」传播窗口。
4. **对比模式冗余**：左右双屏基准/方案对比占用空间；分析师更关心 **扰动量（方案 − 基准）** 的空间分布。
5. **事故传播演示弱**：仅 2 条上游且曲线易重合，不利于路演。

### 1.2 目标

- 将演示数据 **1 小时 → 15 分钟**（96 步/天），重生成 `link_results_0.csv`、`link_results_1.csv`、`link_results_15.csv`。
- **移除工具栏时刻条**；路段时序图 **拖动 + 点击** 驱动地图当前时刻（默认 08:00；未选路段时不展示时序图）。
- **费率方案**隐藏事故传播面板；**事故方案**按新时间窗与高亮规则展示传播图。
- 将「对比」按钮改为 **「交通扰动」** 开关：单地图展示 **方案 − 基准** 差值着色；时序图按 **当前选中指标** 绘制（扰动模式仅 1 条 Δ 曲线）。
- **延误数据**由相对百分比改为 **秒**；同步修改 CSV 生成脚本与前端解析/展示。
- 事故传播：**左上、左、左下** 三条左侧相邻上游 + 重新生成差异化速度曲线。

### 1.3 已确认决策（2026-05-30）

| # | 问题 | 决策 |
|---|------|------|
| D1 | 15min 数据范围 | 仅重生成 `link_results_0`、`1`、`15` |
| D2 | 无选中路段时 | 时序图留空；地图固定默认时刻 **08:00**（slot=32）；选中路段后 scrubber + 点击图表可切换时刻 |
| D3 | 交通扰动范围 | 地图：当前指标 Δ 着色；时序：三指标均支持 Δ，但 **每次只绘当前选中指标**（普通模式绘基准+方案 2 条，扰动模式绘 Δ 1 条） |
| D4 | 延误单位 | `DELAYREL(ALL)` 存 **秒**（浮点数），非 `%`；直接改数据与脚本 |
| D5 | 事故传播 X 轴 | **[-60, duration×15 + 60]** 分钟（相对事故开始）；浅色区 **[0, duration×15]** |
| D6 | 隐藏事故传播 | **同时满足 A+B**：`plan_type=congestion_pricing` 或 `test_type=收费评估` → 隐藏；**或** 当前方案无任何禁行措施（`prohibited_lanes` 均为空）→ 隐藏 |

### 1.4 非目标

- 不重生成 simu_no 16–18 等其它方案 CSV（后续单独需求）。
- 不实现 Web Worker 大文件解析优化（P2）。
- 不改变 `plans.html` 路网页逻辑。
- 不实现 pan/zoom 双图同步（已移除双屏对比）。
- Phase 1 不接入真实仿真 API。

---

## 2. 用户故事

### US-001: 15 分钟时段演示数据生成 — P0

**Description:** 作为演示数据工程师，我希望 `link_results_0/1/15.csv` 含 96 个 15 分钟 `TIMEINT`，以便 Page3 按 15min 展示路网与日变曲线。

**Acceptance Criteria:**
- [ ] `TIMEINT` 共 **96** 档：`0-900`, `900-1800`, …, `85500-86400`（步长 900 秒）
- [ ] 每个文件 distinct `LINK_ID` 与 `base_link_info.csv` 一致（3758）
- [ ] 行数约为 `3862 × 96 ≈ 370,752`（与分段数一致）
- [ ] 日变形态保留双峰（约 08:00、18:00 附近为高峰），由 24 点模板插值或重算 96 点
- [ ] `DELAYREL(ALL)` 为 **秒**（如 `12.5` 或 `"12.50"`），不再带 `%`
- [ ] 运行 `python scripts/gen_link_results_timeseries.py` 可一键产出 0/1/15
- [ ] 更新 `docs/DATA_CSV.md` §5 说明 96 步编码与延误单位

---

### US-002: 移除时刻条，路段时序驱动地图时刻 — P0

**Description:** 作为交通分析师，我希望去掉重复的时刻滑块，通过路段时序图的拖动与点击切换地图当前 15 分钟时刻。

**Acceptance Criteria:**
- [ ] 工具栏 `#timeToolbar`（`#hourSlider`、`#hourLabel`）从 DOM 移除或永久隐藏
- [ ] 未点击路段时：时序区显示占位文案，**不**显示 scrubber；地图仍按默认 **08:00**（slot 32）着色
- [ ] 点击路段后：时序图显示；**拖动 scrubber** 与 **点击图表 X 轴区域** 均可切换时刻，步长 **15 分钟**（吸附到 slot 0–95）
- [ ] 切换时刻后地图配色在 3 秒内更新
- [ ] X 轴标签格式 `HH:mm`（如 `08:00`, `08:15`, …）；scrubber 显示当前 `HH:mm`
- [ ] URL 可选支持 `?slot=32`（0–95）；非法回退 32；移除或兼容旧 `?hour=`（映射到 `hour*4`）
- [ ] Verify in browser using dev-browser skill

---

### US-003: 延误单位改为秒 — P0

**Description:** 作为数据工程师，我希望延误以秒存储与展示，以便与真实仿真输出一致。

**Acceptance Criteria:**
- [ ] 生成脚本输出秒级延误（典型范围如 0–300s，高峰/事故路段可更高）
- [ ] `parseDelay` 解析纯数字秒；兼容旧 `%` 字符串时视为废弃并文档标注
- [ ] 地图图例、弹窗、时序 Y 轴：`延误 (s)` 或 `Δ延误 (s)`，不再显示 `%`
- [ ] 扰动模式：Δ延误 = 方案秒 − 基准秒
- [ ] `docs/DATA_CSV.md` 更新 `DELAYREL(ALL)` 说明为秒

---

### US-004: 「交通扰动」替代双屏对比 — P0

**Description:** 作为分析师，我希望用单地图查看方案相对基准的扰动量，而不是左右两屏绝对值对比。

**Acceptance Criteria:**
- [ ] 工具栏按钮文案由「对比」改为 **「交通扰动」**；`aria-pressed` 表示开关状态
- [ ] **关闭**扰动：单地图展示 **方案** 绝对值（沿用现有 `mapPlan` 单屏布局）；移除 `mapBaseline` 分屏 DOM 或永久隐藏
- [ ] **开启**扰动：单地图按 **当前选中指标** 的 `plan − baseline` 着色；图例改为对称或发散色带（恶化/改善可区分，实现时至少 5 档 Δ）
- [ ] 路段时序：**关闭**扰动且选中指标为速度 → 仅绘「基准速度」「方案速度」2 条；不绘流量/延误
- [ ] 路段时序：**开启**扰动且选中指标为速度 → 仅绘「速度扰动 Δ (km/h)」1 条
- [ ] 切换指标（流量/密度/速度/延误）时，地图着色与时序系列同步切换
- [ ] 移除 `viewMode=compare` 双 Leaflet 实例逻辑及地图 sync 代码
- [ ] Verify in browser using dev-browser skill

---

### US-005: 费率方案隐藏事故传播面板 — P0

**Description:** 作为演示人员，我在查看拥堵费方案时不应看到无意义的事故传播列。

**Acceptance Criteria:**
- [ ] 当 `plans.plan_type === 'congestion_pricing'` **或** `test_type === '收费评估'` 时，`#incidentPropagationPanel` **不渲染或 `display:none`**
- [ ] 当当前 `simu_no` 的 `link_measures` 中 **无任何** `prohibited_lanes` 非空行时，同样隐藏第三列
- [ ] 隐藏时地图区域扩展占满原三列布局宽度（grid 调整为单列或两列：地图 + 下方时序）
- [ ] simu_no=15（混合方案，有禁行）仍 **显示** 事故传播
- [ ] Verify in browser using dev-browser skill

---

### US-006: 事故传播时间窗与高亮 — P0

**Description:** 作为分析师，我希望事故传播图以事故开始为 t=0，浅色标出事故持续时间，X 轴覆盖事故前 1h 至事故结束后 1h。

**Acceptance Criteria:**
- [ ] t0 优先 `link_measures.start_time`（HH:mm），其次 `plans.event_time`；副标题注明来源
- [ ] 事故持续时间：`duration`（15min 单位）× 15 = **`durationMin`** 分钟
- [ ] X 轴范围：**[-60, durationMin + 60]** 分钟
- [ ] 浅色矩形：**[0, durationMin]**；脚注改为「浅色区域：事故持续时间（× 分钟）」
- [ ] 数据与刻度裁剪至上述窗口；超出当日 0–86400 秒边界时安全截断
- [ ] Verify in browser using dev-browser skill

---

### US-007: 事故传播上游三路 + 曲线 regeneration — P0

**Description:** 作为演示人员，我希望看到事故路段与 **左上、左、左下** 三条左侧上游的速度曲线，且形态分明不重合。

**Acceptance Criteria:**
- [ ] `findUpstreamLinks` 扩展为返回 `upperLeftLinkId`, `leftLinkId`, `lowerLeftLinkId`（几何规则：共享节点邻接 + 中心 X 小于事故段；Y 分上/下/中最近各一条）
- [ ] 若某方向无邻接，省略该系列；若两方向同一 `link_id`，只绘一条
- [ ] 重写 `scripts/gen_incident_speed_series.py`：为每条 link 生成窗口内 5min 步长速度
- [ ] **曲线形态规则**（可参数化，固定 seed 可复现）：
  - 事故段：t∈[0, durationMin] 速度显著下降；前后恢复常态
  - 上游：相对事故段 **延迟** 5–20min 开始下降；t<0 可叠加 **5–10% 轻微预扰动**（避免与事故段完全重合）
  - 三条上游 **错开延迟与幅度**，任意两条在窗口内 **不得全程相同**（允许 <3 连续点相同）
- [ ] 图例区分：事故实线 + 三条上游不同线型/颜色
- [ ] 更新 `data/incident_speed_series.csv`；`role` 列扩展：`upstream_upper_left` / `upstream_left` / `upstream_lower_left`
- [ ] Verify in browser using dev-browser skill

---

### US-008: 文档与 AGENTS 约定更新 — P1

**Description:** 作为协作者，我希望文档反映 15min 步长、秒级延误与 Page3 新交互。

**Acceptance Criteria:**
- [ ] `docs/DATA_CSV.md`：96 TIMEINT、`DELAYREL` 秒、incident 窗口列说明
- [ ] `data/README.md`：生成命令与 `?slot=` 参数
- [ ] `AGENTS.md`：Page3 无时刻条、交通扰动开关简述

---

## 3. Functional Requirements

- **FR-1:** 系统必须将 `link_results_0/1/15.csv` 的 `TIMEINT` 改为 96 档 15 分钟区间。
- **FR-2:** 系统必须从 Page3 工具栏移除时刻滑块 UI。
- **FR-3:** 当用户选中路段时，系统必须允许通过时序图 scrubber **拖动** 与 **点击 X 轴** 设置 `currentSlot`（0–95）。
- **FR-4:** 当无选中路段时，系统必须保持 `currentSlot=32`（08:00）且不在时序区显示图表。
- **FR-5:** 系统必须将 `DELAYREL(ALL)` 按 **秒** 解析、存储、展示与求差。
- **FR-6:** 系统必须提供「交通扰动」toggle；开启时地图着色为 `metric_plan − metric_baseline`。
- **FR-7:** 系统必须移除左右双屏对比布局，始终单地图。
- **FR-8:** 路段时序图必须 **仅绘制 `currentMetric` 对应系列**（普通 2 条或扰动 1 条）。
- **FR-9:** 当方案为收费评估或无禁行措施时，系统必须隐藏 `#incidentPropagationPanel`。
- **FR-10:** 事故传播图 X 轴必须为 `[-60, duration×15+60]`，高亮 `[0, duration×15]`。
- **FR-11:** 事故传播必须绘制最多 4 条速度曲线（事故 + 左上/左/左下上游）。
- **FR-12:** 系统必须重新生成 `incident_speed_series.csv` 满足 US-007 形态规则。

---

## 4. Non-Goals

- 不修改 `plans.html` 列表与路网页弹窗。
- 不为 simu_no 16+ 自动生成 96 步 CSV。
- 不保留旧「对比视图」双地图代码路径（可删除，非 feature flag）。
- 事故传播图不叠加基准曲线（仍仅方案速度）。
- 不实现 5min 步长全网 `link_results`（仅 incident 序列保持 5min）。

---

## 5. Design Considerations

### 5.1 布局

| 方案类型 | 主区域布局 |
|----------|------------|
| 事故方案（有禁行） | 地图（左宽）\| 事故传播（右栏）；下方路段时序全宽 |
| 费率 / 无禁行 | 地图全宽；下方路段时序全宽 |

- 目标分辨率 **1920×1080**，允许纵向滚动（见 `docs/PRD.md` §9.1）。
- 弹窗/面板 `z-index` ≥ 2000。

### 5.2 交通扰动色带（建议）

| 指标 | Δ 含义 | 色带直觉 |
|------|--------|----------|
| 速度 | km/h | 负值（变慢）偏红，正值偏绿 |
| 流量 | veh/15min | 正值偏红（拥堵），负值偏绿 |
| 密度 | — | 同上 |
| 延误 | 秒 | 正值偏红，负值偏绿 |

### 5.3 时序图交互

- 点击图表：将 `clientX` 映射到 X 轴 scale，**四舍五入到最近 slot**。
- 与 scrubber 拖动共用 `setCurrentSlot(slot, { chartOnly })`。
- 当前 slot 高亮点/竖线保留。

---

## 6. Technical Considerations

### 6.1 时间模型迁移

```text
slot (0–95)  ↔  TIMEINT "start-end"
start = slot * 900
end   = start + 900
label = HH:mm  where HH = floor(slot/4), mm = (slot%4)*15
默认 slot 32 → 08:00
```

- 重命名内部 `currentHour` → `currentSlot`（或保留变量名但范围改为 0–95，实现时二选一并统一）。
- `buildHourlySeriesForLink` → `buildSlotSeriesForLink`，长度 96。

### 6.2 上游识别（扩展）

在 `js/link-topology.js` 中，对共享节点邻接且 `oc.x < c.x` 的候选：

| 角色 | 条件 | 选取 |
|------|------|------|
| 左上 | `oc.y < c.y` | 距离最近 |
| 左 | — | `oc.y` 最接近 `c.y` 且 `oc.x < c.x` |
| 左下 | `oc.y > c.y` | 距离最近 |

### 6.3 事故速度合成（脚本伪逻辑）

```python
for offset_min in range(-60, duration_min + 61, 5):
    if role == "incident":
        speed = base_speed * drop_curve(offset_min, duration_min)
    else:
        delay = role_delay_minutes[role]  # 5, 12, 18 等错开
        speed = base_speed * upstream_curve(offset_min - delay)
        if offset_min < 0:
            speed *= 1.0 - pre_disturb_frac[role]  # 0.05–0.10
```

### 6.4 关键文件

| 文件 | 变更 |
|------|------|
| `scripts/gen_link_results_timeseries.py` | 96 步、延误秒 |
| `scripts/gen_demo_plan.py` | 延误秒、`parse_delay`/`fmt_delay` |
| `scripts/gen_incident_speed_series.py` | 三上游、新窗口、形态 |
| `js/link-topology.js` | 三路邻接 |
| `js/map-results.js` | slot、扰动、时序单指标、隐藏面板 |
| `index.html` | 移除时刻条、按钮改名、单地图布局 |
| `css/results-map.css` | 布局、扰动图例 |
| `data/incident_speed_series.csv` | 再生 |
| `docs/DATA_CSV.md` | 96 步 + 秒 |

### 6.5 性能

- 单 CSV ~370k 行：首次 fetch 可接受 3–8s；保留 loading 提示。
- 按 `TIMEINT` 建索引 Map，切换 slot 仅重聚合 + `refreshMapStyles`。
- 时序 `buildSlotSeries` 继续 per-link 懒缓存。

---

## 7. Success Metrics

| 指标 | 目标 |
|------|------|
| 时间粒度 | 地图与时序支持 15min，共 96 点 |
| 交互简化 | 工具栏无时刻条；选中路段后 2 种方式改时刻 |
| 扰动可读 | 开启扰动后措施点附近 Δ 色带与基准单屏可区分 |
| 事故演示 | 3 条上游曲线肉眼可辨；浅色区与 duration 一致 |
| 费率方案 | 打开 simu_no=16 类方案无第三列 |
| 数据一致 | 延误弹窗/图例/CSV 均为秒，无 `%` 残留 |

---

## 8. Open Questions

- [ ] Q1: `DELAYREL(ALL)` 列名是否保留（V3 兼容）仅改单位，还是新增 `DELAY(ALL)` 列？**建议：保留列名，改语义为秒并更新 DATA_CSV。**
- [ ] Q2: 扰动模式关闭时，地图默认展示 **方案** 还是 **基准**？**建议：方案（与现单视图一致）。**
- [ ] Q3: incident 序列步长保持 5min 还是改为 15min 与主数据一致？**建议：保持 5min 以保证曲线平滑（73+ 点/窗）。**

---

## 9. 里程碑

| 阶段 | 范围 | 交付物 |
|------|------|--------|
| **M1 数据** | US-001、US-003、US-007 脚本 | 0/1/15 CSV + incident_speed_series |
| **M2 前端核心** | US-002、US-004 | 无时刻条、扰动模式、单地图 |
| **M3 事故传播** | US-005、US-006、US-007 前端 | 三上游 + 新窗口 |
| **M4 文档** | US-008 | DATA_CSV / README / AGENTS |

---

*质量自检：已纳入 2026-05-30 点选澄清；用户故事含可验证 AC；UI 故事含浏览器验证项；非目标已列边界。*
