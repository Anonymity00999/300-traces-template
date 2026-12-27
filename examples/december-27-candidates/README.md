# 27 December 2026 — isolated development candidates / 独立候选

These examples are **not wired into the public template or deployed to the original artwork**. No real comments, names, avatars, recordings, private data, production configuration or original illustrations are included.

- `comment-fragment-logic.ts`: choose an inclusive four-hour historical interval centered on the device-local entry time, clamped at midnight within the selected historical day. Only already-approved public data may be distributed; client filtering is a secondary guard, not access control. Preserve chronological order, one shared immutable static asset request per version and no automatic retry. Select a pre-edited approved same-date daily edition; a separately approved lead article may come from another date. No runtime AI, server-time lookup, or per-comment request.
- `turtle-actions.ts`: continuous bounded pose model for a decorative turtle. Keep the original background fixed. Integrate only with a surveyed safe water area and existing drawing loop; respect other characters, legacy actions, reduced motion and off-screen pausing. No network, additional timer or assets in this model.

Node 24:
```sh
node --test examples/december-27-candidates/comment-fragment-logic.test.ts
node --experimental-strip-types examples/december-27-candidates/turtle-actions.test.ts
```

Local checks: 11 synthetic comment/paper tests passed; turtle phase, bounds, loop, pause/cooldown/fade checks over 3,601 samples passed. The existing original site's public-refresh logic was audited separately with nine mock assertions. These are not full application, real-network, artwork or release tests.

Integration: keep original sharing functionality when adding the paper surprise at the former on-site QR location; historical playback must show true dates/times and never pretend to be live. Sensory tags may affect appearance without reordering. Verify keyboard, focus, screen readers, reduced motion, visibility, mobile, offline handling, rights, cache and actual traffic. Cloudflare static resources remain an independent pilot only, not a migration. Reuses must remain independent of the author's private service.

中文：这里仅同步独立逻辑与合成测试；真实日报、评论发布、人机界面整合、原景融合、完整构建和真实设备及地区验收均另行完成，不应视为正式上线。

The optional `integration/` directory contains an unmerged React/CSS integration sketch and a patch against the previously inspected public template. Place a copy of the pure fragment logic in `app/` and review the patch against the target source before using it. Do not apply the patch blindly to the original artwork. Both shipped manifest arrays are empty by design. An offline release preparation script, `stage-approved-fragments.ts`, requires author-final-review and source-rights-cleared flags, validates the complete input before writing any package and strips all fields outside the public whitelist. It cannot verify that a human actually reviewed the input; keep the release list private and manually approved.

To verify the release-preparation gate on synthetic input, run the script on `test-data/approved-synthetic.json` in a new empty temporary directory, then on `test-data/rejected-synthetic.json` in a different new directory (must fail without writing a release).

Verified on this candidate: the patch applies cleanly to the exact preceding public candidate, and the offline staging script accepts the approved synthetic sample and rejects the unapproved sample before any release output. No full React build or live-site integration was run.

## 感官权重 / Sensory ordering

`sensory-order.ts` 只接受已获准公开的材料。预先由编辑判断生活细节与声音、光线、温度等感官信息。A、B、C 首次抽取的相对权重为 4、2、1。没有分级的普通材料按 C 处理。每轮不放回。历史留言保留原时间，仅在同一分钟内调整次序。所有样本都是虚构的。请勿把待审清单或私人数据传给前端。

Use `paperRound` for one day's approved editions. Pass the last ID from the previous round to prevent an immediate repeat when another choice exists. Use `timedRound` for already cleared public fragments. It keeps the selected day and the inclusive two-hour window on either side of the entry minute. Only ties change order. Each item appears once per round. Classification is editorial. The functions use no accounts, persistent identifiers, network requests or runtime AI.

Run `node --experimental-strip-types --test examples/december-27-candidates/*.test.ts` on Node 24. The 700 fixed first draws give 400, 200 and 100 first positions in a three-item group. Keep the empty manifests unless you have your own cleared materials.
