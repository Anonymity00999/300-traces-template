# 300 条痕迹 · 当前交接 / Current handoff

2026 年 12 月 24 日 · 作者构思，Codex 协助建构，AI 整理。历史记录保留当时的判断。复用时先查本页，再让 AI 核对当前分支和实际运行结果。

[体验原作](https://esthergather.cn/) · [简明上手](quick-start.md) · [AI 阅读入口](../AGENTS.md) · [素材清单](../materials/catalog.json) · [维护进度](https://github.com/Anonymity00999/300-traces-template/issues/1)

## 原作与公开模板

| 范围 | 原作已上线的能力 | 这个模板 |
| --- | --- | --- |
| 阅读 | 中英文、日期浏览、未读优先、离线重开和辅助功能 | 可先静态运行。外站原文和影音仍需联网。 |
| 云端 | Workers 与 D1 保存动态记录。足迹本机优先、合并同步，也可主动同步。 | 可选私有 Vercel Blob，由复用者独立配置。没有原作的 D1 服务和数据。 |
| 作者管理 | 作者在 `/review#manage` 核对收件状态，暂停或恢复新投稿与反馈。 | 提供 `/review#contributions` 和 `/review#feedback`，分别审核投稿和处理私信。管理开关仅在原作。 |
| 观影房 | 已休眠，主片与独立播放入口保留。 | 本轮默认关闭观影房页面的互动和服务端读写。原有模块保留供维护。 |

## 本轮分支的变化

- 进度区分“打开”和“完整播放”。Vimeo 主片和原生音频要有完整播放区间及结束信号。只拖到片尾、点击外链、切换平台或恢复旧打开记录都不能推定完成。哔哩哔哩不自动判断。栏目完成标记不用于排名。
- 个人导出可选 TXT、HTML、CSV、Markdown 或 JSON，含回执码。专用 JSON 足迹备份不含回执码或投稿。离线可下载已打开页面上的本机记录，云端投稿可能缺失。导入先预览，只合并当前回执码下可识别的足迹。旧提示中的 30 天不构成可恢复期限或自动删除规则。
- 公开投稿先待审，获准才展示。私密反馈单独收件。分别复核送达确认、重试去重、查看进度、公开及撤回。确认失败时不要显示成功。

这些是公开分支的交接范围。原作的部署记录和本轮改动分别验收。尚待核对实际地区和设备的影音播放、外部音频替换及字幕听校、素材再发布许可、独立复刻、长期用量和备份恢复。扩展未启用的功能暂缓。

## English overview

The original artwork uses Workers and D1, local-first batched sync and an owner intake panel at `/review#manage`. Shared viewing is dormant. This template keeps the static reader and an optional private Blob backend. Set up your own project before enabling cloud functions. The template has separate submission and feedback views, with shared viewing off by default on both client and server.

This branch separates openings from confirmed playback, clarifies local backups and five-format personal exports, and revisits submission delivery and review. A repository change does not deploy the original site. Verify the exact revision, devices, networks, rights, capacity and recovery before making any release claim.

The inventory lists 294 traces, including 207 placeholder excerpts, 56 images, 22 events and 37 sound entries. Check [the catalogue](../materials/catalog.json) for local files and external sources. A configured player cannot establish regional availability. Check the artist’s permission to republish the original separately from third-party licences.

## 按需查阅 / Reference

[History](HISTORY_建构历程_阶段整理_2026-09-15.md) · [Design](DESIGN_总体设计与可复用需求_2026-09-15.md) · [Verification](VERIFICATION_交接核验_2026-09-15.md) · [Architecture](../public/project-materials/architecture.md) · [Visual references](../public/project-materials/art-direction-references.md) · [Changelog](../public/project-materials/changelog.md) · [Maintenance](../MAINTENANCE.md) · [Operations](operations.md) · [Release review](release-review.md) · [Private backup](private-backup.md)
