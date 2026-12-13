import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { Plugin } from "vite";
import images from "../app/data/reader-images.json";

// The archive and both languages are in the entry's module graph. Build the
// allowlist from this page alone, never from the review or watch-room entries.
export function readerOffline(): Plugin {
  return {
    name: "offline-public-reader",
    apply: "build",
    enforce: "post",
    generateBundle: {
      order: "post",
      handler(_options, bundle) {
        const index = bundle["index.html"];
        if (index?.type !== "asset" || typeof index.source !== "string") {
          throw new Error("Missing static reader document");
        }
        const assets: Record<string, string> = {};
        for (const [, path] of index.source.matchAll(/\b(?:src|href)="(\/assets\/[\w.-]+\.(?:js|css))"/g)) {
          const file = bundle[path.slice(1)];
          if (!file) throw new Error("Missing reader dependency " + path);
          const content = file.type === "chunk" ? file.code : file.source;
          assets[path] = "sha256-" + createHash("sha256").update(content).digest("base64");
        }
        if (!Object.keys(assets).some(path => path.endsWith(".js")) ||
            !Object.keys(assets).some(path => path.endsWith(".css"))) {
          throw new Error("Reader offline dependencies not found");
        }
        const worker = readFileSync(resolve(import.meta.dirname, "reader-worker.js"), "utf8");
        // Never request a gallery or an alternative crop to fill a cache.
        // Hashes allow the worker to identify already loaded public images.
        const pictures = [...Object.values(images.photos), ...Object.values(images.covers).flat()];
        const photos = Object.fromEntries(pictures.filter(item => item.bytes <= 384 * 1024).map(item => {
          const data = readFileSync(resolve(import.meta.dirname, "../public" + item.url));
          return [item.url, { size: data.length, integrity: "sha256-" + createHash("sha256").update(data).digest("base64") }];
        }));
        const config = JSON.stringify({ html: index.source, assets, photos });
        const version = createHash("sha256").update(config).update(worker).digest("hex").slice(0, 24);
        this.emitFile({
          type: "asset",
          fileName: "reader-sw.js",
          source: `const version = "${version}";\nconst reader = ${config};\n${worker}`,
        });
      },
    },
  };
}
