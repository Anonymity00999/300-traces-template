# 发布复核｜沿着读者会走的路

> **2026-12-28 更新｜AI 整理。** 发布门槛结合 [最新交接](current-status.md)，历史测试不算本次通过。

[只想在电脑上看网站？从这里开始。](../README.md) 如果准备把新版本发给读者，按下面的顺序检查。每次记下版本、出问题的步骤和复测结果。

## 12 月 28 日 · 本分支复测 / Review branch

**本次本机结果** · 下列两组命令通过。用 Chromium 159、WebKit 26.4 和 Firefox 153 分别试了中英文、点击、触摸模拟和键盘。每个引擎都通过 36 次关闭后返回和 6 次主动跳读。按 4 Mbps、150 毫秒延迟各模拟三次冷启动，最大内容绘制的中位时间为手机视口 1.704 秒、桌面视口 1.608 秒。仍需在真实手机上操作、听读屏，并在目标地区实测媒体。

Both commands below passed locally. Each of three engines passed 36 focus returns and six deliberate jumps. At 4 Mbps and 150 ms simulated latency, median largest contentful paint over three cold visits was 1.704 s on a mobile viewport and 1.608 s on desktop. The optional integration patch passed `git apply --check` only. The examples remain separate.

1. 在模板副本运行 `npm run test:release`。浏览器测试新增六处关闭后返回和主动跳读，手工再试触摸、键盘和 Safari 的鼠标点击。
2. 运行 `node --experimental-strip-types --test examples/december-27-candidates/*.test.ts`。感官权重只改变同日版本的抽取与同一分钟内的先后。日别和时间窗口不变。
3. 复制 ZIP 链接，核对中英首页、新手指南和材料目录都指向本分支。真实手机、实际读屏和跨地区网络需要各自的证据。
4. 回看上个版本请用 [13e2487](https://github.com/Anonymity00999/300-traces-template/tree/13e2487e1bee7c0f2ed8dc4f16f187dd49342067)。需要撤回时只撤回本次代码及说明，保留使用者资料、许可决定和配置。

Run both commands in a local copy. Repeat the pointer check in Safari. Phone browsers, screen readers and regional streams need separate checks. The linked revision preserves the previous branch state. Roll back code separately from stored data. No live deployment is part of this template update.

## 1　发布前

1. 在独立的测试副本里准备 Node.js 24、npm 和 Google Chrome。新副本先运行 `npm ci`。请使用虚构数据，不带入正式站密钥。
2. 运行 `node scripts/maintain.mjs --check`。如果清单不一致，先查找遗漏、多余、重复或空的素材文件。确认变更后再[更新统计](../MAINTENANCE.md#维护七天的图像声音和版权)。
3. 运行 [`npm audit`](https://docs.npmjs.com/cli/v11/commands/npm-audit/)，另跑 `npm audit --omit=dev` 看生产依赖。记录受影响版本和修复建议。需要升级时在副本验证，复查锁文件和功能后再发布。
4. 运行 `npm run test:release`。等待内容、构建、浏览器和性能检查全部结束。出错时先找到第一条失败记录，修正后复测。
5. 用中英文各试一次。看图、换图、播放、退出，确认回到原位置。窄屏和键盘各走一遍，试试放大文字和减少动态，再关闭辅助设置。
6. 用测试回执码读一条，断网重开，切换语言，再联网核对进度。另测只收到部分同步结果时是否重试。比较两种语言下的保留期限、导出和恢复说明。

### 本版公开模板的抽查步骤

- [ ] 对照 37 条声音，分开记录 8 条站内录音和 21 条发布方音频的播放与字幕表现。核对五期央视节目和一期澳大利亚国家美术馆节目的提要，再查《聘猫》（一）与智利节目的文字和原链接。8 条文字入口不应出现播放键。检查页面没有音频下载按钮。
- [ ] 核对 [21 个公开网址](../build/media-versions.json) 的文件摘要和一年缓存响应头，换文件名后确认引用随之更新。检查读者资料和接口响应没有套用这条规则。核对公开包不含原作的猫狗美术、两段替换录音或私有配置。
- [ ] 在窄屏上用键盘打开「回执码」，分别试复制、旧码恢复和文件导入。确认换码时两份记录分开，导入只合并预览中确认的足迹。

## 2　拿到一次可解释的测量

| 场景 | 记下什么 | 常见误判 |
| --- | --- | --- |
| 首次访问 | 等页面响应的时间、首个画面、封面完全可见、可操作时间 | 看到了时钟就算封面已出现 |
| 同一浏览器重开 | 页面响应、静态文件传输量、脚本和封面是否来自缓存 | 零传输就等于零等待 |
| 网络连着但首页迟迟不返回 | 人为延迟首页，确认离线版本完整后才接手，恢复网络后再测更新 | 只测断网，漏掉长时间等待 |
| 完全断网 | 同一浏览器重开，再请求一个不受缓存接管的文件，确认控制请求失败 | 只看到离线图标就通过 |
| 正式地址 | 日期、出口节点、成功次数、超时次数和异常值 | 用单一测试线路代表所有地区 |

封面计时要同时满足图已解码、无遮挡和浏览器已绘制。先确认绘制事件与本次图片是同一个地址，再取滚动前匹配事件和无遮挡帧中较晚的时间。若浏览器没有提供匹配的绘制事件，将结果标为估计值。工具只对相同浏览器版本、网络、设备、图像和测量方法输出前后差额。修改计时口径时保留原报告并重新测量，或从原始事件重算并说明校正幅度。

```sh
node scripts/measure-reader.mjs dist cold --runs=3 --save
node scripts/measure-reader.mjs dist metered --mobile --metered
node scripts/measure-reader.mjs dist dense --retina
```

测量脚本第 3 版每轮使用全新浏览器环境。版本化封面和照片按 vercel.json 设置响应头，其他响应仍用 no-store。服务端逐次核对封面请求，正常冷启动每次只取一份。加 `--uncached` 可复现所有响应禁存的压力场景。两种场景和早期脚本的报告需分开比较。

要比较两个版本，先保留旧版构建。用同一版脚本测旧版，再在测新版的相同命令上增加 `--compare=旧版报告路径`。分别列出静态构建的文件字节、首屏传输字节和托管账单用量。

## 3　发布后

把示例地址替换成正式站点根地址，运行只读检查。

```sh
node scripts/check-edge.mjs https://example.org
```

这条命令逐项核对首页、版本、离线文档、入口依赖摘要、缓存策略和重复请求的封面。再点开指令库和观影房，确认无需下载整份主档案。单独核对健康接口、未登录时的后台访问边界和真实播放器。源码提交、部署成功、正式域名生效及观众网络体验分别记录。

## 4　异常与回退

1. 首次访问过慢时，从首页响应和静态文件两端查起。已安装的读者重开公开首页时，等响应头超过 1.8 秒后检查缓存，依赖齐全才显示已安装的版本。明确刷新、带参数、缺少依赖或已收到的拒绝响应单独测。
2. 若出现白屏、读者记录错误或收件异常，先保留本机足迹和已有回执，暂停继续发布。找出最近一次通过检查的兼容版本，核实其能读取现有数据，再决定回退。不要通过清缓存或回灌历史数据处理页面故障。
3. 在新目录恢复全部网站文件并重建。网站恢复、模拟记录演练和真实读者库的加密恢复各写一条结论。缺少哪项证据就保留哪项待核。

更多细节见[运行手册](operations.md)和[备份与恢复](private-backup.md)。

## 5　容量、休眠与独立接管

- 每次发布冻住范围与回退版，逐条核历史要求；分别核实际套餐余额、峰值、传输、函数CPU、读写索引、长期空间及异常请求。至少一万月访客目标需要负载实测。
- 原作已休眠，本轮模板默认关闭观影房。确认静止页不拉取房间数据，服务端拒绝房间读写，无轮询、心跳或存储操作。
- 在目标地区实机测试主片和广播，从片头听到片尾并核字幕。另测只打开、快进到尾、切换平台、播放中断、旧足迹恢复，确认不会误报完整播放。哔哩哔哩不自动判断。
- 中英文逐项复查旧码、导出和恢复。测试五种个人文件与离线备份的区别，检查导入取消、重复、跨码隔离和旧数据。不要把旧版 30 天提示当作云端保证。
- 独立测试存储验证投稿、来信、审核、恢复、幂等、权限及回退；关闭AI后作者自己登录平台与审核入口完成接管。未实测不标通过。
- 公开资料更新、校验清单、代码、构建、部署、独立复刻分别验收。

## Motion and media checks · 2026-12-24

- [ ] Compare the opening and the page ending at the same desktop and phone sizes. Record first paint, reader readiness, reduced motion, keyboard controls, off-screen pausing and layout stability. Keep unapproved illustrations out of this template.
- [ ] Run `node tests/media-end-browser.mjs dist` on the built reader. It simulates player events without streaming. Verify real networks, permission, content and caption alignment separately.
- [ ] Check both English and Chinese with `node tests/completion-browser.mjs dist` and `node tests/quiet-reader-browser.mjs dist`. Confirm previously opened media do not acquire a playback check after restore.

Track open questions in [the public checklist](https://github.com/Anonymity00999/300-traces-template/issues/1).

## 27 December candidate acceptance (open)

- [ ] Integrate historical playback and daily-paper trigger with the real reader; same date, local ±120 minutes, order, midnight, empty/unapproved data, pause, reduced motion, accessible list and one static cold request per asset. Never distribute unapproved data.
- [ ] Keep the background fixed. Integrate the turtle model where it can actually swim/return; compare waterline, other actions, accessibility, desktop/mobile and off-screen pausing.
- [ ] Re-run full build and regression on the actual source, verify static cache and recovery, test real regional delivery and measure actual quota. No automatic migration or production release.
- [ ] See [standalone source and tests](../examples/december-27-candidates/README.md); local examples passed, integration acceptance remains open.
