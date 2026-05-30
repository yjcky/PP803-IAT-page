# CSV 数据规范

本文档定义 **PP803-IAT-page（事故大模型网页示例）** 所需的全部 CSV 文件格式，并与 **交通评估系统 V3** 保持兼容。

> 产品需求详见 [PRD.md](./PRD.md)。

---

## 0. 数据与持久化（静态演示）

1. **演示数据**以 CSV 存放在 `data/`，页面通过 `fetch` 加载。
2. **方案列表运行时**增删改保存在浏览器 `localStorage`（`pp803-plans-v1`，内含 `plans` + `linkMeasures`），刷新后保留。
3. **同步到仓库**：在 `plans.html` 导出 CSV，将下载的 **`plans.csv`** 与 **`link_measures.csv`** 分别覆盖 `data/` 下同名文件后刷新。

详见 [data/README.md](../data/README.md)。

---

## 1. 目录结构

```
PP803-IAT-page/
├── data/                          # 生产/演示数据（推荐）
│   ├── base_link_info.csv
│   ├── scenarios.csv
│   ├── plans.csv
│   ├── link_measures.csv
│   ├── link_results_0.csv
│   ├── link_results_1.csv
│   └── ...
└── demo/data/                     # 最小可运行样例（见 demo/data/README.md）
```

**加载路径约定**：页面内 `fetch('data/xxx.csv')` 或 `fetch('demo/data/xxx.csv')`，由部署时目录决定。

---

## 2. 与交通评估系统 V3 对照

| V3 文件 | 本项目文件 | 兼容性 |
|---------|------------|--------|
| `base_link_info.csv` | `base_link_info.csv` | 完全兼容 |
| `traffic_measures.csv` | `scenarios.csv` | 超集：新增业务列 |
| `link_results_*.csv` | `link_results_*.csv` | 完全兼容 |
| — | `plans.csv` | 本项目新增：方案基础信息 |
| — | `link_measures.csv` | 本项目新增：路段措施明细（按 `simu_no` 关联） |

**迁移步骤（从 V3 升级）**

1. 将 `traffic_measures.csv` 重命名为 `scenarios.csv`
2. 增加列：`PLAN_TYPE`、`EVENT_TYPE`、`SEVERITY`、`FEE_RATE`（无值可留空）
3. 新建 `plans.csv`，为每个 `SIMU_NO > 0` 的方案增加一行元数据

---

## 3. base_link_info.csv

路网几何与静态属性，用于绘制底图。

### 3.1 字段定义

| 字段 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `link_id` | 整数/字符串 | 是 | 路段唯一编号 |
| `from_node` | 整数 | 是 | 起点节点 ID |
| `to_node` | 整数 | 是 | 终点节点 ID |
| `LENGTH2D` | 浮点 | 是 | 路段长度（米） |
| `NUMLANES` | 整数 | 是 | 车道数 |
| `FREESPD` | 浮点 | 是 | 自由流速度（km/h） |
| `wkt_geom` | 字符串 | 是 | WKT 线形，如 `LINESTRING((x1 y1, x2 y2, ...))` |

### 3.2 样例

```csv
link_id,from_node,to_node,LENGTH2D,NUMLANES,FREESPD,wkt_geom
1001,1,2,450.5,3,90,"LINESTRING((100 200, 200 250, 300 280))"
1002,2,3,320.0,2,80,"LINESTRING((300 280, 400 300))"
1449,10,11,1200.0,4,100,"LINESTRING((500 100, 600 150, 700 200))"
```

### 3.3 解析说明

- 前端解析 `wkt_geom` 为 Leaflet 折线坐标（`L.CRS.Simple` 平面坐标）
- `link_id` 与结果文件中的 `LINK_ID` 必须一致

---

## 4. scenarios.csv

方案配置表，由 V3 的 `traffic_measures.csv` 扩展而来。

### 4.1 字段定义

| 字段 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `SIMU_NO` | 整数 | 是 | 方案编号；**0 = 基准（无措施/基线）** |
| `PLAN_TYPE` | 枚举 | 否 | `event_impact` / `congestion_pricing`；基准行可空 |
| `LINK_ID` | 整数 | 条件 | 主要影响或收费路段；基准行可空 |
| `EVENT_TYPE` | 枚举 | 条件 | 事件方案：`accident`/`breakdown`/`construction`/`weather`/`closure` |
| `SEVERITY` | 枚举 | 条件 | `low` / `medium` / `high` |
| `NUMLANES_ORIG` | 整数 | 否 | 原车道数 |
| `NUMLANES_NEW` | 整数 | 否 | 改造后车道数；**0 表示封闭** |
| `FEE_RATE` | 字符串/数值 | 条件 | 拥堵费：档位名或 SGD 金额，如 `3.0` 或 `medium` |
| `TIMEINT` | 字符串 | 否 | 评估时段，如 `07:30-09:30` |
| `RESULT_FILE` | 字符串 | 是 | 结果文件名，如 `link_results_1.csv`；基准一般为 `link_results_0.csv` |

