# 300 Traces · 一页上手指南 / Quick start
**2026-12-24 · 当前文字版，AI 整理。** 分享是为了帮助你用自己的主题搭建类似网站，并找到本次公开素材与资料。

[体验原作 / Explore](https://esthergather.cn/) · [下载模板 / Download ZIP](https://github.com/Anonymity00999/300-traces-template/archive/refs/heads/main.zip)

## 让 AI 帮你 / Build with AI
在 Codex 或能读取项目文件的 AI 中打开下载或克隆的仓库，请它阅读 [AGENTS.md](../AGENTS.md)、[最新状态](current-status.md)、[素材目录](../materials/catalog.json)，根据你的主题搭建、运行并验证独立副本。日期较早的记录不等于当前配置。

## 自己运行 / Run locally
安装 Node.js 24.x（含 npm）。解压后在含 package.json 的文件夹打开终端，Mac 可输入 cd 和空格后拖入文件夹；Windows 可在文件夹地址栏输入 cmd。

```sh
npm ci
npm run dev
```

打开终端显示的 Local 地址，试用随机痕迹、中英切换和日期媒体。Ctrl + C 停止。下次只需 npm run dev。

Install Node.js 24.x with npm, open a terminal in the extracted folder containing package.json, run the two commands, and open Local. Press Ctrl + C to stop.

[素材与来源 / Materials](../materials/catalog.json) · [修改与部署 / Maintenance](../MAINTENANCE.md) · [故障处理 / Troubleshooting](operations.md)

Local reading/history need no cloud store. Online interaction needs separately configured private services. Current backend is legacy Blob; D1 is a candidate, not a shipped dependency. Check permissions before republishing. Private records, keys, raw Word and film masters are excluded.

[旧版图文 PDF / Earlier illustrated PDF](300-traces-quick-start.pdf)（原附件保留；当前操作与状态以上述文字和最新交接为准）。
