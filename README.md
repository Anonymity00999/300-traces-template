# 300 条痕迹 · 300 Traces

一个由作者构思、使用 Codex 协助搭建的双语互动艺术网站。它将 2026 年 3 月 16 日至 22 日的阅读、图像、声音和影像组织成一个可以不断相遇的网络档案。

[体验原作](https://esthergather.cn/) · [下载完整公开模板](https://github.com/Anonymity00999/300-traces-template/archive/refs/heads/main.zip) · [English](README.en.md)

我们分享这个项目，主要是希望你能够：

1. **搭建自己的类似网站。** 复用它的设计思路、代码和交互方式，发展属于自己的作品。
2. **获得本次使用的公开素材与资料。** 下载模板中的数据、图像、声音、字幕等资源，查阅原始来源与建构经验。

## 让 AI 帮你搭建

在 Codex 或其他能读取项目文件的 AI 工具中打开下载或克隆的仓库，把下面这段话交给它：

> 请先阅读 AGENTS.md 及其中列出的项目记录、设计说明、素材目录和当前源码，理解这个网站的建构思路。根据我的主题和素材，协助我搭建一个类似的网站，在独立副本中运行并验证，说明需要自行配置或取得授权的部分。

**[AI 阅读入口：AGENTS.md](AGENTS.md) · [最新项目状态（2026-12-24）](docs/current-status.md)**

以下项目记录由 AI 根据本项目的创作与开发过程整理，供你和你的 AI 阅读。带日期的文档反映相应历史阶段，不一定是当前实现。

| AI 阅读资料 | 内容 |
| --- | --- |
| [建构历程](docs/HISTORY_建构历程_阶段整理_2026-09-15.md) · [版本记录](public/project-materials/changelog.md) | 网站如何逐步形成 |
| [设计契约](docs/DESIGN_总体设计与可复用需求_2026-09-15.md) · [视觉参考](public/project-materials/art-direction-references.md) | 设计思路与可复用原则 |
| [架构记录](public/project-materials/architecture.md) · [早期部署记录](docs/AI_DEPLOY_2026-09-15.md) · [交接核验](docs/VERIFICATION_交接核验_2026-09-15.md) | 技术选择、实验与局限 |
| [复刻清单](replication-manifest.json) · [维护指南](MAINTENANCE.md) · [故障处理](docs/operations.md) | 搭建、修改与验证的参考入口 |

## 素材与资料

- [素材总目录及来源](materials/catalog.json) · [公开资源说明](public/project-materials/README.md)
- 294 条阅读痕迹的数据：[1](app/data/trace-data-0.json) · [2](app/data/trace-data-1.json) · [3](app/data/trace-data-2.json)（部分只有标题和原帖链接）
- [图像](app/data/period-images.ts) · [声音](app/data/period-audio.ts) · [事件](app/data/period-events.ts)；实际包含的公开文件随模板下载。

公开模板不含原始 Word、影片母版、私人记录或服务密钥。第三方作品仍适用原有权利与许可，复用前请核对；公开提供并不等于授予所有再发布权利。

## 在自己的电脑上打开网站

安装 Node.js 24.x（含 npm），在含 `package.json` 的文件夹打开终端：

```sh
npm ci
npm run dev
```

打开终端显示的 Local 地址；按 Ctrl + C 停止。本地阅读与足迹可独立运行，在线投稿、反馈与跨设备同步须配置自己的私有服务。

[最新一页新手指南](docs/quick-start.md) · [详细维护指南](MAINTENANCE.md)
