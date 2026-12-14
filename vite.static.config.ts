import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { StartupClock } from "./app/reader-clock";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { resolve } from "node:path";
import { readFileSync } from "node:fs";

import { coverSources } from "./app/reader-images";
import { TITLE_TRANSLATIONS } from "./app/data/title-translations";
import { readerOffline } from "./build/reader-offline";
import { releaseManifestPlugin } from "./build/release-manifest";

function archiveData() {
  return {
    name: "archive-data",
    generateBundle(this: {
      emitFile: (asset: { type: "asset"; fileName: string; source: string | Buffer }) => void;
    }) {
      for (const filename of ["trace-data-0.json", "trace-data-1.json", "trace-data-2.json"]) {
        this.emitFile({
          type: "asset",
          fileName: `archive-data/${filename}`,
          source: readFileSync(resolve(import.meta.dirname, "app/data", filename)),
        });
      }
      this.emitFile({
        type: "asset",
        fileName: "archive-data/title-translations.json",
        source: JSON.stringify(TITLE_TRANSLATIONS),
      });
    },
  };
}

// Some in-app browsers keep a previously fetched code-split chunk even after
// the HTML has revalidated. Keep the release suffix on reader code. Stable
// library chunks keep their own content hashes across unrelated editions.
import { releaseIdentity } from "./build/release-files";
const assetRelease = releaseIdentity(import.meta.dirname).sourceHash.slice(0, 10);

export default defineConfig({
  plugins: [
    react(), archiveData(), releaseManifestPlugin("global"), readerOffline(),
    {
      name: "reader-first-frame",
      transformIndexHtml: {
        order: "post",
        handler(html, { filename }) {
          if (filename !== resolve(import.meta.dirname, "index.html")) return;
          // Resolve the viewport before choosing a crop, ahead of the module queue.
          const hints = coverSources.map(({ media, srcSet, sizes }) =>
            `<link rel="preload" as="image" media="${media.replace(">", "&gt;")}" imagesrcset="${srcSet}" imagesizes="${sizes}" fetchpriority="high">`,
          );
          // Both stylesheets keep their cascade order. Discover them early so the
          // clock can paint while the archive and React are still in flight.
          const styles = html.match(/<link rel="stylesheet"[^>]*>/g) ?? [];
          for (const tag of styles) html = html.replace(tag, "");
          const clock = renderToStaticMarkup(createElement(StartupClock, { phase: "show", caption: "" }));
          return html
            .replace("<!--reader-priority-->", [...hints, ...styles].join("\n    "))
            .replace("<!--reader-clock-->", clock);
        },
      },
    },
  ],
  build: {
    // Preserve modern modules but lower syntax for system and in-app browsers.
    target: ["chrome88", "edge88", "safari14", "ios14", "firefox89"],
    outDir: "dist",
    emptyOutDir: true,
    rollupOptions: {
      input: {
        main: resolve(import.meta.dirname, "index.html"),
        instructionLibrary: resolve(import.meta.dirname, "instruction-library/index.html"),
        watchRoom: resolve(import.meta.dirname, "watch-room/index.html"),
        contributionReview: resolve(import.meta.dirname, "review/index.html"),
      },
      output: {
        entryFileNames: `assets/[name]-[hash]-${assetRelease}.js`,
        chunkFileNames(chunk) {
          return ["react", "translations", "rolldown-runtime", "modulepreload-polyfill"].includes(chunk.name)
            ? "assets/[name]-[hash].js"
            : `assets/[name]-[hash]-${assetRelease}.js`;
        },
        assetFileNames: `assets/[name]-[hash]-${assetRelease}[extname]`,
        manualChunks(id) {
          // Bundle small shared helpers together. Separate HTML entries keep
          // the full archive out of the watch room and invitation library.
          if (id.endsWith("/src/mount-reader.tsx") ||
              /\/app\/(accessibility(-logic)?|browser-support|archive-service|contribution-(channel|logic)|record-id|receipt|page-copy|reader-(labels|storage|activity)|film-invitation|data\/film-post|opening-link|instruction-records|feedback-keys|project-contact|submission-queue)\.tsx?$/.test(id))
            return "reader-common";
          // Keep both translation tables together, separate from the reader UI.
          if (id.endsWith("/app/data/excerpt-translations.ts") || id.endsWith("/app/data/title-translations.ts"))
            return "translations";
          if (id.includes("/node_modules/react") || id.includes("/node_modules/scheduler/"))
            return "react";
        },
      },
    },
  },
});
