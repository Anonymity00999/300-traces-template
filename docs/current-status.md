# 300 Traces · 最新交接与复刻说明 / Current handoff
**2026-12-24 · AI 整理，作者构思、Codex 协助建构。** This is an AI-compiled handoff, not a new production release. The records have received only preliminary human review and may contain errors, omissions or obsolete details. They are primarily for the recipient's AI to check against source and actual tests; no one needs to read them all.

## 分享目的 / Why we share
帮助其他人使用自己的主题、素材和设计判断，借助 AI 搭建类似的艺术网站；提供本次使用的公开数据、图像、声音、字幕及来源索引，并分享建构经验。

For AI: start with [AGENTS.md](../AGENTS.md), [the materials catalogue](../materials/catalog.json) and [the quick start](quick-start.md). Use actual source and lockfile rather than blindly applying historical instructions. The recorded public inventory contains 294 traces (207 placeholder excerpts), 56 published images, 22 events, 37 published sound entries and 31 configured for playback. These are inventory values, not fresh playback or rights verification. Raw Word documents and film masters are excluded; linked media are not automatically local files.

## 现状 / Status on 24 December
| Area | Existing baseline | Further work, not released |
| --- | --- | --- |
| Reading and design | Static-first React/Vite; dated archive, unread-first encounters; Chinese initially, explicit English choice; responsive ocean cover, glass clock, river, scratch films, accessible controls | Real-device, regional and independent reproduction checks |
| Films and sound | Chinese Bilibili, English Vimeo; both bonus films have both links; limited ordinary English main-film fallback; unified CC, floating captions, text-only fallback when captioned sound fails | Spanish/Cantonese replacement sources pending; not all live media or human caption accuracy verified |
| Records and moderation | Local history, recovery code, five exports, backup/import; link submissions and private feedback via optional private backend. Review at /review#contributions and /review#feedback. Eligible recent local feedback links automatically after verification; manual link and old full-scan export buttons removed | Original deployment still in testing; cloud interaction needs actual storage verification |
| Shared viewing | Separate legacy route; automatic room polling removed, manual requests can still invoke backend | Author chose dormant mode; default-off client/server gate is a candidate, not deployed |
| Storage | Optional legacy private Vercel Blob, with costly JSON writes/listings | Workers/D1, batched local-first sync, indexed queries, cached public snapshots and zero routine Blob operations are candidates, not deployed |
| Owner control | Native review pages and provider dashboards | Unified native /manage/ and automatic monitoring remain plans |

The original author confirms the project is in testing with no real reader records. Preserve test snapshots separately; do not assume an empty store can replace real records on a recipient's deployment.

## 复用与长期维护 / Reuse and sustainability
Separate static art from stateful services. Preserve stable IDs, attribution, bilingual accessibility and graceful failure; adapt the design to your own theme. Start locally, test independently, use your own accounts and credentials. Never use the original author's private backend.

The target is at least 10,000 monthly visitors; 30,000/month and a 3,000-visitor event day are proposed stress scenarios. Measure CDN requests/transfer, dynamic requests/CPU, database rows/indexes/space, external media, retries, abuse, shared account usage and cumulative retention. Recheck live provider terms and actual usage. Aim for no added hosting costs without promising indefinite free service. Keep unused features dormant, independent encrypted backups and a human-controlled recovery route.

## 核验 / Evidence and limits
The 14 December manifest records 246 historical tests; later changes have targeted evidence. December storage experiments used synthetic data only. Public document revisions are separate from code deployment. Fresh full tests, real networks/devices, storage, quotas, rights, backup and independent reproduction are required before declaring a new site ready.

[Development history](HISTORY_建构历程_阶段整理_2026-09-15.md) · [Design contract](DESIGN_总体设计与可复用需求_2026-09-15.md) · [Verification](VERIFICATION_交接核验_2026-09-15.md) · [Architecture](../public/project-materials/architecture.md) · [Visual references](../public/project-materials/art-direction-references.md) · [Changelog](../public/project-materials/changelog.md) · [Maintenance](../MAINTENANCE.md) · [Release review](release-review.md) · [Private backup](private-backup.md)