### 4.2 样例

```csv
SIMU_NO,PLAN_TYPE,LINK_ID,EVENT_TYPE,SEVERITY,NUMLANES_ORIG,NUMLANES_NEW,FEE_RATE,TIMEINT,RESULT_FILE
0,,,,,,,,,link_results_0.csv
1,event_impact,1449,accident,high,4,2,,07:30-09:30,link_results_1.csv
2,congestion_pricing,1002,,,,,3.0,08:00-10:00,link_results_2.csv
```

### 4.3 业务规则

| 规则 | 说明 |
|------|------|
| R1 | 必须存在且仅存在一行 `SIMU_NO=0` 作为基准 |
| R2 | `SIMU_NO > 0` 时 `RESULT_FILE` 不得为空且文件必须存在 |
| R3 | `PLAN_TYPE=event_impact` 时建议填写 `EVENT_TYPE`、`SEVERITY`；车道变化用 `NUMLANES_*` |
| R4 | `PLAN_TYPE=congestion_pricing` 时建议填写 `FEE_RATE`、`LINK_ID` |
| R5 | 同一 `SIMU_NO` 可对应多行（多路段），但 `RESULT_FILE` 应相同 |
| R6 | 总览图蓝色高亮：取当前打开 `simu_no` 下所有 `LINK_ID` |

### 4.4 新加坡业务映射

| 业务概念 | CSV 表达 |
|----------|----------|
| 3 个月历史基线 | `SIMU_NO=0`，`plans.base_plan_name=Singapore-3M-Baseline` |
| PIE Expressway 事故 | `EVENT_TYPE=accident`，`LINK_ID` 为 PIE 对应 link |
| CBD 拥堵费上调 | `PLAN_TYPE=congestion_pricing`，`FEE_RATE` 提高 |
| 车道封闭 | `NUMLANES_NEW=0` |
| 占用车道 | `NUMLANES_NEW < NUMLANES_ORIG` |

---

## 5. link_results_*.csv

仿真或模型输出的分段级指标，页面聚合为 link 级展示。

### 5.1 字段定义

| 字段 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `TIMEINT` | 字符串 | 是 | 时间区间 |
| `LINKEVALSEGMENT` | 字符串 | 是 | 评估分段 ID，如 `1-0-136`（用于计算段长） |
| `LINK_ID` | 整数 | 是 | 路段编号 |
| `DENSITY(ALL)` | 浮点 | 是 | 密度 |
| `DELAYREL(ALL)` | 字符串/浮点 | 是 | 路段延误（**秒**），如 `48.50`；旧演示数据可能带 `%`，已废弃 |
| `SPEED(ALL)` | 浮点 | 是 | 速度（km/h） |
| `VOLUME(ALL)` | 浮点 | 是 | 流量 |

### 5.2 样例

```csv
TIMEINT,LINKEVALSEGMENT,LINK_ID,DENSITY(ALL),DELAYREL(ALL),SPEED(ALL),VOLUME(ALL)
07:30-09:30,1449-0-100,1449,45.2,72%,65.0,1200
07:30-09:30,1449-0-200,1449,52.1,88%,48.0,980
07:30-09:30,1002-0-50,1002,30.0,55%,78.0,800
```

### 5.3 聚合规则（link 级）

对固定 `LINK_ID` + `TIMEINT`（若多时段则按当前筛选时段）：

1. **段长** `len(seg)`：由 `LINKEVALSEGMENT` 解析（与 V3 `loadResultFile` 逻辑一致，如取末段数值或按规则计算）
2. **流量**  
   `VOLUME_link = Σ VOLUME(ALL)_seg`
3. **密度 / 延误 / 速度**（加权平均）  
   `METRIC_link = Σ (METRIC_seg × len(seg)) / Σ len(seg)`
4. **延误** 若含 `%`，比较前需统一解析为数值

### 5.4 文件命名

| 文件 | 对应 |
|------|------|
| `link_results_0.csv` | `SIMU_NO=0` 基准 |
| `link_results_1.csv` | `SIMU_NO=1` |
| `link_results_N.csv` | `SIMU_NO=N` |

### 5.5 15 分钟时段（演示数据，96 步/天）

| 项 | 约定 |
|----|------|
| 步长 | **15 分钟** 1 步，共 **96** 个 `TIMEINT` |
| 编码 | 秒区间：`0-900`、`900-1800`、…、`85500-86400` |
| 行数 | 约 `分段行数 × 96`（全路网约 **370,752** 行/文件） |
| 生成 | `python3 scripts/gen_link_results_timeseries.py --baseline --force`；方案 1：`--plan 1 --force`；方案 15：`python3 scripts/gen_demo_plan.py` |
| 前端 | `index.html?slot=32` 选择当前 15min（32=08:00）；地图与折线图按该 `TIMEINT` 聚合 |
| 延误 | `DELAYREL(ALL)` 单位为 **秒**（非百分比） |

