# AI reading and reuse entry point

This repository shares an author-conceived artwork built with the help of Codex, its public materials, and AI-compiled records of the creative and development process. Its main purpose is to help another person build a similar website of their own, not to reproduce the original author's private environment.

## Read before adapting

1. Read [README.md](README.md) or [README.en.md](README.en.md) to understand the two goals and the available materials.
2. Read [current handoff](docs/current-status.md), [current quick start](docs/quick-start.md), [MAINTENANCE.md](MAINTENANCE.md), [replication-manifest.json](replication-manifest.json) and [materials/catalog.json](materials/catalog.json). Check current source, package.json, lockfile and actual configuration against these records; dated verification and platform choices are evidence of earlier stages, not proof of the current state.
3. Read the AI-compiled project records relevant to the adaptation:
   - [Development history](docs/HISTORY_建构历程_阶段整理_2026-09-15.md), [design contract](docs/DESIGN_总体设计与可复用需求_2026-09-15.md), [visual references](public/project-materials/art-direction-references.md).
   - [Architecture](public/project-materials/architecture.md), [changelog](public/project-materials/changelog.md), [early deployment notes](docs/AI_DEPLOY_2026-09-15.md), [handoff verification](docs/VERIFICATION_交接核验_2026-09-15.md).
   - [Operations](docs/operations.md) and [detailed reference](docs/reference.md).
4. Inspect the recipient's own theme, materials, intended interactions and hosting needs. Explain what can be reused, what is historical, what needs replacement, and which rights or permissions require confirmation. The catalogue distinguishes included public resources, linked external sources and excluded originals. Do not present source links as permission to redistribute.
5. Work in an independent copy with the recipient's own configuration. Start with a local working reader, adapt its data and visual language, verify the intended experience, and seek approval before public deployment, provider changes or paid services. Do not route a clone to the original author's private APIs or reuse their credentials.

## Maintenance and verification

Keep public deployments independent and same-origin by default. Never include credentials, audience data, private configuration, raw originals or personal exports.

Preserve the design contract, stable IDs and the bilingual reading experience unless the recipient intentionally adapts those choices. Keep operational notes out of audience copy. Preserve visible source credits. Respect intentional language differences. Check keyboard use, focus return and ordinary mode before opt-in accessibility settings.

Run node scripts/maintain.mjs --check and npm run test:release. On an intentional data change, review the source and refresh derived fields before testing. Review the staged files before updating the checksum manifest. A repository update does not itself confirm a production deployment. Report what was actually tested and what remains unverified.
