# 300 Traces · 300 条痕迹

[Open the work](https://esthergather.cn/) · [Download the template](https://github.com/Anonymity00999/300-traces-template/archive/refs/heads/main.zip) · [中文](README.md) · [中文 PDF](docs/300-traces-quick-start.pdf)

Choose **EN** at the top of the page. Scroll down and select **Discover another trace**. When a line catches your eye, choose **Read original** to open the post on Zhihu.

The archive brings together 294 traces from 16–22 March 2026. Some are just a title and a link. You can also choose a day and explore its photographs and recordings.

## Run a copy on your computer

1. **Unzip the [download](https://github.com/Anonymity00999/300-traces-template/archive/refs/heads/main.zip).** Open the folder that contains `package.json`.
2. **Install [Node.js](https://nodejs.org/en/download) 24.x** with npm if you don’t already have it.
3. **Open a terminal in that folder.**
   - **Mac** — Open Terminal, type `cd` followed by a space, drag the folder into the window and press Return.
   - **Windows** — Open the folder in File Explorer, type `cmd` into the address bar and press Enter.
4. **Install the project’s dependencies.** Run this command and wait for the prompt to return.

   ```sh
   npm ci
   ```

5. **Start the site.** Run this in the same window. Leave it open and paste the address next to `Local` into your browser.

   ```sh
   npm run dev
   ```

6. **Try the reader.** Choose **EN**, scroll down and select **Discover another trace**. If the card changes, your copy is running.

Press **Ctrl + C** in the terminal to stop. Next time, run `npm run dev` from the same folder.

## Make one small change

Open [app/styles/film-cover.css](app/styles/film-cover.css) in a code editor. Replace `#637f86` with `#d16b46` and save. The bottom half of the small circle beside the date turns orange. Undo the edit and save to bring back the original blue-grey.

## Find your way around

- Follow a click through [the card](app/encounter-section.tsx) and [the selection rules](app/reading-logic.ts). The [archive data](app/data/traces.ts) comes from three JSON files.
- Edit [interface text](app/page-copy.ts), [film links](app/data/film-entrance.ts) or [bonus films](app/data/scratch-films.ts). The [maintenance guide](MAINTENANCE.md) walks through each change in Chinese.
- [Deploy your own copy](https://vercel.com/new/clone?repository-url=https://github.com/Anonymity00999/300-traces-template). Local previews save reading progress in this browser. To sync across devices, accept submissions or receive feedback, [connect a private store](MAINTENANCE.md#部署与数据) to your own project.

The template excludes private reader records, source Word documents and original film files. Check the [materials catalogue](materials/catalog.json) and each work’s terms before republishing.