### 5.6 incident_speed_series.csv（事故传播时序）

以 **事故发生时刻为 0**、**5 分钟**步长的路段速度，供 `index.html` 第三列「事故传播」图使用（仅方案速度，不叠加基准）。时间窗由 `link_measures.duration`（分钟）决定：**[-60, duration+60]**。

| 字段 | 类型 | 说明 |
|------|------|------|
| `simu_no` | 整数 | 方案编号 |
| `link_id` | 整数 | 路段 ID |
| `role` | 枚举 | `incident` / `upstream_upper_left` / `upstream_left` / `upstream_lower_left` |
| `offset_min` | 整数 | 相对事故开始时刻的分钟偏移 |
| `speed_kmh` | 浮点 | 速度 km/h |

**生成**：`python3 scripts/gen_incident_speed_series.py`（读取 `link_measures.csv`、`link_results_{N}.csv`、`base_link_info.csv`；上游路段由 `scripts/link_topology.py` 识别）。

---

## 6. plans.csv

驱动 **方案列表页**（`plans.html`）的**方案基础信息**，**不存放路段措施**。与 `link_measures.csv` 通过 **`simu_no`（方案唯一编号）** 一对多关联。

### 6.1 字段定义

| 字段 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `plan_id` | 字符串 | 是 | 方案列表行 ID，如 `P001` |
| `name` | 字符串 | 是 | 方案显示名称 |
| `plan_type` | 枚举 | 是 | `event_impact` / `congestion_pricing` |
| `base_plan_name` | 字符串 | 是 | 基础方案/数据模板名称 |
| `test_year` | 整数 | 是 | 测试年份，如 `2024` |
| `status` | 枚举 | 是 | `tested` / `untested` / `failed` |
| `creator` | 字符串 | 是 | 创建人 |
| `updated_at` | 字符串 | 是 | 更新时间，`YYYY-MM-DD HH:mm` |
| `simu_no` | 整数 | 是 | **关联键**：对应 `link_measures.simu_no`、`scenarios.SIMU_NO` |
| `result_file` | 字符串 | 是 | 冗余存储结果文件名，便于列表页校验 |
| `test_type` | 枚举/中文 | 否 | `lane_control`/`车道管控`（车道管控）或 `toll_assessment`/`收费评估`（收费评估）；缺省时由 `plan_type` 推断 |
| `day_type` | 枚举/中文 | 否 | `weekday`/`工作日` 或 `weekend`/`周末`；缺省时由 `event_date` 推导 |
| `weather_source` | 枚举 | 否 | `default`（默认天气）/ `csv`（上传 CSV）；缺省 `default` |
| `weather_file` | 字符串 | 否 | 上传的天气 CSV 文件名；`weather_source=csv` 时有值 |
| `weather` | 字符串 | 否 | 兼容字段：`default` 或 `csv` |
| `event_date` | 字符串 | 否 | 事件日期 `YYYY-MM-DD` |
| `event_time` | 字符串 | 否 | 事件时间 `HH:mm`（本迭代新建方案留空） |

**同步到仓库**：导出时写入上表字段；旧版 `plans.csv` 若缺 `test_type`、`day_type`、`weather_source` 等列，导入时自动补全（`test_type` 默认 `lane_control`，`weather_source` 默认 `default`，`day_type` 由日期推导）。旧版若含 `link_id`、`link_measures_json` 等列，导入时仍会迁移到 `link_measures.csv` 逻辑（内存合并）。

### 6.2 样例

```csv
plan_id,name,plan_type,base_plan_name,test_year,status,creator,updated_at,simu_no,result_file,test_type,day_type,weather_source,weather_file,weather,event_date,event_time
P001,PIE多车事故-早高峰,event_impact,Singapore-3M-Baseline,2024,tested,超级管理员,2024-06-01 09:30,1,link_results_1.csv,车道管控,工作日,default,,默认天气数据,2024-06-01,
```

### 6.3 界面映射

| plans.csv | 界面列 |
|-----------|--------|
| `name` | 方案名称 |
| `test_type` | 方案类型（车道管控 / 收费评估） |
| `weather_source` + `weather_file` | 天气（默认 / 自定义或文件名缩写） |
| `base_plan_name` | 基础方案 |
| `test_year` | 测试年份 |
| `status` | 方案状态 Tag |
| `creator` | 创建人 |
| `updated_at` | 更新时间 |

**test_type 中文映射**

