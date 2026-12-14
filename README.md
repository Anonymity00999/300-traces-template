# 300 条痕迹 · 300 Traces

关于 2026 年 3 月 16 日至 22 日的双语参与式阅读作品。现有 294 条痕迹，七天的图像、事件和声音，以及可选的匿名阅读进度与投稿功能。条目保留来源链接，部分仅有占位摘录。

**[维护指南](MAINTENANCE.md)** · [发布复核](docs/release-review.md) · [素材清单](materials/catalog.json) · [建构历程](docs/HISTORY_建构历程_阶段整理_2026-09-15.md) · [总体设计](docs/DESIGN_总体设计与可复用需求_2026-09-15.md)

## 本地运行

使用 Node.js 24.x 和 npm。在仓库根目录执行以下命令。

```sh
npm ci
node scripts/maintain.mjs
npm run dev
```

修改视频先读 [主片与彩蛋配置](MAINTENANCE.md#换主片或两个彩蛋的链接)。修改后运行 `node scripts/maintain.mjs --refresh`，再运行 `npm run test:release`。完整浏览器验收需要 Google Chrome。只做内容、类型、单元与构建检查可用 `npm run release:check`。用 `npm run start` 预览已构建的静态页面。

## 独立部署

[使用自己的 Vercel 部署](https://vercel.com/new/clone?repository-url=https://github.com/Anonymity00999/300-traces-template)

模板默认使用同源接口。静态阅读无需数据库。云端记录、反馈和审核需要部署者自行配置私有 Blob 与服务端密钥，见 [部署与数据](MAINTENANCE.md#部署与数据)。仓库不包含参与者数据、原始 Word 或影片母版。第三方内容保留各自的来源和许可。
