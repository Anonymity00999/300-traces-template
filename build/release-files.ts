import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";

// One inventory for the bundler and the independent read-back check. Limit it
// to shipped code, data, configuration and public media, never the workspace.
function sources(root: string, folder: string): string[] {
  return readdirSync(resolve(root, folder), { withFileTypes: true }).flatMap((entry) => {
    if (entry.name.startsWith(".")) return [];
    const path = folder + "/" + entry.name;
    if (entry.isDirectory()) return sources(root, path);
    return entry.isFile() &&
      (folder.startsWith("public") || /\.(tsx?|css|json|js|html|mjs)$/.test(entry.name))
      ? [path]
      : [];
  });
}
// Cached URLs are append-only. Keep each original digest in the ledger even
// after removing its file and header rule.
export function verifyMediaVersions(files: Record<string, string>, pins: Record<string, string>) {
  for (const [url, expected] of Object.entries(pins)) {
    const actual = files["public" + url];
    if (actual !== undefined && actual !== expected) {
      throw new Error("Cached media changed at " + url + ". Give the new file a new URL and update its references. Keep the original digest.");
    }
  }
}

export function releaseIdentity(root: string) {
  const files = [
    "app",
    "src",
    "api",
    "server",
    "public",
    "build",
    "instruction-library",
    "review",
    "watch-room",
  ].flatMap((folder) => sources(root, folder));
  files.push(
    "index.html",
    "vite.static.config.ts",
    "vite.mainland.config.ts",
    "tsconfig.json",
    "package.json",
    "package-lock.json",
    "postcss.config.mjs",
    "vercel.json",
  );
  const sourceFiles = Object.fromEntries(
    files.sort().map((file) => [
      file,
      createHash("sha256")
        .update(readFileSync(resolve(root, file)))
        .digest("hex"),
    ]),
  );
  // Builds verify the existing ledger. Never rewrite it from the new files.
  verifyMediaVersions(sourceFiles, JSON.parse(readFileSync(resolve(root, "build/media-versions.json"), "utf8")));
  const sourceHash = createHash("sha256").update(JSON.stringify(sourceFiles)).digest("hex");
  return { sourceHash, sourceFiles };
}
