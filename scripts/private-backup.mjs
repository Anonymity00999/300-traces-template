// Offline operator tool. No route, no writes to Blob, no credentials in the archive.
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, open, readFile, realpath, writeFile } from "node:fs/promises";
import { basename, dirname, join, relative, resolve, sep } from "node:path";

const roots = [
  "progress",
  "feedback",
  "contributions",
  "submissions",
  "settings",
  "public",
  "media-submissions",
  "atmosphere",
  "watch-rooms",
  "backups",
];
const magic = Buffer.from("300vault/1\n");
const nonceLength = 12,
  tagLength = 16,
  overhead = nonceLength + tagLength;
const exclusive = { flag: "wx", mode: 0o600 };
const sha = (data) => createHash("sha256").update(data).digest("hex");
class BackupError extends Error {}
function requireValid(ok, reason = "Invalid or incomplete snapshot.") {
  if (!ok) throw new BackupError(reason);
}

// Resolve the parent before comparing it with the checkout, including symlinked parents.
async function destination(path) {
  const parent = await realpath(dirname(resolve(path)));
  const project = await realpath(resolve(import.meta.dirname, ".."));
  const rel = relative(project, parent);
  requireValid(
    rel === ".." || rel.startsWith(".." + sep),
    "Choose a protected destination outside this checkout.",
  );
  for (let dir = parent; ; dir = dirname(dir)) {
    requireValid(
      !existsSync(join(dir, ".git")) && !existsSync(join(dir, "package.json")),
      "Store the key, backup and restore output outside all source repositories.",
    );
    if (dir === dirname(dir)) break;
  }
  return join(parent, basename(resolve(path)));
}

function group(path) {
  const parts = path.split("/");
  requireValid(
    parts.length > 1 &&
      roots.includes(parts[0]) &&
      parts.every(
        (part) =>
          /^[a-zA-Z0-9_.-]+$/.test(part) && part !== "." && part !== "..",
      ),
    "Review unexpected storage paths before retrying.",
  );
  return parts[0];
}

async function inventory(source) {
  const entries = new Map();
  for (const root of roots) {
    const pages = new Set();
    let cursor;
    do {
      const page = await source.list({
        prefix: root + "/",
        cursor,
        limit: 1000,
      });
      for (const { pathname, etag, size, uploadedAt } of page.blobs) {
        requireValid(
          group(pathname) === root &&
            !entries.has(pathname) &&
            (etag == null || typeof etag === "string") &&
            Number.isSafeInteger(size) &&
            size >= 0,
          "Duplicate or incomplete storage listing.",
        );
        entries.set(pathname, {
          pathname,
          etag: etag || null,
          size,
          uploadedAt: uploadedAt.toISOString(),
        });
      }
      requireValid(
        typeof page.hasMore === "boolean",
        "Incomplete storage listing.",
      );
      if (!page.hasMore) break;
      cursor = page.cursor;
      requireValid(
        cursor && !pages.has(cursor),
        "Missing or repeated storage cursor.",
      );
      pages.add(cursor);
    } while (true);
  }
  return [...entries.values()].sort((a, b) =>
    a.pathname < b.pathname ? -1 : 1,
  );
}

// File layout: magic, one sealed object per row, sealed manifest, 4-byte manifest length.
// The encrypted manifest authenticates order, size, path, metadata and SHA-256 of every row.
function seal(key, label, data) {
  const nonce = randomBytes(nonceLength);
  const cipher = createCipheriv("aes-256-gcm", key, nonce);
  cipher.setAAD(Buffer.from(label));
  return Buffer.concat([
    nonce,
    cipher.update(data),
    cipher.final(),
    cipher.getAuthTag(),
  ]);
}

function unseal(key, label, packet) {
  try {
    const cipher = createDecipheriv(
      "aes-256-gcm",
      key,
      packet.subarray(0, nonceLength),
    );
    cipher.setAAD(Buffer.from(label));
    cipher.setAuthTag(packet.subarray(-tagLength));
    return Buffer.concat([
      cipher.update(packet.subarray(nonceLength, -tagLength)),
      cipher.final(),
    ]);
  } catch {
    throw new BackupError(
      "Authentication failed. Check the snapshot and recovery key.",
    );
  }
}

