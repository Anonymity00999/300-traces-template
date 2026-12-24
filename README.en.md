# 300 Traces · 300 条痕迹

A bilingual interactive art website conceived by its author and built with the help of Codex. It brings together reading, images, sounds and films from 16–22 March 2026 in an archive of encounters.

[Explore the original work](https://esthergather.cn/) · [Download the complete public template](https://github.com/Anonymity00999/300-traces-template/archive/refs/heads/main.zip) · [中文](README.md)

We are sharing this project for two main reasons:

1. **Build a similar website of your own.** Adapt the design approach, code and interactions to develop your own work.
2. **Access the public materials and resources used in this project.** Download the included data, images, recordings and captions, and explore their original sources and the project's development.

## Let AI help you build

Open the downloaded or cloned repository in Codex or another AI tool that can read project files. Give it this prompt:

> Read AGENTS.md first, then the project records, design notes, materials catalogue and current source code it points to. Understand how this website was built, help me create a similar site using my own theme and materials, and run and verify it in a separate copy. Explain what I need to configure or obtain permission to reuse.

**[Start here for AI: AGENTS.md](AGENTS.md) · [Current project status (24 Dec 2026)](docs/current-status.md)**

The following project records were compiled by AI from the creative and development process. They are for both you and your AI to read. Dated notes document historical stages, not necessarily the current implementation.

| AI reading materials | Contents |
| --- | --- |
| [Development history (Chinese)](docs/HISTORY_建构历程_阶段整理_2026-09-15.md) · [Changelog](public/project-materials/changelog.md) | How the website evolved |
| [Design contract (Chinese)](docs/DESIGN_总体设计与可复用需求_2026-09-15.md) · [Visual references](public/project-materials/art-direction-references.md) | Design thinking and reusable principles |
| [Architecture notes](public/project-materials/architecture.md) · [Early deployment notes](docs/AI_DEPLOY_2026-09-15.md) · [Handoff verification (Chinese)](docs/VERIFICATION_交接核验_2026-09-15.md) | Technical decisions, experiments and limitations |
| [Replication manifest](replication-manifest.json) · [Maintenance guide (Chinese)](MAINTENANCE.md) · [Troubleshooting (Chinese)](docs/operations.md) | References for building, modifying and verifying a copy |

## Materials and resources

- [Materials catalogue and sources](materials/catalog.json) · [Public project materials](public/project-materials/README.md)
- Data for 294 reading traces: [1](app/data/trace-data-0.json) · [2](app/data/trace-data-1.json) · [3](app/data/trace-data-2.json) (some contain only a title and original link)
- [Images](app/data/period-images.ts) · [Sound](app/data/period-audio.ts) · [Events](app/data/period-events.ts). Included public assets are available in the template download.

The public template excludes original Word documents, film masters, private records and credentials. Third-party works retain their existing rights and licence terms. Check applicable permissions before reuse or republication; public availability is not blanket permission.

## Run a copy on your computer

Install Node.js 24.x (with npm), open a terminal in the folder containing `package.json`, and run:

```sh
npm ci
npm run dev
```

Open the Local address printed in the terminal; press Ctrl + C to stop. Local reading and progress work independently; online submissions, feedback and cross-device sync require your own private service.

[Current one-page quick start](docs/quick-start.md) · [Detailed maintenance guide (Chinese)](MAINTENANCE.md)
