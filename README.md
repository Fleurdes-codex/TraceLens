# TraceLens · Nginx 日志分析与故障复盘工具

用一份或多份 Nginx 访问日志，回答三个问题。

- 什么时候开始出现集中报错？
- 哪个接口贡献的服务端错误最多？
- 在那个时段，接口请求量、5xx 比例和 P95 耗时分别是多少？

Python 命令行工具在本地读取日志，生成一个可离线打开的 HTML 文件，也可输出聚合 JSON。报告支持查看异常时段、按接口筛选、状态码下钻和导出 Markdown 复盘草稿。演示使用虚构的高校选课场景。

![用示例日志计算的错误分布与请求趋势](docs/overview.png)

## 先看演示

解压后，在 Edge 或 Chrome 中打开根目录的 **TraceLens.html** 即可。浏览器内置的附件预览可能禁用脚本，请将文件下载到电脑后打开。预生成报告只展示示例数据。换用自己的日志时，请运行下面的命令生成新报告。

1. 在概览中比较全时段的 5xx 比例与异常摘要里的峰值。
2. 点击「查看异常时段」，核对 14:32 至 14:39 的请求量和错误数。
3. 点击「查看该接口明细」，检查选课接口的 502、503、504 分布。
4. 点击「导出复盘」。文件只覆盖当前所选时间段，包含全部接口。申请进一步排查前，先核对报告中的证据和待验证事项。

## 从源码运行

推荐 Python 3.11 或更新版本。运行分析和生成报告只依赖 Python 标准库。命令均在包含 demo.py 的目录下执行。

Windows 可直接双击 **demo.cmd**。脚本会尝试调用 py -3 或 python。也可在 PowerShell 执行以下命令。

```powershell
py -3 demo.py
py -3 -m unittest discover -v
py -3 -m tracelens examples/demo.log.gz --demo --threshold 10 -o strict.html
```

Linux 或 macOS 可执行以下命令。

```bash
python3 demo.py
python3 -m unittest discover -v
python3 -m tracelens examples/demo.log.gz --demo --threshold 10 -o strict.html
```

demo.py 用固定随机种子重新生成 examples/demo.log.gz、examples/summary.json 和 TraceLens.html，覆盖原示例文件。分析自己的日志时请指定单独的输出文件名。示例结论和调参实验见 [复现实验](docs/lab.md)。

## 分析新日志

```bash
python3 -m tracelens access.log.1.gz access.log -o local.html --json local.json
python3 -m tracelens examples/sample.jsonl --minimum 2 --threshold 20 --demo -o small.html
python3 -m tracelens - -o local.html < access.log
```

支持 UTF-8 文本、以 .gz 结尾的压缩文件、标准输入。支持乱序，不对重叠日志去重。请传入同一应用、互不重叠的日志，否则会混合统计。

| 参数 | 用途 |
| --- | --- |
| -o | HTML 输出路径，默认 report.html。已有同名报告会被覆盖 |
| --json | 可选，另存聚合结果 |
| --threshold | 每分钟 5xx 百分比下限，默认 5 |
| --minimum | 每分钟最少请求数，默认 30 |
| --demo | 在报告与复盘中标记模拟数据 |
| --fail-on-alert | 生成报告后，如检测到异常时段则以状态码 2 退出。命令行参数不合法也会返回 2，自动化时需检查错误信息及本次输出 |

### 支持的日志格式

标准 combined 或常见的 common 格式。可在行尾附加 rt= 和请求耗时（秒）。没有耗时字段的访问仍然参与错误率和请求量统计。

```text
192.0.2.1 - - [10/Dec/2026:14:32:01 +0800] "POST /api/enroll HTTP/1.1" 502 1024 "-" "Demo/1.0" rt=1.350
```

JSON Lines 每行一个对象。时间要求带时区。request_time 可省略。

```json
{"time_iso8601":"2026-12-10T14:32:01+08:00","request_method":"GET","request_uri":"/api/courses/42","status":200,"request_time":0.083}
```

## 代码与设计

| 文件 | 用途 |
| --- | --- |
| tracelens/core.py | 解析、时区统一、路径归一化、直方图统计、异常时段合并 |
| tracelens/__main__.py | 命令行入口和单文件报告生成 |
| tracelens/report.html、theme.css、view.js | 报告模板、响应式样式、交互和导出 |
| demo.py | 可重复的合成日志生成器 |
| tests/test_core.py | Python 自动化测试 |
| tests/report.test.js | 可选，Node.js 18+ 执行 node tests/report.test.js。以模拟 DOM 检查数据和事件逻辑，不验证实际浏览器布局 |

聚合键由 UTC 分钟、方法、归一化路径和状态码组成。每个分组储存请求数和毫秒耗时频数。时间区间切换时合并频数，重新计算 P95。各组的 P95 不能直接取平均。JSON 中 buckets 每一行依次存放 Unix 分钟、routes 下标、状态码、请求量及交替排列的毫秒值和频次。无耗时请求仅计入请求量。

## 边界与注意事项

- 适合按小时或按天做离线复盘。没有常驻采集、告警推送或自动修复功能。逐行读取节省原始日志内存，聚合结果仍随不同分组和耗时值增多而增长。大量不同路径可能导致报告过大，请先按时间分片。
- 路径会移除查询串和片段，数字、长十六进制及 UUID 路径段统一为 :id。这一规则可能误合并语义不同的路径。报告不保留来源 IP、请求头或原始请求行，路径中仍可能包含标识符。公开分享前请检查输出，建议只使用模拟数据。
- 不符合格式、状态码超出 100 至 599、非 UTF-8 或单行超过 65536 字节的记录会跳过。全部无效时终止。时间展示固定为 UTC+8，时间段包含起点，不包含终点。没有日志的分钟无法证明服务正常。
- 全局触发规则针对所有接口总和。低流量接口的故障可能被稀释。需要单独检查接口级错误率和请求量。仅凭访问日志不能确定根因。