async function readExactly(file, position, size) {
  requireValid(Number.isSafeInteger(size) && size >= 0 && position >= 0);
  const bytes = Buffer.alloc(size);
  for (let offset = 0; offset < size; ) {
    const chunk = await file.read(
      bytes,
      offset,
      size - offset,
      position + offset,
    );
    requireValid(chunk.bytesRead > 0);
    offset += chunk.bytesRead;
  }
  return bytes;
}

const changed =
  "The store changed during export. Retry to a new file at a quieter time.";
async function readPrivate(source, item) {
  const result = await source.get(item.pathname, {
    access: "private",
    useCache: false,
  });
  requireValid(
    result?.statusCode === 200 &&
      result.stream &&
      result.blob.pathname === item.pathname,
    changed,
  );
  const listed = item.etag?.replace(/^"|"$/g, "");
  const received = result.blob.etag?.replace(/^"|"$/g, "");
  if (listed && received) requireValid(listed === received, changed);
  const bytes = Buffer.from(await new Response(result.stream).arrayBuffer());
  requireValid(bytes.length === item.size, changed);
  return {
    bytes,
    contentType: result.blob.contentType,
    recheck: !listed || !received,
  };
}

export async function createBackup(source, target, key) {
  const path = await destination(target);
  const before = await inventory(source);
  requireValid(
    before.length,
    "Empty listing. Confirm the intended store before retrying.",
  );
  const file = await open(path, "wx", 0o600);
  const entries = [];
  try {
    await file.writeFile(magic);
    for (const item of before) {
      const { bytes, contentType, recheck } = await readPrivate(source, item);
      await file.writeFile(seal(key, item.pathname, bytes));
      entries.push({ ...item, contentType, sha256: sha(bytes), recheck });
    }
    // Old stores may omit a version. Re-fetch those rows instead of treating absent ETags as equal.
    for (const entry of entries) {
      if (entry.recheck)
        requireValid(
          sha((await readPrivate(source, entry)).bytes) === entry.sha256,
          changed,
        );
    }
    requireValid(
      JSON.stringify(before) === JSON.stringify(await inventory(source)),
      changed,
    );
    const manifest = {
      version: 1,
      createdAt: new Date().toISOString(),
      entries,
    };
    const packet = seal(
      key,
      "300vault/1",
      Buffer.from(JSON.stringify(manifest)),
    );
    const trailer = Buffer.alloc(4);
    trailer.writeUInt32BE(packet.length);
    await file.writeFile(packet);
    await file.writeFile(trailer);
    await file.sync();
  } finally {
    await file.close();
  }
  return verifyBackup(path, key);
}

async function openManifest(file, key) {
  const size = (await file.stat()).size;
  requireValid((await readExactly(file, 0, magic.length)).equals(magic));
  const length = (await readExactly(file, size - 4, 4)).readUInt32BE();
  const offset = size - length - 4;
  requireValid(length >= overhead && offset >= magic.length);
  const bytes = unseal(
    key,
    "300vault/1",
    await readExactly(file, offset, length),
  );
  const manifest = JSON.parse(bytes.toString("utf8"));
  requireValid(
    manifest.version === 1 &&
      Array.isArray(manifest.entries) &&
      manifest.entries.length,
  );
  const names = new Set();
  let expected = magic.length;
  for (const item of manifest.entries) {
    group(item.pathname);
    requireValid(
      !names.has(item.pathname) &&
        Number.isSafeInteger(item.size) &&
        item.size >= 0,
    );
    expected += item.size + overhead;
    names.add(item.pathname);
  }
  requireValid(expected === offset);
  return manifest;
}

