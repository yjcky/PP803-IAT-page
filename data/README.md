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

- 访问 `index.html?simu_no=1` 查看方案 1 的预测结果（基准 `link_results_0.csv`，方案 `link_results_1.csv`）。
- 演示措施点见 `link_measures.csv` 中 `simu_no=1` 的记录（如 `link_id` 1、2）。
