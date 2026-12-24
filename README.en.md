# 300 Traces · 300 条痕迹

A bilingual interactive art archive and a downloadable website template you can run on your own computer. Following the week of 16–22 March 2026, the work brings together 294 reading traces (some are titles and links only), photographs, recordings and films.

[Explore the work](https://esthergather.cn/) · [Download the template](https://github.com/Anonymity00999/300-traces-template/archive/refs/heads/main.zip) · [中文](README.md)

Choose EN to read in English, discover a trace at random, explore a day's images and sounds, and keep your own reading history.

## Run a copy on your computer

1. Download and unzip the template.
2. Install [Node.js 24.x](https://nodejs.org/en/download) (with npm).
3. Open a terminal in the folder containing `package.json` (Mac: type `cd ` and drag in the folder; Windows: type `cmd` in the folder's address bar).
4. Run `npm ci` to install dependencies.
5. Run `npm run dev` to start the site.
6. Open the `Local` address shown in your terminal and discover a trace.

Next time, just run `npm run dev`. Press **Ctrl + C** to stop.

[One-page illustrated guide (Chinese PDF)](docs/300-traces-quick-start.pdf) · [Customisation and deployment guide (Chinese)](MAINTENANCE.md) · [Maintenance and troubleshooting (Chinese)](docs/operations.md)

## Before using the template

Local previews support reading, editing and saving reading history in your browser. Cross-device sync, submissions and feedback require a separately configured private store for your deployment. The template excludes private reader records, source Word documents and original film files. Check the applicable permissions before republishing code or materials.

[Project history (Chinese)](docs/HISTORY_建构历程_阶段整理_2026-09-15.md) · [Design notes (Chinese)](docs/DESIGN_总体设计与可复用需求_2026-09-15.md) · [Materials catalogue](materials/catalog.json)
