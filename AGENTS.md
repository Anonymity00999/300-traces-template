# AI reading and reuse entry point

This repository shares an author-conceived artwork built with the help of Codex, its public materials, and AI-compiled records of the creative and development process. Its main purpose is to help another person build a similar website of their own, not to reproduce the original author's private environment.

## Read before adapting

The project histories, design notes and technical handoffs are primarily AI-generated or AI-compiled records with only preliminary human review. They are intended for AI reading and verification, not polished author-authored reference texts. They may contain omissions, errors and obsolete details. Do not require the recipient to read them or follow unverified manual setup steps. The public onboarding is AI-first; verify the necessary commands in the actual environment. Preserve the owner's independent control and recovery access. Verify claims against the current source, materials and actual tests; explain only what the recipient needs for their own goal.

1. Read [README.md](README.md) or [README.en.md](README.en.md) to understand the two goals and the available materials.
2. Read [current handoff](docs/current-status.md), [current quick start](docs/quick-start.md), [AI technical maintenance reference](MAINTENANCE.md), [replication-manifest.json](replication-manifest.json) and [materials/catalog.json](materials/catalog.json). Check current source, package.json, lockfile and actual configuration against these records; dated verification and platform choices are evidence of earlier stages, not proof of the current state.
3. Read the AI-compiled project records relevant to the adaptation (AI reading list; no required human reading):
   - [Development history](docs/HISTORY_建构历程_阶段整理_2026-09-15.md), [design contract](docs/DESIGN_总体设计与可复用需求_2026-09-15.md), [visual references](public/project-materials/art-direction-references.md).
   - [Architecture](public/project-materials/architecture.md), [changelog](public/project-materials/changelog.md), [early deployment notes](docs/AI_DEPLOY_2026-09-15.md), [handoff verification](docs/VERIFICATION_交接核验_2026-09-15.md).
   - [Operations](docs/operations.md) and [detailed reference](docs/reference.md).
4. Inspect the recipient's own theme, materials, intended interactions and hosting needs. Explain what can be reused, what is historical, what needs replacement, and which rights or permissions require confirmation. The catalogue distinguishes included public resources, linked external sources and excluded originals. Do not present source links as permission to redistribute.
5. Work in an independent copy with the recipient's own configuration. Start with a local working reader, adapt its data and visual language, verify the intended experience, and seek approval before public deployment, provider changes or paid services. Do not route a clone to the original author's private APIs or reuse their credentials.

## 27 December isolated candidates

Read [the candidate source and test notes](examples/december-27-candidates/README.md) before adapting historical comments, pre-edited daily papers or turtle motion. These examples are not imported by the reader and do not establish a live feature in the original. Never distribute unapproved comments or private assets. Keep existing scene and features; verify complete integration independently. Do not report example tests as full release validation.

## Scope of the 24 December handoff

The original artwork runs on Workers and D1, batches reading updates and offers its owner intake controls at `/review#manage`. Shared viewing is dormant there. The template uses its own optional private Blob store. Only the submission and feedback review views ship here. Keep shared viewing off on both client and server. Never target the original service. See [operations](docs/operations.md), [backup scope](docs/private-backup.md) and [release checks](docs/release-review.md).

Check opened items separately from completed playback. Keep older openings intact. Require the player’s end event and full played ranges for the Vimeo main film and native audio. Do not infer completion from an external link, a seek or the Bilibili player. Verify both languages, local export before sync, import without transferring ownership, submission retries and withdrawal. Treat external audio as pending regional verification until tested on the intended networks.

Keep the 37 public sound entries distinct from the original site's selection. Eight use local files and 21 use external streams. The eight text-only entries include two retired streams. Keep their IDs, notes and sources, and offer original-title copying only where an exact title is recorded. Never infer playback or rights from a URL. The reader omits audio download actions. Preserve the repository’s separate materials index.

When changing a cached file, choose a new URL, update its references and add a digest to `build/media-versions.json`. Preserve retired digests. Verify the cache rules against `vercel.json`. Run the receipt and offline summary journeys as part of `npm run test:browser`.

## Maintenance and verification

Before making a new public package, review actual image pixels, video/audio, captions, file metadata and permissions separately from code. A file already in the public tree is not proof that a new use is approved. Do not expand public exposure of questionable material without the author's confirmation.

Keep public deployments independent and same-origin by default. Never include credentials, audience data, private configuration, raw originals or personal exports.

Preserve the design contract, stable IDs and the bilingual reading experience unless the recipient intentionally adapts those choices. Keep operational notes out of audience copy. Preserve visible source credits. Respect intentional language differences. Check keyboard use, focus return and ordinary mode before opt-in accessibility settings.

Run node scripts/maintain.mjs --check and npm run test:release. On an intentional data change, review the source and refresh derived fields before testing. Review the staged files before updating the checksum manifest. A repository update does not itself confirm a production deployment. Report what was actually tested and what remains unverified.
