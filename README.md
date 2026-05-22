# PP803-IAT-page

**事故大模型网页示例（IAT Page）** — 新加坡道路事件影响与拥堵费政策评估的可视化演示。

> **当前交付：** 产品文档 + **`plans.html` 方案管理 MVP**（`index.html` 地图页待实现）。

读取本地 **CSV**（路网、方案配置、模型/仿真结果），在 **Leaflet** 地图上对比「基准」与「事件/拥堵费方案」下的流量、密度、延误、速度。界面交互参考 [交通评估系统 V3](docs/PRD.md#15-参考实现)。

> **本系统不包含** 大模型或交通仿真计算本身，仅负责读取导出的 CSV 并进行可视化对比。

---

## 快速开始

本项目通过浏览器 `fetch` 加载 CSV，**不能直接双击 `index.html`**（`file://` 下会失败）。

1. 在本项目根目录打开终端。
2. 启动本地 HTTP 服务：

```bash
python -m http.server 8000
```

3. 保持终端不要关闭。
4. 浏览器访问：

```
http://localhost:8000/plans.html    # 方案列表（已实现）
http://localhost:8000/index.html    # 地图对比（待实现，可带 ?simu_no=1）
```

5. 演示数据放在 `data/` 目录（格式见 [docs/DATA_CSV.md](docs/DATA_CSV.md)）。页面内增删改保存在浏览器 **localStorage**；需同步到文件时，在 `plans.html` 底栏 **「导出 CSV」** → 分别覆盖 `data/plans.csv` 与 `data/link_measures.csv` → 刷新。

---

## 项目结构（规划）

```
PP803-IAT-page/
├── README.md                 # 本文件
├── plans.html                # 方案列表（待实现）
├── index.html                # 地图双屏对比（待实现，参考交通评估系统 V3）
├── docs/
│   ├── PRD.md                # 产品需求文档
│   └── DATA_CSV.md           # CSV 数据规范
├── data/                     # 生产/演示数据（自行放入）
│   ├── base_link_info.csv
│   ├── scenarios.csv
│   ├── plans.csv
│   ├── link_measures.csv
│   ├── link_results_0.csv
│   └── link_results_*.csv
└── demo/
    └── data/                 # 最小可运行样例 + 说明
```

---

## 业务背景

| 场景 | 说明 |
|------|------|
| 事件影响 | 基于新加坡约 3 个月历史事件与道路数据，预测/展示不同事件对路段的影响 |
| 拥堵费仿真 | 评估不同拥堵费率档位对拥堵、通行时间、流量的影响 |
| 数据流 | 模型/仿真在系统外运行 → 导出 CSV → 本页面加载展示 |

---

## 文档索引

| 文档 | 说明 |
|------|------|
| [docs/PRD.md](docs/PRD.md) | 产品需求：功能、界面、验收标准、路线图 |
| [docs/DATA_CSV.md](docs/DATA_CSV.md) | CSV 字段、样例、聚合规则、与 V3 对照 |
| [demo/data/README.md](demo/data/README.md) | 最小样例数据清单与使用方式 |

---

## 版本路线

| 版本 | 内容 |
|------|------|
| v0.1 | PRD + CSV 规范 + 样例数据 + `plans.html` / `index.html` |
| v0.2 | 事件/拥堵费详情面板完善 |
| v1.0 | 模型管道自动导出标准 CSV |

---

## 相关仓库

- 远程：`https://github.com/yjcky/PP803-IAT-page.git`
