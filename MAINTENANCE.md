# 300 条痕迹 · 维护指南

[日常维护与故障处理](docs/operations.md) · [图片预处理](scripts/prepare-images.mjs) · [本地冷启动测速](scripts/measure-reader.mjs)

[离线阅读、网络分发及发布检查](docs/operations.md#离线阅读和重新联网) · [独立加密备份与恢复演练](docs/private-backup.md)

[发布复核与故障演练](docs/release-review.md)

## 日常入口

在含有 `package.json` 的目录中操作。使用 Node.js 24.x。前两个命令可直接运行，默认只读，不访问远端。

| 要做的事 | 运行命令 |
| --- | --- |
| 看七天素材数、出处缺项和视频空位 | `node scripts/maintain.mjs` |
| 单独看主片和两支彩蛋的地址 | `node scripts/videos.mjs` |
| 修改后更新清单中的统计与视频字段 | `node scripts/maintain.mjs --refresh` |
| 核对清单与代码，发现不一致时报错 | `node scripts/maintain.mjs --check` |
| 在本机试改页面 | 首次安装用 `npm ci`，然后 `npm run dev` |
| 发布前验证内容、编译、交互、离线、视觉、无障碍和性能 | `npm run test:release` |

`--refresh` 只合并可计算的字段。挑选公开文件、复核来源和许可、维护 `publicAssetFiles` 仍需逐项处理。统计可播放数量时检查链接配置，外站的实际可用性需要另测。更改后审阅差异，避免把无关资料放进 `public/`。

## 回执、补充进度和投稿

读者只需保存一个回执码。旧阅读凭证继续有效。同一浏览器会自动沿用该码。换设备时在「回执码」输入原码，可取回已同步的足迹，并继续查看本人投稿、观影记录的审核进度和新反馈的处理进度。码能访问个人记录，应当私下保管。联系邮箱为 [sooongather@outlook.com](mailto:sooongather@outlook.com)，请勿通过邮件索要或发送回执码。

- 在「查进度 · 补充反馈」按时间选择来信。既有旧信需要在原浏览器仍有验证信息时选择「关联到回执码」，再到另一台设备查询。旧短号无法单独授权查询。若原设备已经清空，请勿按短号、姓名、星级或时间猜测来信归属。
- 新反馈确认后，服务器在足迹记录中保留最近 20 封信的编号和送达时间。信件正文与联系方式留在私密来信中。列表和进度按需加载。检验重试时，检查同一份投稿或反馈只落一条，换码后不得显示上一位读者的记录。
- 回退代码前，先确认旧服务能保留进度中的来信索引。旧服务可能在同步足迹时清除新增字段。优先继续使用兼容索引的服务端，隔离测试同步、反馈、补充和换码后再切换。
- 在 `/review#feedback` 手动标记已读或已处理。补充留言使原信回到未读，管理员能按短号和内容检索。进度按需查询，不自动发邮件。每封可追补 50 条，每条不超过 1,600 字符。
- 「投稿 → 查看投稿进度」只展示最近 5 条。个人下载复用同一凭证索引，最多指向 500 条投稿。常规下载按编号取回、再核对归属，不做全站列表查询。更早的投稿若未建立索引，可在下载时选择「补查早期投稿」。此项会按四个历史目录分页读取，小批处理，仅保留本人最近 500 条。跨格式下载在同一凭证和选项下复用成功响应 60 秒。新增投稿会刷新缓存。
- 五种个人下载按凭证合并阅读记录、本人投稿、当前浏览器的指令和参与摘要。活动按类型、内容和状态合并次数、首末时间。浏览器最多保留 768 组，序列化长度不超过 245,760 个字符。清除浏览器数据会丢失仅存本机的内容。反馈和观影房只保留动作摘要。禁止带出信件、观影房聊天、私人地址或跟进密钥。
- 作品来源为知乎「以斯帖的晨祷」，邮箱随作品署名出现在文件末尾。独立 JSON 足迹备份仅用于还原阅读进度。导入任何格式均不认领投稿、指令、来信或原回执码。
- 观影房入房及发言时更新，其他时间手动刷新。请在隔离存储中运行 `npm run test:release`，另跑 `node tests/mailbox-browser.mjs dist` 和 `node tests/secondary-browser.mjs`。生产环境只读验证，不使用真实来信做测试。

## 两种工作副本

[GitHub 模板](https://github.com/Anonymity00999/300-traces-template)与正式站共享阅读器、数据结构、公开素材及主要接口。模板默认请求部署者自己的同源 API，不带原站存储配置。只读展示可直接使用静态构建。跨设备进度、投稿、审核和反馈需要独立的服务端与存储。完整维护包另含原站配置和内部资料，保存在私有工作区。

修改前记下上一个可用版本的 `releaseId`，保留对应源码、锁文件、构建产物和部署入口。每次只处理一组相关改动。改源文件后重新构建，直接修改 `dist/` 会在下次构建时丢失。

## 换主片或两个彩蛋的链接

运行 `node scripts/videos.mjs` 查看现有入口。先在未登录的浏览器里确认每个视频的片名、版本和可见性。使用正式视频页地址，去掉分享跟踪参数。若三个入口共用一个 BV 号，只保留分集参数，例如主片用 `?p=1`，彩蛋按实际顺序用 `?p=2` 和 `?p=3`。平台分集列表可能让观众绕过网站的刮画选择。

| 选项 | 对应入口 | 配置位置 |
| --- | --- | --- |
| `--main` | 正式主片的哔哩哔哩视频页 | [film-entrance.ts](app/data/film-entrance.ts) 的 `MAIN_BILIBILI_URL` |
| `--vimeo` | 同一主片的 Vimeo 视频页 | 同文件的 `MAIN_VIMEO_URL` |
| `--one` | 彩蛋一《蓝调时刻纯享》 | [scratch-films.ts](app/data/scratch-films.ts) 的 `film-one` |
| `--two` | 彩蛋二《在海边哼歌》 | 同文件的 `film-two` |
| `--one-vimeo` | 彩蛋一的 Vimeo 视频页 | `film-one.vimeoUrl` |
| `--two-vimeo` | 彩蛋二的 Vimeo 视频页 | `film-two.vimeoUrl` |

彩蛋揭晓后，中文优先使用哔哩哔哩，英文优先使用 Vimeo。两边都配置后可切换平台，足迹导出按界面语言选取首选链接。Vimeo 地址留空时继续使用原分集。仅接受数字编号的公开地址，先核对时长和实际播放，再更新链接。

摘录英译保存在 [excerpt-translations.ts](app/data/excerpt-translations.ts)，用原帖的 `sourceId` 对应中文。若换了摘录正文，也要复核译文。没有正文的「想法」不补译。保留中文原文时显式填 `null`，避免浏览器覆盖。

只传需要改的选项。把下例引号中的文字换成实际地址，先预览。核对无误后去掉 `--dry-run` 再运行一次，随后重新列出入口并核对文件差异。没有正式链接的入口保持空白。彩蛋 ID 关联已有阅读记录，避免互换或改名。

```sh
node scripts/videos.mjs --main '主片哔哩哔哩地址' --dry-run
node scripts/videos.mjs --one '彩蛋一地址' --two '彩蛋二地址' --dry-run
node scripts/videos.mjs --vimeo '主片 Vimeo 地址' --dry-run
```

修改视频后运行 `node scripts/maintain.mjs --refresh`。脚本只写本地配置，每个文件单独替换。发生中断时先重新查看全部入口。工具不上传视频或发布网站。

首次打开时显示中文，只有访客手动选过英文才沿用英文。直达中文引文不会改写已保存的语言。

主片中文默认哔哩哔哩，英文默认 Vimeo。两个地址均配置后，按钮显示另一个可切换的平台。在封面切换不预加载，开始播放或加载失败后切换直接换用另一播放器。平台之间不转移进度。穿梭和主片足迹导出跟随当前选择。切换语言回到该语言的默认平台与封面。两条线路的“播放影像”都在站内加载官方播放器，只有“穿梭”在新标签页打开原页。B 站播放器只在点击后加载，使用平台自己的播放和全屏控件。

两张彩蛋揭晓后都可以切换平台，观看按钮在新标签页打开所选影片。换片后分别核对第 2、3 集与各自的 Vimeo 编号，用旧凭证复查揭晓状态、还原和导出。

手机复查时，先播放，再点“跳至阅读”，然后滑回页面顶部，检查日期和菜单都能完整显示。此时 B 站播放器应收起，Vimeo 应暂停。Vimeo 全屏播放时暂停仍留在全屏，播放结束后恢复页面滚动和键盘焦点。B 站原生全屏由播放器管理。

维护 B 站主片时，先核对分集标题、时长和 CID。将核验后的 BV 号、分集序号和 CID 一起填入 [VERIFIED_BILIBILI_PART](app/data/film-entrance.ts)。更换 BV 号或分集时若未更新这项，程序自动按链接中的分集序号选择，避免沿用旧 CID。同一 BV 号和分集替换内容后须重新核对 CID。检查首屏无预加载、播放后网址不变、换语言时旧播放器和描述音轨停止及穿梭目标正确。若剪辑或时长变化，连同 [播放器](app/film-player.tsx)、[同步逻辑](app/film-logic.ts)、[描述时间轴](app/data/film-description.ts)、[字幕与文字稿](public/accessibility/transcripts/) 和 [双语描述音轨](public/accessibility/film-description/) 一起更新，核对片头、拖动后和片尾是否同步。

## 彩蛋还原

选中任意一面后，“还原”回到最初的两张卡。刮到一半还原只会重建刮画。揭晓后还原时，凭证记录上次还原的时间，保留读过的内容。刷新或换设备取回同一凭证时，只显示还原后揭晓的那一张。未操作还原的旧凭证仍显示之前的选择。

- [卡片交互](app/scratch-film.tsx) 和 [揭晓记录](app/data/scratch-films.ts) 分开维护。两张卡都看过时，导出中分别保留两段影片，重复看不重复计数。
- [足迹同步](server/progress-service.ts) 合并同一凭证下最新的还原时间。测试时检查旧设备回写、刷新、重复还原和重新选择。

## 中文结尾引文

中文版在刮画彩蛋与页脚之间保留落日细线、按语义分行的引文与末句暖光。英文版保留原致意。中文直达地址为 /#love-passage，打开它不覆盖读者的语言偏好。

- [引文正文](app/trace-archive.tsx) 由 ClosingPassage 展示。保持作者原文和标点，不显示章节标注。
- 在 [排版样式](app/held-water.css) 中搜索 .love-passage。核对窄屏、大字号和减少动态设置下的断行与静态末句。
- [浏览器测试](tests/view-browser.mjs) 核对完整正文、装饰、末句、无章节行及语言切换。

## 首页海面封面

两种尺寸取自主片同一帧，时间码为 `00:01:19:20`（30 帧/秒，从第 0 帧计）。[桌面图](public/media/ocean-walk-4k.webp) 使用完整 3840 × 2160 帧。[手机图](public/media/ocean-walk-mobile.webp) 自横坐标 50 起保留 2080 × 2160 像素。两者都用 WebP 编码。旧版空海面和分享封面另行保留。

在 [封面样式](app/styles/film-and-photographs.css) 调整取景。580 像素及以下使用手机图，左侧对齐。换图后核对窄屏、宽屏和横屏，保留最左侧刚入画的身影与下沿控件。文件名变化时同步更新素材清单与封面测试。

## 修改中英文文字

- 常用界面文字在 [page-copy.ts](app/page-copy.ts)。找不到时按原句搜索 `app/`。若刷新后又出现旧文案，查 `editableKeys`、[公开快照](app/data/public-snapshot.json) 的 `settings` 和 [设置加载逻辑](app/use-archive-data.ts) 中的 `/api/site-settings`。
- 先看 [文案约定](AGENTS.md)。同步处理两种语言、按钮的读屏名称和删除后遗留的空容器。保留原话、专名、出处及有意的语言差异。维护说明留在文档中。
- 痕迹正文在 `app/data/trace-data-0.json` 至 `trace-data-2.json`，英文标题见 [title-translations.ts](app/data/title-translations.ts)。更正原记录时保留 `sourceId`，避免断开阅读记录。按实有条目维护，不为凑满 300 条补写缺失内容。

## 维护七天的图像、声音和版权

按 [日期配置](app/data/archive-config.ts) 逐日核对 2026 年 3 月 16 日至 22 日。每项用唯一且稳定的 `id`，填写展示日期 `date`、原始日期 `sourceDate`、日期依据 `dateBasis`、来源名称和原始页面 `sourceUrl`。

**同日新闻**　修改 [新闻清单](app/data/period-events.ts) 时，逐条核实事件当地日期、原始报道和中英文细节。回顾报道按发生日排列，观测结果标明公布日，预告只写已公布的安排。运行 `node scripts/maintain.mjs` 看每日来源标注和重复次数。同一通讯社被不同网站转载仍算同一出处。

更换题材要用新编号。把撤下条目的原编号、中英文标题和来源保留在 [旧闻导出清单](app/data/retired-events.ts)，这样旧足迹可导出，新内容不会继承已读状态。同一事件的勘误仍用原编号。检查 [英文来源名](app/reader-labels.ts)，在两种语言下打开七个日期，复核新旧足迹和五种文件格式。

**图像**　新增条目放在 [period-image-additions.json](app/data/period-image-additions.json)，获准使用的文件放在 `public/period-images/`。旧条目也可能在 [period-images.ts](app/data/period-images.ts)。分清拍摄、事件发生、事件开始和发布日期。填写中英文图注、替代文字及署名。若英文未更新，检查 `PERIOD_IMAGE_ENGLISH` 的同名 ID 和来源译名表。

**声音**　在 [period-audio.ts](app/data/period-audio.ts) 填写出版或播出日期、双语标题和简介。在 [media-alternatives.ts](app/data/media-alternatives.ts) 用同一 ID 和来源地址填写可访问内容，如实区分节目简介、预告、逐字稿和声音描述。

- 声音卡片标题上方只显示已知时长。文字稿和提要不另列发布机构，保留节目原话、原始字幕和下载文件的署名。未配置文字时省略页脚和它的留白。“项目材料”只显示 GitHub 模板入口。构建时根据[录音目录](app/data/period-audio.ts)生成独立的双语署名文件 `/project-materials/audio-licences.txt`。
- 仅确认来源页时保留穿梭链接，省略播放和下载字段。
- 使用发布方音频流时填写 `publisherStream.url` 与 `evidenceUrl`，按 [媒体校验](app/media.ts) 核对域名和实际播放来源。
- 许可允许本地提供的文件放入 `public/period-audio/`，按许可范围设置 `playbackUrl` 和 `downloadUrl`。核对作者、许可名称、许可链接和双语改动说明，并核对[生成规则](build/audio-licences.ts)及生成的许可文件。

素材核对后才设为 `approved`。`candidate` 只影响列表展示，`public/` 文件仍可能直接访问，前端数据也可能随构建分发。未获授权的素材、授权凭证、密钥和参与者私密资料留在公开包之外。

### 声音加载与缓冲

节目和环境声共用 [播放状态](app/use-period-playback.ts)。点击后显示「加载中…」，收到实际播放信号后撤下。播放中等待数据或跳到新位置时显示「缓冲中…」。等待时允许取消或暂停，连续等待 30 秒会显示重试。切换节目时清除上一段的计时器和待执行的跳转。

修改播放控件后，运行 `node tests/sound-browser.mjs`。测试会延迟音频响应，检查节目卡、续播条和环境声的反馈，再检查取消、切换、重试和字幕。检查手机窄屏时同时打开字幕，确认按钮不会遮挡文字。减少动态时保留提示文字，停用旋转。

### 跟随页面的同步字幕

播放有时间轴的音频并开启字幕后，滚动离开节目时，字幕会移到视口下沿。滚回原处或点「回到节目」可恢复行内显示。在 CC 菜单选「关闭字幕」可继续听音频。切换日期时由续播条接手，暂停、结束或停止都会收起浮层。

[字幕组件](app/media-accessibility.tsx) 观察原位容器，用同一个播放时间与语言选择显示字幕。[样式](app/accessibility.css) 为页尾保留空间，长字幕可以在面板内滚动。修改后运行 `node tests/sound-browser.mjs`，在手机上复核上下滚动、语言切换、弹窗与页尾。

### 新增中英音频字幕

[声音区](app/period-sound.tsx)共用一个 CC 菜单。播放前在日期下方选择「中英双语」「中文」「English」或「关闭字幕」。播放后菜单随当前节目走，播放时钟由同一个音频元素提供。开关和选语言不会重启播放，也不会新增阅读记录。普通模式初始关闭，启用无障碍模式时沿用本次访问的字幕设置。

1. 在[声音条目](app/data/period-audio.ts)确认节目日期、标题、原始播放地址和文字发表权限。外部节目以实际播放的那一版录音为准。来源更新、片头广告或时长改变时，先对照开头、中段、末尾，再调整时间。
2. 新的外部节目在[声音替代文本](app/data/media-alternatives.ts)的 `broadcastCaptions` 中登记稳定 ID。在 `public/accessibility/transcripts/` 配套放置 `<id>.zh.srt` 和 `<id>.en.srt`。两份从序号 1 开始，用 UTF-8、相同的毫秒边界、不重叠的时段。节目提要单独保留。机器辅助字幕要核听人名、数字、否定词、转场、片头片尾和长空白，不得将节目简介当作字幕。
3. 有授权的全文和时间稿可像五期 HPR 一样登记两种语言的 `localizedAssets`，保留 TXT 和 SRT。英文 HPR 字幕沿用原始文件名。发音与纯音乐使用按实际声音编写的 `audioCues`，起止时间单位为秒。在生成的署名文件中核对作者与改动说明。
4. 在 `materials/catalog.json` 的 `publicAssetFiles` 登记新增文件。执行 `node scripts/maintain.mjs --refresh`、`npm run release:check` 和 `npm run test:browser`。确认所有可播放项目均有中英时间轴。单独抽测慢网、单侧失效后的重试、拖动、切日、滚动、关闭和键盘选择。检查正式站的 SRT 响应与本地字节一致。
5. 只发布获准的同步字幕。音频由原发布者提供，原音、工作转写、模型、授权材料及未完成稿不得放进 `public/` 或公开仓库。当前发布记录不向复用者授予第三方作品的再许可。

## 前后端各改哪里

| 需求 | 主要入口 | 改后检查 |
| --- | --- | --- |
| 版式、首屏、导航 | [全局样式](app/globals.css)、[样式模块](app/styles/)、[首屏](app/film-player.tsx)、[导航](app/reader-header.tsx) | 中英文、触屏、放大字号和键盘焦点 |
| 阅读与跨设备进度 | [本机记录](app/use-reading-progress.ts)、[合并服务](server/progress-service.ts)、[进度接口](api/progress.ts) | 两台设备并发、断网重试、空响应和旧版本导入 |
| 个人导出 | [导出逻辑](app/reader-export.ts)、[数据结构](app/participant-data.ts) | 读者自选 TXT、HTML、CSV、Markdown 或 JSON，每次只下载一个文件。五种格式共用同一份过滤后的记录。JSON 保留稳定 ID 和四个顶层字段。用虚构凭证测试本机回退和跨凭证隔离 |
| 投稿与审核 | [观众表单](app/contributions.tsx)、[审核页](app/contribution-review.tsx)、[路由](vercel.json) | 只在独立测试环境验证投稿、审批、撤回与权限 |
| 版本与回退 | [构建清单](build/release-files.ts)、[版本核验](scripts/verify-release.mjs) | 文件、记录总数、数据摘要、线上入口与上版部署 |

### 部署与数据

1. Vercel 使用仓库根目录的 `vercel.json`，构建命令为 `npm run build:vercel`，输出到 `dist`。本机 `npm run start` 只提供静态预览。
2. 自行部署时配置自己的私有 Blob。只在服务端设置 `BLOB_READ_WRITE_TOKEN` 与独立的 `ARCHIVE_ADMIN_KEY`。不将值写入 Git、浏览器变量或日志。公开入口可设置 `VITE_PUBLIC_ARCHIVE_URL`。同源部署让 `VITE_ARCHIVE_API_BASE` 保持空白。模板的分享图使用站内路径，正式对外分享前为两个 HTML 入口核对完整的封面网址。
3. 正式发布后用无登录窗口复核首页、`/instruction-library`、`/watch-room`、`/review` 和 `/api/health`。管理页面可打开与具有审批权限是两件事。线上只读检查不能证明已完成真实写入。
4. 阅读足迹分为浏览器本机记录和云端同步记录。云端足迹自最后一次同步起预计保留 30 天，之后可能仍能找回，但无法保证。建议尽早[备份和导入足迹](docs/operations.md#套餐与保留期限)。中英文文案在 [progressScope](app/page-copy.ts) 同步维护。换机时，回执码只能取回已同步的部分。没有自动删除任务。启用清理前，先确定有效同步、历史记录、备份和旧设备重连的处理方式，再验证边界日期与恢复。

## 本地验收与回退

使用 Node.js 24.x、npm 和 Google Chrome。新副本或依赖变更后先运行 `npm ci`。用 `npm run dev` 预览改动，再执行以下命令。

```sh
npm run test:release
npm run start
```

`test:release` 依次检查内容、类型和单元测试，构建并核对版本，再跑本地浏览器与冷启动性能测试。`start` 预览构建结果。清点素材时区分候选和已展示数量，核对 [素材清单](materials/catalog.json)。遇到数量或链接断言失败，先核实来源及预期变动，保留有效校验。

- 用手机和桌面宽度切换语言，检查七日图片、出处和声音。试播、暂停、跨日和播放主片，确认音轨不会重叠。
- 用虚构凭证依次揭晓两张卡，中途还原一次。检查刮开 42% 后揭晓、旋转屏幕不丢进度、键盘直接揭晓和刷新后仍保留选择。
- 用键盘打开工具菜单及弹窗，关闭后检查焦点。验证阅读记录和导出时只用虚构数据。静态预览和模拟接口无法验证真实外站播放、跨设备同步或线上存储。

发布获准后，对照 `dist/version.json` 与站点 `/version.json` 的 `releaseId` 和 `sourceHash`。若托管平台构建产生不同版本号，逐项比对上传源文件、线上 `sourceFiles` 和 `datasetHash`，记录差异后再判定。复查首屏、主片、彩蛋和阅读入口。发现阻断问题时，由有权限的维护者切回上一个已验收的部署，再核对版本和上述功能。代码回退时保留期间新增的阅读、参与和反馈数据，数据恢复另行评估。

## 提交公开模板

先审阅拟公开的源代码和素材，排除私有部署绑定、原片、后台文档、密钥和参与记录。历史文档记录当时的设计。当前验收以本指南和自动化测试为准。`functions/` 和 `worker/` 是历史兼容实现，常规 Vercel 发布不部署这两处。

`npm run test:release` 通过后，逐项暂存已复核的改动，执行下列检查。校验清单按 Git 暂存区生成。每次重新暂存文件后需重新生成。命令只在本地操作，不提交、不推送、不发布。

```sh
git diff --cached --stat
node scripts/checksums.mjs --write
git add checksums.sha256
node scripts/checksums.mjs
```

更新 GitHub 只代表仓库同步。正式站发布单独核对部署目标和域名。
