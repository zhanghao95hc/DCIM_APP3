# 临界点 · DCIM Crossover 1.0

比较两种宏架构在同一工作负载下的总时延，定位等待拍数或频率变化带来的反转，并用独立测量复核原结论。

## 第一次用

1. 解压后双击 `临界点.cmd`，或直接打开单文件 `release/临界点-DCIM-Lab.exe`。正常桌面使用无需 Python。
2. 在宏实验室比较原排程和「B +6 拍」。试算保留原草稿，保存实验会记录当前试算。通过「实验记录 → 载入草稿」可以复算该快照。
3. 回到原排程，保存一份实验。通过导入界面的 RTL 波形示例查看合成 VCD 的 538 拍，关联原实验核对结论。打开「导出报告」保存 PDF 或包含复算脚本的 ZIP。
4. 按 F1 查看详细说明，也可以直接打开 `public/manual.html`。命令行复算可双击 `拍数复算.cmd` 或运行 `python -X utf8 -B compare.py examples.csv`，需要 Python 3.10 以上，使用标准库。

## 独立资料与旧版文件

- 用户目录为 `%LOCALAPPDATA%\DCIMCrossover`，浏览器版只使用自身来源下的 `dcim-crossover-1`。本版不会访问旧的本机工作区。「只读恢复.cmd」仅针对本版自己的存储。
- 在「导入」打开 1.0 的 `dcim-workspace/1` 工作区、`dcim-experiment/1` 草稿或复现 ZIP。确认后按编号合并，只有勾选「同时替换当前未命名草稿」时才替换草稿。F1 → 本地数据可另存备份。
- 内置书目只提供公开出版元数据，支持检索与引用。默认不附带私人测量表和论文原件。「载入教学工作点」使用合成的三组假设条件，含一条缺失频率，供演练比较。
- 如有权使用 1.0 索引，点「文献对照 → 导入本机索引」，手选 `cim-index.json`（schema 1，最多 16 MiB）。文件只在当前会话使用，应用不扫描磁盘查找论文，不按旧索引的文件存在标志推断本机可用性。返回公开书目或重开即可撤下。已引用的工作点摘述会随实验保留。
- 支持手选配对表、测量清单、时序报告、VCD、BitCell Lab 导出和 RTL 对拍轨迹。所有内置仿真例子由 `scripts/samples.mjs` 生成。工作负载、技术工况和测量范围需由使用者核实。

## 从源码构建

独立仓库，所有运行源码随本项目提供。使用 Node.js 22.18 以上和 npm。Windows x64 桌面构建使用系统 .NET Framework 4.8、PowerShell 5.1、curl.exe 与 Edge WebView2 Runtime。浏览器测试需要 Edge 或已安装的 Playwright Chromium。首次构建会获取锁定的依赖及来自 NuGet 的 WebView2 SDK 1.0.4402.50，校验 SDK 指纹后才用于编译。

```powershell
npm ci
npm run build
npm run test:split
npm run test:ui
npm run desktop
npm run test:win
npm run bundle
```

- `npm run dev` 在 `http://127.0.0.1:5203/` 启动开发版。`npm run preview` 预览刚构建的前端。
- `npm run package` 依次桌面构建和打包，在 `release` 下生成 ZIP 与 SHA-256 校验文件。解压后双击 `临界点.cmd`。桌面程序启动后不需要 Node.js。
- `npm run test:win` 经根目录 CMD 启动真实 EXE，自检用临时 WebView 配置，结果放在 `.cache/qa`。浏览器测试另用独立配置。`npm test` 可运行更广的数值回归。可选 `npm run test:cli` 检查 Python 计算器。
- 离线编译可将同版本、同指纹的 SDK 预放到 `.cache/microsoft.web.webview2.1.0.4402.50.nupkg`。 执行 `npm ci` 仍需 npm 包缓存或网络。

## 提交边界

只提交源码、依赖锁、测试和分发所需的公开资源。`node_modules`、`.cache`、`dist`、`release` 和可选模型均为本地产物。私人研究记录、测量、PDK、DUT、论文全文、密钥和项目备份请放在仓库外。桌面发布包附第三方依赖许可。发布源码或传输实验材料前请按项目权限复查内容。
