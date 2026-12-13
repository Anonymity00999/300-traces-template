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
      name: "preload-reader-cover",
      transformIndexHtml(_html, { filename }) {
        if (filename !== resolve(import.meta.dirname, "index.html")) return;
        return coverSources.map(({ media, srcSet, sizes }) => ({
          tag: "link",
          attrs: { rel: "preload", as: "image", media, imagesrcset: srcSet, imagesizes: sizes, fetchpriority: "high" },
          // Evaluate the media queries only after the viewport meta tag.
          injectTo: "head" as const,
        }));
      },
    },
  ],
  build: {
    outDir: "dist",
    emptyOutDir: true,
    rollupOptions: {
      input: {
        archive: resolve(import.meta.dirname, "index.html"),
        instructionLibrary: resolve(import.meta.dirname, "instruction-library/index.html"),
        watchRoom: resolve(import.meta.dirname, "watch-room/index.html"),
        contributionReview: resolve(import.meta.dirname, "review/index.html"),
      },
      output: {
        entryFileNames: `assets/[name]-[hash]-${assetRelease}.js`,
        chunkFileNames(chunk) {
          return ["react", "translations", "rolldown-runtime"].includes(chunk.name)
            ? "assets/[name]-[hash].js"
            : `assets/[name]-[hash]-${assetRelease}.js`;
        },
        assetFileNames: `assets/[name]-[hash]-${assetRelease}[extname]`,
        manualChunks(id) {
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
