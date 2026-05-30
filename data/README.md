# data/ 数据目录

本目录存放**演示用 CSV**，供页面通过 HTTP `fetch` 加载。

## 使用说明

- **首次加载**：`plans.html` 读取 `plans.csv` 与 `link_measures.csv`；若无浏览器缓存，则用此目录初始化。
- **页面内增删改**：保存在浏览器 `localStorage`（`pp803-plans-v1`，含方案表与措施表），刷新后仍保留。
- **写回本目录**：在页面底栏点击 **「导出 CSV」**，用下载的 **`plans.csv`**、**`link_measures.csv`** 分别覆盖本目录同名文件后刷新。

## 关联关系

- **`plans.simu_no`** ↔ **`link_measures.simu_no`**（一对多）
- **`link_measures.RESULT_FILE`** → **`link_results_*.csv`**（措施实施后的仿真结果，与 `plans.result_file` 一致）
- 页面内通过 `simu_no` 关联两张表，不将路段配置写入 `plans.csv`。

## 文件清单

| 文件 | 说明 |
|------|------|
| `base_link_info.csv` | 路网几何与静态属性 |
| `plans.csv` | 方案基础信息（不含路段措施） |
| `link_measures.csv` | 路段措施明细（禁行、拥堵费等） |
| `scenarios.csv` | 方案路段措施（仿真侧，待接入） |
| `link_results_*.csv` | 仿真结果 |

字段定义见 [docs/DATA_CSV.md](../docs/DATA_CSV.md)。

## 预测结果页演示

- 访问 `index.html?simu_no=1` 或 `index.html?simu_no=15&slot=32`（`slot` 0–95，默认 32=08:00；兼容 `?hour=8` → slot 32）。
- 基准 `link_results_0.csv`、方案 `link_results_1.csv` / `link_results_15.csv` 均为 **96 步 × 15min × 分段**（约 37 万行/文件）。

## 重新生成 96 步结果（随机种子 `20260525`）

生成前建议备份 `data/link_results_0.csv`。首次生成会把当前单时段文件备份为 `link_results_0.csv.bak` 作分段模板。

```bash
python3 scripts/gen_link_results_timeseries.py --baseline --force
python3 scripts/gen_link_results_timeseries.py --plan 1 --force
python3 scripts/gen_demo_plan.py --simu 15
python3 scripts/gen_incident_speed_series.py
```

- `--baseline`：写入 `link_results_0.csv`（3758 link，96 个 `TIMEINT`：`0-900` … `85500-86400`）
- `--plan 1`：由基准生成 `link_results_1.csv`（措施 link 1/2，见 `link_measures.csv`）
- `gen_demo_plan.py --simu 15`：由基准生成 `link_results_15.csv`（默认不覆盖 `link_measures.csv`）
- `gen_incident_speed_series.py`：按禁行措施生成 `incident_speed_series.csv`（事故传播图）