async function unpack(path, key, target) {
  const file = await open(path, "r");
  try {
    const manifest = await openManifest(file, key);
    const counts = Object.fromEntries(roots.map((root) => [root, 0]));
    const total = {
      createdAt: manifest.createdAt,
      objects: manifest.entries.length,
      bytes: 0,
      counts,
      invalidJson: 0,
      invalidProgress: 0,
      rechecked: 0,
    };
    async function walk(directory) {
      let offset = magic.length;
      for (const item of manifest.entries) {
        const length = item.size + overhead;
        const packet = await readExactly(file, offset, length);
        const bytes = unseal(key, item.pathname, packet);
        requireValid(sha(bytes) === item.sha256);
        offset += length;
        if (directory) {
          // Never interpret a Blob path as a local path. Also preserves case-only differences.
          item.file = sha(item.pathname);
          const local = join(directory, item.file);
          await writeFile(local, bytes, exclusive);
          requireValid(sha(await readFile(local)) === item.sha256);
        } else {
          total.bytes += bytes.length;
          counts[group(item.pathname)]++;
          if (item.recheck) total.rechecked++;
          if (item.pathname.endsWith(".json")) {
            try {
              const data = JSON.parse(
                new TextDecoder("utf-8", { fatal: true }).decode(bytes),
              );
              if (
                item.pathname.startsWith("progress/") &&
                (!Array.isArray(data?.browsingData?.ids ?? data?.ids) ||
                  (data.userCode !== undefined &&
                    item.pathname !== "progress/" + data.userCode + ".json"))
              )
                total.invalidProgress++;
            } catch {
              total.invalidJson++;
            }
          }
        }
      }
    }
    // Validate every object before creating any plaintext, including on late corruption.
    await walk();
    if (target !== undefined) {
      const folder = await destination(target);
      await mkdir(folder, { mode: 0o700 });
      await walk(folder);
      const index = join(folder, "manifest.json");
      const text = JSON.stringify(manifest, null, 2) + "\n";
      await writeFile(index, text, exclusive);
      requireValid((await readFile(index, "utf8")) === text);
    }
    return total;
  } finally {
    await file.close();
  }
}

export const verifyBackup = (path, key) => unpack(path, key);
export const restoreBackup = (path, key, folder) => unpack(path, key, folder);

async function run([action, path, target, ...extra]) {
  if (action === "keygen" && path && !target && !extra.length) {
    await writeFile(
      await destination(path),
      randomBytes(32).toString("base64") + "\n",
      exclusive,
    );
    return { keyCreated: true };
  }
  requireValid(
    path &&
      !extra.length &&
      (action === "restore"
        ? target
        : !target && ["create", "verify"].includes(action)),
    "Usage: keygen KEYFILE | create ARCHIVE | verify ARCHIVE | restore ARCHIVE NEW_FOLDER",
  );
  requireValid(
    !process.stdin.isTTY,
    "Supply a recovery key on standard input.",
  );
  const parts = [];
  for await (const part of process.stdin) parts.push(part);
  const encoded = Buffer.concat(parts).toString("utf8").trim();
  const key = Buffer.from(encoded, "base64");
  requireValid(
    key.length === 32 && key.toString("base64") === encoded,
    "Expected one base64-encoded 32-byte recovery key.",
  );
  try {
    if (action === "create") {
      const { get, list } = await import("@vercel/blob");
      return await createBackup({ get, list }, path, key);
    }
    if (action === "verify") return await verifyBackup(path, key);
    return await restoreBackup(path, key, target);
  } finally {
    key.fill(0);
  }
}

if (import.meta.main) {
  run(process.argv.slice(2))
    .then((result) => {
      console.log(JSON.stringify(result));
      if (result.invalidJson || result.invalidProgress) process.exitCode = 2;
    })
    .catch((error) => {
      const detail =
        error instanceof BackupError
          ? error.message
          : error.code === "EEXIST"
            ? "The destination already exists. Choose a new path."
            : "Check storage access, free space and the private destination. Do not reuse partial output.";
      console.error(detail);
      process.exitCode = 1;
    });
}