| 值 | 展示 |
|----|------|
| `lane_control` | 车道管控 |
| `toll_assessment` | 收费评估 |

**plan_type 中文映射**（内部存储，列表优先展示 `test_type`）

| 值 | 展示 |
|----|------|
| `event_impact` | 事件影响 |
| `congestion_pricing` | 拥堵费仿真 |

**day_type 中文映射**（信息面板「日型」）

| 值 | 展示 |
|----|------|
| `weekday` | 工作日 |
| `weekend` | 周末 |

**status 中文映射**

| 值 | 展示 |
|----|------|
| `tested` | 已测试 |
| `untested` | 未测试 |
| `failed` | 失败 |

---

## 7. link_measures.csv

存放 **方案 + 路段 + 禁行 + 拥堵费** 明细；同一 `simu_no` 可有多行（多路段）。

### 7.1 字段定义

| 字段 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `simu_no` | 整数 | 是 | 关联 `plans.simu_no` |
| `link_id` | 整数 | 是 | 路段 ID（`base_link_info.link_id`） |
| `prohibited_lanes` | 字符串 | 否 | 禁行车道号（车道管控方案填写，如 `2`）；无措施时为空 |
| `fee_amount` | 数值 | 否 | 费用金额（收费评估方案填写）；无措施时为空 |
| `start_time` | 字符串 | 否 | 措施开始时间，`HH:mm`（如 `07:30`） |
| `duration` | 整数 | 否 | 持续时长，单位为 **分钟**（如 `60` = 1 小时） |
| `RESULT_FILE` | 字符串 | 是 | 措施实施后仿真结果文件，如 `link_results_1.csv`；与 `plans.result_file`、`scenarios.RESULT_FILE` 语义一致 |

> **已废弃列**（导入旧文件时仍可读）：`is_prohibited`、`has_congestion_fee`。导出新文件不再包含这两列；是否禁行/收费由 `prohibited_lanes` / `fee_amount` 是否非空推断。

**关联规则**

| 规则 | 说明 |
|------|------|
| R-M1 | 同一 `simu_no` 下各行的 `RESULT_FILE` 应相同，且与对应 `plans.result_file` 一致 |
| R-M2 | 基准路况仍由 `link_results_0.csv`（`SIMU_NO=0`）提供；`RESULT_FILE` 仅指向方案/措施实施后的结果 |

**弹窗字段对照**

| 界面 | link_measures.csv | scenarios.csv（后续） |
|------|-------------------|------------------------|
| 禁行车道（下拉 1–3） | `prohibited_lanes` | 按关闭车道号 |
| 费用是多少 | `fee_amount` | `FEE_RATE` |
| 开始时间 | `start_time` | `TIMEINT`（后续） |
| 持续时间（分钟） | `duration` | — |

**唯一性约定（页面逻辑）**：同一 `simu_no` + `link_id` 仅保留一条，保存时覆盖该路段配置。

### 7.2 样例

```csv
simu_no,link_id,prohibited_lanes,fee_amount,start_time,duration,RESULT_FILE
1,12001,2,,07:30,60,link_results_1.csv
1,12005,,3.5,08:00,120,link_results_1.csv
```

---

## 8. 新增方案操作清单

1. 运行模型/仿真，导出 `link_results_{N}.csv`
2. 在 `scenarios.csv` 增加行：`SIMU_NO=N`，填写业务字段与 `RESULT_FILE`
3. 在 `plans.csv` 增加一行基础信息：`simu_no=N`
4. 在 `link_measures.csv` 按 `simu_no=N` 增加路段措施行（可多条）
5. 将文件放入 `data/` 目录
6. 重启或刷新浏览器（HTTP 服务保持运行）

---

## 9. 常见问题

**Q：`fetch` 失败，页面空白？**  
A：使用 `python -m http.server` 启动，勿用 `file://` 打开。

**Q：点击路段提示无方案？**  
A：该 `link_id` 未出现在当前 `simu_no` 的 `scenarios.csv` 记录中。

**Q：V3 旧数据如何接入？**  
A：重命名 `traffic_measures.csv` → `scenarios.csv`，补全新增列（可空），并新增 `plans.csv`。

**Q：模型输出列名不一致？**  
A：必须在导出阶段对齐为本规范列名，或在 ETL 脚本中重命名。

---

## 9. 校验建议（后续脚本）

| 检查项 | 规则 |
|--------|------|
| 基准存在 | `scenarios` 含 `SIMU_NO=0` |
| 文件存在 | 每个 `RESULT_FILE` 在磁盘上可读 |
| ID 一致 | `scenarios.LINK_ID` ⊆ `base_link_info.link_id` |
| 结果覆盖 | `link_results` 中 `LINK_ID` 与路网匹配 |
| plans 一致 | `plans.simu_no` 在 `scenarios` 中存在 |

---

*文档结束*
