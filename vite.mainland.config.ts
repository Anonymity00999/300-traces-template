import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";
import { resolve } from "node:path";
import { readFileSync } from "node:fs";
import { copyFile } from "node:fs/promises";
import { TITLE_TRANSLATIONS } from "./app/data/title-translations";
import { releaseManifestPlugin } from "./build/release-manifest";

function archiveData(): Plugin {
  return {
    name: "archive-data",
    generateBundle() {
      for (const filename of ["trace-data-0.json", "trace-data-1.json", "trace-data-2.json"]) {
        this.emitFile({ type: "asset", fileName: `archive-data/${filename}`, source: readFileSync(resolve(import.meta.dirname, "app/data", filename)) });
      }
      this.emitFile({ type: "asset", fileName: "archive-data/title-translations.json", source: JSON.stringify(TITLE_TRANSLATIONS) });
    },
  };
}

function publishRootIndex(): Plugin {
  return {
    name: "publish-root-index",
    // closeBundle runs after Vite has written the final transformed HTML. A
    // writeBundle copy can race that write and leave a stale asset hash.
    async closeBundle() {
      const outputDir = resolve(import.meta.dirname, "dist-mainland");
      await copyFile(resolve(outputDir, "mainland.html"), resolve(outputDir, "index.html"));
    },
  };
}

/** A deliberately small, public-only build for the free mainland mirror. */
export default defineConfig({
  plugins: [react(), archiveData(), publishRootIndex(), releaseManifestPlugin("mainland")],
  build: {
    outDir: "dist-mainland",
    emptyOutDir: true,
    rollupOptions: {
      // Use the normal root filename in the output. This keeps CloudBase's
      // public root /index.html tied to the hashes from the same build.
      input: { index: resolve(import.meta.dirname, "mainland.html"), instructionLibrary: resolve(import.meta.dirname, "instruction-library/index.html"), watchRoom: resolve(import.meta.dirname, "watch-room/index.html") },
      output: {
        // Keep the bootstrap and archive modules independently cacheable. The
        // mainland host has been timing out on one larger upload, while these
        // smaller files can be retried and cached separately.
        chunkFileNames: "assets/[name]-[hash].js",
        manualChunks(id) {
          if (id.includes("node_modules/react-dom")) return "vendor-react-dom";
          if (id.includes("node_modules/react")) return "vendor-react";
          if (id.includes("/app/")) return `archive-${id.split("/").pop()?.replace(/\.[^.]+$/, "")}`;
        },
      },
    },
  },
});
