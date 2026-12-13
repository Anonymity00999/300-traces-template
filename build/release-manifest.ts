import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { Plugin } from "vite";
import { ARCHIVE_CONFIG } from "../app/data/archive-config";

const DATA_FILES = ["trace-data-0.json", "trace-data-1.json", "trace-data-2.json"];
import { releaseIdentity } from "./release-files";
import { audioLicences, licenceFile } from "./audio-licences";
function gitCommit(root: string) {
  try {
    return (
      execFileSync("git", ["rev-parse", "HEAD"], {
        cwd: root,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      }).trim() || "unknown"
    );
  } catch {
    return "unknown";
  }
}

function archiveDataset(root: string) {
  const buffers = DATA_FILES.map((filename) => readFileSync(resolve(root, "app/data", filename)));
  const traceCount = buffers.reduce(
    (total, buffer) => total + (JSON.parse(buffer.toString()) as unknown[]).length,
    0,
  );
  const datasetHash = createHash("sha256").update(Buffer.concat(buffers)).digest("hex");
  return { traceCount, datasetHash };
}

export function releaseManifestPlugin(region: "global" | "mainland"): Plugin {
  return {
    name: "archive-release-manifest",
    configureServer(server) {
      server.middlewares.use("/" + licenceFile, (_req, res) => {
        res.setHeader("Content-Type", "text/plain; charset=utf-8");
        res.end(audioLicences());
      });
    },
    generateBundle() {
      this.emitFile({ type: "asset", fileName: licenceFile, source: audioLicences() });
      const root = resolve(import.meta.dirname, "..");
      const dataset = archiveDataset(root);
      const commit = gitCommit(root);
      const { sourceHash, sourceFiles } = releaseIdentity(root);
      const releaseToken = sourceHash;
      const manifest = {
        releaseId: `${region}-${releaseToken.slice(0, 12)}`,
        commit,
        sourceHash,
        sourceFiles,
        builtAt: process.env.ARCHIVE_RELEASE_AT || new Date().toISOString(),
        region,
        ...dataset,
        targetCount: ARCHIVE_CONFIG.targetCount,
        schemaVersion: ARCHIVE_CONFIG.schemaVersion,
      };
      this.emitFile({
        type: "asset",
        fileName: "version.json",
        source: `${JSON.stringify(manifest, null, 2)}\n`,
      });
    },
  };
}
