# 300 条痕迹 · AI 技术维护参考

> **2026-12-24 更新｜AI 技术记录，仅经初步人工审阅。** 本文件仅供维护者的 AI 核对源码后按任务使用，不是经过完整验证的手动新手教程。 先读 [最新交接](docs/current-status.md) 与 [一页上手](docs/quick-start.md)。原作使用 Workers 与 D1。本仓库保留可选的私有 Blob 后端。复用时独立配置服务，核对素材许可。

[让 AI 帮你搭建](docs/quick-start.md)　·　[改完怎么检查](#本地验收与回退)　·　[网站出问题了](docs/operations.md#先判断哪里出了问题)

## 更换声音或图片

先核对来源和许可。对照 [21 个缓存网址的内容摘要](build/media-versions.json) 和 [缓存设置](vercel.json)。替换文件要用新网址，修改节目或图片引用，并为新网址补上摘要。保留原摘要，防止旧网址日后误用。外部节目撤下时保留原编号和来源，按实际情况移除播放器、备用入口和同步字幕登记。

用 `node scripts/maintain.mjs --refresh` 更新统计，逐项核对素材目录中的来源、备用链接和复刻清单。运行浏览器测试时分别检查手动同步和合并写入，重开页面本身不应产生额外上传。

## 日常入口

下面各项可以单独做。命令都在有 `package.json` 的文件夹里运行。预览窗口正开着时，可以在同一文件夹另开一个终端。

| 我想做什么 | 从这里开始 |
| --- | --- |
| 看懂按钮背后的几行代码 | [跟着一次点击走](#从一次点击读懂代码) |
| 改一句话或一张卡片 | [改中英文](#修改中英文文字) |
| 换视频、封面或声音 | [主片和彩蛋](#换主片或两个彩蛋的链接) · [封面](#首页海面封面) · [七天素材](#维护七天的图像声音和版权) |
| 给自己的网站收信 | [发布与存储](#部署与数据) · [打开收件箱](docs/operations.md#怎样查看来信) |
| 读者想找回记录 | [使用回执码](#回执补充进度和投稿) · [从文件导入](docs/operations.md#套餐与保留期限) |

## 从一次点击读懂代码

点一下「遇见一条未读痕迹」。新卡片出现之前，程序做了三件事。

1. **接住点击。** 打开 [encounter-section.tsx](app/encounter-section.tsx)，搜 `draw-button`。按钮调用 `draw()`。
2. **挑一张卡。** 在 [reading-logic.ts](app/reading-logic.ts) 搜 `traceCandidates`。它按类型筛选，优先选未读、这次还没见过的条目。`nextTraceId` 决定接下来显示哪一张。
3. **换掉眼前的卡。** 回到第一个文件，搜 `setCurrentId`。编号变了，标题、摘录和「穿梭」链接就随之更新。换卡本身不会把文章标成已读。

想看整页怎样组装，从 [src/main.tsx](src/main.tsx) 进入 [trace-archive.tsx](app/trace-archive.tsx)。[三份数据文件在这里汇合](app/data/traces.ts)。

## 修改中英文文字

1. 在 [app/page-copy.ts](app/page-copy.ts) 搜页面上的原句。找不到就把搜索范围扩大到整个 `app` 文件夹。
2. 记下引号前的字段名，找到另一种语言的同名字段。只改引号里的文字，保留标点和字段名。
3. 保存，回到页面切换「EN」和「中文」。刷新后若又变回去，查看[公开设置](app/data/public-snapshot.json)和[设置读取逻辑](app/use-archive-data.ts)。
4. 更改档案来历、引文或其他原作文字时，对照[原文检查](tests/rendered-html.test.mjs)。确认新内容后再更新相应预期。

改卡片用 [第一份](app/data/trace-data-0.json)、[第二份](app/data/trace-data-1.json) 或 [第三份](app/data/trace-data-2.json)。勘误保留 `sourceId`，再核对[英文标题](app/data/title-translations.ts)和[英文摘录](app/data/excerpt-translations.ts)。没有摘录的条目保留原帖链接。

## 换主片或两个彩蛋的链接

1. 运行 `node scripts/videos.mjs`，记下原地址。
2. 选下表中的一个选项。把示例里的网址换成你的视频页地址，先保留 `--dry-run` 预览结果。

   ```sh
   node scripts/videos.mjs --main "https://www.bilibili.com/video/BV1zJCyzJErx/?p=1" --dry-run
   ```

3. 核对片名和分集。确认后删掉命令末尾的 `--dry-run`，再运行一次。脚本只改本机链接，影片仍放在播放平台。
4. 运行 `node scripts/maintain.mjs --refresh`，再用 `node scripts/videos.mjs` 查看更新后的地址。
5. 在中英文页面都试播，切换平台，再试「穿梭」。换了剪辑时，按[分集和时间轴说明](docs/reference.md#切换平台和全屏播放)核对字幕与描述音轨。

| 影片 | 哔哩哔哩 | Vimeo |
| --- | --- | --- |
| [主片](app/data/film-entrance.ts) | `--main` | `--vimeo` |
| [蓝调时刻纯享](app/data/scratch-films.ts) | `--one` | `--one-vimeo` |
| [在海边哼歌](app/data/scratch-films.ts) | `--two` | `--two-vimeo` |

B 站地址只保留需要的分集参数，如 `?p=2`。Vimeo 地址用 `https://vimeo.com/` 加数字编号。示例沿用当前主片，原样试跑不会换片。

### 复核影音标记

同一素材重复打开时，已打开条数不重复增加。另查 Vimeo 主片和原生音频能否回报完整播放区间及自然结束。跳到片尾、切换播放器、播放中断和只打开旧记录时都不能误报看完或听完。哔哩哔哩没有自动看完判定。参见[发布复核](docs/release-review.md)。

## 首页海面封面

1. 准备[桌面图](public/media/ocean-walk-4k.webp)和[手机图](public/media/ocean-walk-mobile.webp)，备份原图后，沿用这两个原图文件名。
2. 确认电脑已安装 `ffprobe` 和 `cwebp`。运行 `node scripts/prepare-images.mjs` 生成各尺寸图片并更新图片清单。首次看网站可以跳过这些工具。
3. 在 [materials/catalog.json](materials/catalog.json) 的 `publicAssetFiles` 登记新增文件，核对[原图与预览图](docs/operations.md#维护图片和测量速度)。在窄屏、横屏和电脑各看一次，确认画面主体和下方按钮都能看清。

## 维护七天的图像、声音和版权

1. 运行 `node scripts/maintain.mjs`，先找要改的日期。
2. 打开对应的[新闻](app/data/period-events.ts)、[照片](app/data/period-image-additions.json)或[声音](app/data/period-audio.ts)。对照相邻一项填写日期、来源和两种语言。新素材用新编号，勘误沿用原编号。
3. 核对署名和使用许可，再放入公开目录。按[素材说明](docs/reference.md#维护七天的图像声音和版权)登记新文件。运行 `node scripts/maintain.mjs --refresh` 更新统计，再运行 `node scripts/maintain.mjs --check`，确认清单与数据一致。

### 新增中英音频字幕

[先对照录音制作两条时间轴](docs/reference.md#新增中英音频字幕)，再开 CC，切换中文、英文和双语。拖到中段，向下滑一屏，检查[字幕跟随](docs/reference.md#跟随页面的同步字幕)和[缓冲提示](docs/reference.md#声音加载与缓冲)。

## 回执、补充进度和投稿

1. 读者换设备时，在「回执码」输入原码，点「接回我的记录」。仅能取回已同步的部分。
2. 查来信点「查进度 · 补充反馈」，多封信按时间选。符合完整验证条件的较新旧信在原浏览器查看进度时自动关联；更早记录留在本机。
3. 查投稿或观影记录点「查看投稿进度」。管理员按[收件步骤](docs/operations.md#怎样查看来信)操作。无需向读者索要回执码。

读者可在页面打开后先下载本机足迹，无需等待同步。云端保存期限尚未确定。个人导出含回执码，专用 JSON 足迹备份不含回执码。[保存范围与历史记录](docs/reference.md#回执补充进度和投稿) · [独立备份与恢复](docs/private-backup.md)

## 部署与数据

如果只在电脑上看或改页面，可以停在这里。想发给别人一个独立网址，再继续。

1. **检查准备发布的内容。** 按[本地验收](#本地验收与回退)跑完检查。核对图片、原文和影音的使用范围。如果要改成自己的作品，先替换[联系邮箱和署名](app/project-contact.ts)。
2. **建自己的项目。** 直接用[原版模板创建 Vercel 项目](https://vercel.com/new/clone?repository-url=https://github.com/Anonymity00999/300-traces-template)。如果你改过下载的文件，先把修改保存到自己的仓库，再[导入自己的仓库](https://vercel.com/new)。模板链接不会读取你电脑上的修改。
3. **打开生成的网址。** [vercel.json](vercel.json) 已指定构建命令 `npm run build:vercel` 和输出目录 `dist`。看到海面后试换一张卡。只做阅读展示可在这里停下。
4. **如需沿用当前模板的旧动态实现，才连接[私有 Blob 存储](https://vercel.com/docs/vercel-blob/private-storage)。** 静态阅读无需 Blob，配置前确认额度。 在自己的项目里确认访问类型为 Private，并有服务端变量 `BLOB_READ_WRITE_TOKEN`。
5. **在项目的[环境变量](https://vercel.com/docs/environment-variables/managing-environment-variables)里设置审核钥匙。** 为 `ARCHIVE_ADMIN_KEY` 生成一串独立的随机值，私下保存。两个密钥都留在服务端。同域部署时，`VITE_ARCHIVE_API_BASE` 留空。保存后重新部署。
6. **验证收到来信。** 用隔离的测试环境送出一条虚构反馈，等页面显示「已收到反馈」。到[收件箱](docs/operations.md#怎样查看来信)找到同一条，再用另一浏览器恢复回执码，核对处理状态。

分享前可把 `VITE_PUBLIC_ARCHIVE_URL` 设为自己的公开网址并重新部署。检查现场二维码、分享封面和[联系信息](app/project-contact.ts)是否指向你的项目。别把服务端密钥、私人来信、读者回执或个人导出文件提交到仓库。

## 启动时遇到问题

| 你看到了什么 | 先试这一步 |
| --- | --- |
| 找不到 `node` 或 `npm` | 装好 Node.js 24.x 后重新打开终端。运行 `node -v` 应看到 `v24.` 开头的版本号，`npm -v` 应显示版本号。 |
| 找不到 `package.json` 或锁文件 | 确认已经解压，并进入同时包含 `package.json` 和 `package-lock.json` 的文件夹。 |
| 双击 `index.html` 后页面空白 | 运行 `npm run dev`，打开终端里 `Local` 旁的网址。端口可能和上次不同。 |
| 终端一直没有回到输入提示符 | 如果已出现 `Local`，说明网站正在运行。保留窗口，去浏览器看页面。 |
| 本地页面能看，但足迹没同步 | 本地预览只启动网页。跨设备同步和收件还需[配置服务端](#部署与数据)。 |

## 本地验收与回退

1. 结束开发预览，运行 `npm run release:check`。在原版模板里，294 条记录与目标 300 条的差异会触发提醒。看命令是否正常结束，并确认最后出现 `Verified release` 和 `Static build contents`。
2. 只想看构建结果，运行 `npm run start`，打开终端显示的网址。改过源文件就先重新构建。不要直接修改 `dist` 里的副本。
3. 正式发布前，安装 Google Chrome，运行 `npm run test:release`。它会重新构建，并检查交互、离线阅读、版面、无障碍和速度。另用 `npm audit` 复核依赖告警，按[发布清单](docs/release-review.md)处理未通过项。
4. 保存上个可用版本和对应部署地址。线上出错时先保护读者数据，再按[回退步骤](docs/operations.md#回退和恢复)处理。

## 提交公开模板

这一步只给用 Git 维护仓库的人。下载 ZIP 做本地试验可以跳过。逐项暂存准备公开的文件，确认不含私人数据，再按顺序运行。

```sh
git diff --cached --stat
node scripts/checksums.mjs --write
git add checksums.sha256
node scripts/checksums.mjs
```

检查通过后再提交。提交后核对远端分支、提交编号和清单。若另有部署，再核对目标网址的版本。

## 前后端各改哪里

[代码文件对照表](docs/reference.md#前后端各改哪里) · [彩蛋还原](docs/reference.md#彩蛋还原) · [中英文结尾](docs/reference.md#中文结尾引文) · [原版的取景](docs/reference.md#首页海面封面) · [两种工作副本](docs/reference.md#两种工作副本)

## 长期运行与自主接管

先完成本地作品，再按实际交互配置服务。原作使用 Workers 与 D1，本模板没有打包该服务。检查实际流量、传输、函数、存储操作和多年增长，另测活动高峰与故障恢复。

在自己的部署上核对 `/review#contributions` 和 `/review#feedback`。原作另有 `/review#manage`，可以暂停和恢复新投稿与反馈。原作观影房休眠，本模板默认在前后端关闭。账户及独立备份由部署者保管。
