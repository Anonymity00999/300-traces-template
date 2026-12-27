# 300 条痕迹 · 当前交接 / Current handoff

2026 年 12 月 28 日 · 作者构思，Codex 协助建构，AI 整理。历史记录保留当时的判断。复用时先查本页，再让 AI 核对当前分支和实际运行结果。

[体验原作](https://esthergather.cn/) · [简明上手](quick-start.md) · [AI 阅读入口](../AGENTS.md) · [素材清单](../materials/catalog.json) · [维护进度](https://github.com/Anonymity00999/300-traces-template/issues/1)

## 2026-12-28 · 键盘与阅读 / Keyboard and reading

打开无障碍设置、回执、指令、投稿、二维码或反馈，再按 Esc，焦点会回到原按钮。从设置主动跳到正文时，焦点留在阅读目标。下载链接统一指向本审阅分支。

Press Escape to return to the button that opened one of the six dialogs. Choosing a reading destination still moves focus there. The guides link to the same review branch.

[感官排序示例 / Optional sensory ordering](../examples/december-27-candidates/README.md) 只用虚构资料。原作的后台、未公开图片和评论均不在示例里。The examples remain separate from the reader. No private materials or backend services are included. See [release checks](release-review.md) for scope and rollback.

**本机复测** · 模板构建 `global-8320fa8e7fd3`。274 项测试、21 个浏览器脚本和 15 项独立示例测试通过。关闭后返回 108 次，主动跳读 18 次，焦点都落在预期位置。[复测方法与局限](release-review.md)

**Local checks** · All 274 tests, 21 browser scripts and 15 separate example tests passed. All 108 focus returns and 18 deliberate reading jumps reached their intended targets. [Test conditions and limits](release-review.md)

## 2026-12-27 · 独立候选（未集成、未上线） / Isolated candidates

- 保留原有背景，不随访问时刻切换场景；小龟采用游水、探头与缩壳动作模型。日报预编同日抽取；评论以本地入场时刻为中心取历史同日前后各两小时。
- [代码与合成测试](../examples/december-27-candidates/README.md)，不含真实评论、署名数据、图片、私有配置或原作美术；未改变公开读者或正式域名。
- 评论/日报11项测试通过，小龟3,601份姿势样本及循环、暂停和冷却边界通过；另对已有公共快照刷新逻辑完成9项mock断言。完整构建、浏览器、实际地区/设备和用量余量仍待核。Cloudflare静态线路仅独立试验，不迁主站。

This branch adds isolated source and synthetic tests, not integrated or released features. Earlier evidence below remains historical.

## 原作与公开模板

| 范围 | 原作已上线的能力 | 这个模板 |
| --- | --- | --- |
| 阅读 | 中英文、日期浏览、未读优先、离线重开和辅助功能 | 可先静态运行。外站原文和影音仍需联网。 |
| 云端 | Workers 与 D1 保存动态记录。足迹本机优先、合并同步，也可主动同步。 | 可选私有 Vercel Blob，由复用者独立配置。没有原作的 D1 服务和数据。 |
| 作者管理 | 作者在 `/review#manage` 核对收件状态，暂停或恢复新投稿与反馈。 | 提供 `/review#contributions` 和 `/review#feedback`，分别审核投稿和处理私信。管理开关仅在原作。 |
| 观影房 | 已休眠，主片与独立播放入口保留。 | 本轮默认关闭观影房页面的互动和服务端读写。原有模块保留供维护。 |

## 本轮分支的变化

- 读者可直接复制回执码，需要换设备或备份时再展开对应操作。成功页保留复制按钮，码本身默认收起。
- 37 条声音里，8 条随包提供，21 条由发布方提供音频流。另 8 条保留出处和双语提要。五期《中国新闻》标出播出时间，这五期和 Blaklash 访谈都能复制原题。旧版《聘猫》和智利电台的播放入口已撤下，旧字幕仅作历史资料保留。
- 站内播放器取消声音下载，个人导出保留出处。原作后来选用的两段录音及猫狗图像未加入公开包。原作与模板的节目选择因此有所不同。
- 21 个单独列出的网址采用一年浏览器缓存。文件有变动时更换网址，构建会核对内容摘要。外站影音由发布方管理。

- 进度区分“打开”和“完整播放”。Vimeo 主片和原生音频要有完整播放区间及结束信号。只拖到片尾、点击外链、切换平台或恢复旧打开记录都不能推定完成。哔哩哔哩不自动判断。栏目完成标记不用于排名。
- 个人导出可选 TXT、HTML、CSV、Markdown 或 JSON，含回执码。专用 JSON 足迹备份不含回执码或投稿。离线可下载已打开页面上的本机记录，云端投稿可能缺失。导入先预览，只合并当前回执码下可识别的足迹。旧提示中的 30 天不构成可恢复期限或自动删除规则。
- 公开投稿先待审，获准才展示。私密反馈单独收件。分别复核送达确认、重试去重、查看进度、公开及撤回。确认失败时不要显示成功。

### 这次在本机核对了什么

12 月 24 日，公开模板构建通过。274 项自动化测试及分组运行的 20 个浏览器脚本均已通过。浏览器使用本机样本，投稿与云端接口使用模拟回应。两种语言、三种宽度下，八条文字节目均能在页面载入后断网展开和切换语言，未请求音频。

模拟 4 Mbps、150 毫秒延迟，手机和桌面各冷启动三次，六次都只取了一份封面。按模板的图片缓存规则测得首屏响应正文中位数分别为 540,024 和 551,034 字节。若强制全部禁存，同一张封面会再次请求，复刻时请保留图片缓存设置。

这些是公开分支的交接范围。原作的部署记录和本轮改动分别验收。尚待核对实际地区和设备的影音播放、外部音频替换及字幕听校、素材再发布许可、独立复刻、长期用量和备份恢复。扩展未启用的功能暂缓。

## English overview

The original artwork uses Workers and D1, local-first batched sync and an owner intake panel at `/review#manage`. Shared viewing is dormant. This template keeps the static reader and an optional private Blob backend. Set up your own project before enabling cloud functions. The template has separate submission and feedback views, with shared viewing off by default on both client and server.

This branch separates openings from confirmed playback, clarifies local backups and five-format personal exports, and revisits submission delivery and review. A repository change does not deploy the original site. Verify the exact revision, devices, networks, rights, capacity and recovery before making any release claim.

Eight recordings ship in this branch, and 21 streams depend on their publishers. The other eight cards offer bilingual summaries after page load. Five CCTV editions and the Blaklash interview include a copyable title. The older SBS cat episode and Radio Nuevo Mundo entry retain their sources and text. The two replacement recordings and animal artwork from the original are outside this package. The reader offers no audio download action.

The receipt panel keeps copying visible and groups recovery and backup actions. The build checks 21 individually cached URLs against their digests. Change the URL when replacing a file.

The 24 December local build passed 274 automated tests and 20 browser scripts run in groups with local fixtures. Six cold visits across mobile and desktop each fetched the cover once with the configured image headers. Forcing every response to use no-store caused a second cover request. Test the headers again on your own host.

The inventory lists 294 traces, including 207 placeholder excerpts, 56 images, 22 events and 37 sound entries. Check [the catalogue](../materials/catalog.json) for local files and external sources. A configured player cannot establish regional availability. Check the artist’s permission to republish the original separately from third-party licences.

## 按需查阅 / Reference

[History](HISTORY_建构历程_阶段整理_2026-09-15.md) · [Design](DESIGN_总体设计与可复用需求_2026-09-15.md) · [Verification](VERIFICATION_交接核验_2026-09-15.md) · [Architecture](../public/project-materials/architecture.md) · [Visual references](../public/project-materials/art-direction-references.md) · [Changelog](../public/project-materials/changelog.md) · [Maintenance](../MAINTENANCE.md) · [Operations](operations.md) · [Release review](release-review.md) · [Private backup](private-backup.md)
