# 300 条痕迹 · 300 Traces

一个双语互动艺术档案，也是一份可下载、可在自己电脑上运行的网站模板。以 2026 年 3 月 16 日至 22 日为时间线，收录 294 条阅读痕迹（部分仅有标题和原帖链接），以及图像、声音和影像。

[体验作品](https://esthergather.cn/) · [下载模板](https://github.com/Anonymity00999/300-traces-template/archive/refs/heads/main.zip) · [English](README.en.md)

在作品里，你可以随机遇见一条痕迹，选择一天观看照片、聆听广播，并保存自己的阅读足迹。

## 在自己的电脑上打开网站

1. 下载模板并解压。
2. 安装 [Node.js 24.x](https://nodejs.org/zh-cn/download)（含 npm）。
3. 在含 `package.json` 的文件夹打开终端（Mac：输入 `cd ` 后拖入文件夹；Windows：在文件夹地址栏输入 `cmd`）。
4. 运行 `npm ci`，安装依赖。
5. 运行 `npm run dev`，启动网站。
6. 在浏览器打开终端显示的 `Local` 地址，试着遇见一条痕迹。

再次启动只需运行 `npm run dev`；按 **Ctrl + C** 停止。

[一页新手指南（PDF）](docs/300-traces-quick-start.pdf) · [修改与部署指南](MAINTENANCE.md) · [日常维护与故障处理](docs/operations.md)

## 使用说明

本地预览可阅读、试改并保存本机足迹；跨设备同步、投稿和反馈需为自己的部署配置私有存储。模板不含私人读者记录、原始 Word 文件或影片母版。再发布代码或素材前，请确认相应使用许可。

[作品历程](docs/HISTORY_建构历程_阶段整理_2026-09-15.md) · [设计思路](docs/DESIGN_总体设计与可复用需求_2026-09-15.md) · [素材清单](materials/catalog.json)
