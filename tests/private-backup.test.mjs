import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import {
  copyFile,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  stat,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  admin,
  submit,
  key as reviewKey,
  fakeBlob,
} from "./feedback-fixture.mjs";
import {
  createBackup,
  restoreBackup,
  verifyBackup,
} from "../scripts/private-backup.mjs";

const { createProgressService } = await import("../server/progress-service.ts");
const { createContributionService } = await import(
  "../server/contribution-service.ts"
);
const { contributionStore } = await import("../server/contribution-blob.ts");
const script = join(import.meta.dirname, "../scripts/private-backup.mjs");
const digest = (data) => createHash("sha256").update(data).digest("hex");
const at = new Date("2026-03-20T03:01:02.000Z");
const sample = () =>
  new Map([["progress/test.json", { body: '{"ids":[]}', etag: "a" }]]);

async function sandbox(t) {
  const dir = await mkdtemp(join(tmpdir(), "300-vault-test-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return {
    dir,
    path: join(dir, "copy.300vault"),
    restored: join(dir, "restored"),
  };
}

function source(data = sample()) {
  return {
    async list({ prefix, cursor }) {
      const names = [...data.keys()]
        .filter((name) => name.startsWith(prefix))
        .sort();
      const i = Number(cursor || "0");
      const blobs = names.slice(i, i + 1).map((pathname) => {
        const { body, etag } = data.get(pathname);
        return {
          pathname,
          etag,
          size: Buffer.byteLength(body),
          uploadedAt: at,
        };
      });
      return { blobs, hasMore: i + 1 < names.length, cursor: String(i + 1) };
    },
    async get(pathname, options) {
      assert.deepEqual(options, { access: "private", useCache: false });
      const { body, etag } = data.get(pathname);
      return {
        statusCode: 200,
        stream: new Response(body).body,
        blob: {
          pathname,
          etag: '"' + etag + '"',
          contentType: pathname.endsWith(".json")
            ? "application/json"
            : "image/png",
        },
      };
    },
  };
}

async function call(handler, request) {
  const response = {
    setHeader() {
      return this;
    },
    status(code) {
      this.code = code;
      return this;
    },
    send(text) {
      this.payload = JSON.parse(text);
    },
  };
  await handler(request, response);
  assert.ok([200, 201].includes(response.code));
  return response.payload;
}

test("recover a separate encrypted copy without the original store, using the real progress, inbox and contribution services", async (t) => {
  const { dir, path, restored } = await sandbox(t);
  fakeBlob.data.clear();
  const reader = randomUUID();
  const second = randomUUID();
  const legacyReader = randomUUID();
  const message = "Private synthetic reading note";
  const progress = createProgressService(contributionStore);
  const before = await progress.save(reader, {
    browsingData: {
      ids: ["film-film-two"],
      periodImageIds: ["image-3"],
      periodArticleIds: ["article-6"],
    },
    readingTime: {
      "film-film-two": {
        firstOpenedAt: at.toISOString(),
        lastOpenedAt: at.toISOString(),
      },
    },
  });
  await progress.save(second, { ensurePass: true });
  await contributionStore.create("progress/" + legacyReader + ".json", {
    ids: ["old-item"],
  });
  const { id } = await call(submit, {
    method: "POST",
    headers: { "x-archive-submission-id": randomUUID() },
    body: { rating: 5, message },
  });
  const inbox = {
    headers: { "x-archive-admin-key": reviewKey },
    query: { feedback: "1" },
  };
  await call(admin, {
    ...inbox,
    method: "POST",
    body: { id, status: "handled", expectedRevision: 1 },
  });
  const posts = createContributionService(contributionStore);
  const story = {
    date: "2026-03-21",
    url: "https://example.com/march",
    title: "March",
    name: "",
    excerpt: "",
    participantKey: reader,
  };
  const postId = randomUUID();
  await posts.submit(postId, story);
  await posts.submit(randomUUID(), {
    ...story,
    title: "Unpublished",
    participantKey: second,
  });
  await posts.review({
    id: postId,
    expectedRevision: 1,
    action: "approve",
    actionId: randomUUID(),
  });
  const publicBefore = await posts.publicList();
  assert.equal(publicBefore.items.length, 1);
  // The legacy index and the referenced files are distinct objects.
  const image = "media-submissions/pending/sample.png";
  const legacy = {
    "submissions/pending/sample.json": {
      id: "sample",
      recordKind: "media",
      status: "pending",
      media: { pathname: image },
    },
    "submissions/approved/example.json": { id: "example", status: "approved" },
    "submissions/not-used/old.json": { id: "old", status: "not-used" },
    "settings/site-copy.json": { en: "Example" },
    "settings/atmosphere.json": { image: { pathname: "atmosphere/image.png" } },
    "public/community-index.json": { events: [] },
    "backups/archive-previous.json": { backupSchemaVersion: 1 },
    "watch-rooms/example/messages/1.json": { message: "synthetic" },
  };
  for (const [name, value] of Object.entries(legacy))
    await contributionStore.create(name, value);
  for (const name of [image, "atmosphere/image.png"])
    fakeBlob.data.set(name, { body: randomBytes(137), etag: randomUUID() });

  const keyFile = join(dir, "recovery");
  const exec = (args, input) =>
    spawnSync(process.execPath, [script, ...args], {
      input,
      env: {},
      encoding: "utf8",
    });
  const init = exec(["keygen", keyFile]);
  assert.equal(init.status, 0);
  const token = await readFile(keyFile, "utf8");
  assert.equal(init.stdout.includes(token.trim()), false);
  assert.notEqual(exec(["keygen", keyFile]).status, 0);
  const expected = new Map(
    [...fakeBlob.data].map(([name, item]) => [name, digest(item.body)]),
  );
  const saved = await createBackup(
    source(fakeBlob.data),
    path,
    Buffer.from(token, "base64"),
  );
  assert.equal(saved.objects, expected.size);
  assert.ok(Object.values(saved.counts).every((n) => n > 0));
  assert.equal(saved.invalidJson, 0);
  assert.equal(saved.invalidProgress, 0);
  const encrypted = await readFile(path);
  for (const forbidden of [
    reader,
    postId,
    message,
    "feedback/",
    token.trim(),
  ]) {
    assert.ok(!encrypted.includes(forbidden));
    assert.ok(!JSON.stringify(saved).includes(forbidden));
  }
  await assert.rejects(createBackup(source(), path, randomBytes(32)), {
    code: "EEXIST",
  });
  const independent = join(dir, "separate.300vault");
  await copyFile(path, independent);
  fakeBlob.data.clear();
  await rm(path);
  // Child process runs offline with no inherited storage credentials or source snapshot.
  for (const args of [
    ["verify", independent],
    ["restore", independent, restored],
  ]) {
    const result = exec(args, token);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(JSON.parse(result.stdout), saved);
  }
  assert.notEqual(exec(["restore", independent, restored], token).status, 0);
  const { entries } = JSON.parse(
    await readFile(join(restored, "manifest.json"), "utf8"),
  );
  for (const entry of entries) {
    const bytes = await readFile(join(restored, entry.file));
    assert.equal(digest(bytes), expected.get(entry.pathname));
    fakeBlob.data.set(entry.pathname, { body: bytes, etag: entry.etag });
  }
  assert.equal(entries.length, expected.size);
  assert.deepEqual(await progress.read(reader), before);
  assert.equal((await progress.read(second)).found, true);
  assert.deepEqual((await progress.read(legacyReader)).ids, ["old-item"]);
  assert.deepEqual(await posts.publicList(), publicBefore);
  assert.equal((await posts.reviewList()).length, 2);
  assert.equal((await posts.ownRecords(reader)).length, 1);
  const { items } = await call(admin, { ...inbox, method: "GET" });
  assert.equal(items.length, 1);
  assert.deepEqual(
    [
      items[0].id,
      items[0].rating,
      items[0].message,
      items[0].status,
      items[0].revision,
    ],
    [id, 5, message, "handled", 2],
  );
  t.diagnostic(JSON.stringify({ synthetic: true, ...saved }));
});

test("wrong key, damaged payload, altered manifest and truncation produce no plaintext", async (t) => {
  const { path, restored } = await sandbox(t);
  const key = randomBytes(32);
  await createBackup(source(), path, key);
  await assert.rejects(restoreBackup(path, randomBytes(32), restored));
  const original = await readFile(path);
  for (const i of [0, 26, original.length - 7, original.length - 1]) {
    const copy = Buffer.from(original);
    copy[i] ^= 1;
    await writeFile(path, copy);
    await assert.rejects(restoreBackup(path, key, restored));
  }
  await writeFile(path, original.subarray(0, original.length - 7));
  await assert.rejects(restoreBackup(path, key, restored));
  await assert.rejects(stat(restored), { code: "ENOENT" });
});

test("refuse a moving snapshot, a missing blob, a broken page cursor or a wrong namespace", async (t) => {
  const { dir, path } = await sandbox(t);
  const key = randomBytes(32);
  const data = sample(),
    moving = source(data);
  const originalGet = moving.get;
  moving.get = async (...args) => {
    const row = await originalGet(...args);
    data.get("progress/test.json").etag = "later";
    return row;
  };
  await assert.rejects(createBackup(moving, path, key), /changed/);
  await assert.rejects(verifyBackup(path, key));
  await assert.rejects(
    createBackup(
      { ...source(), get: async () => null },
      join(dir, "absent"),
      key,
    ),
    /changed/,
  );
  const broken = {
    list: async () => ({ blobs: [], hasMore: true, cursor: "same" }),
  };
  await assert.rejects(
    createBackup(broken, join(dir, "broken"), key),
    /cursor/,
  );
  await assert.rejects(
    createBackup(source(new Map()), join(dir, "wrong"), key),
    /Empty/,
  );
  await assert.rejects(
    createBackup(
      source(new Map([["feedback/../name", { body: "", etag: "a" }]])),
      join(dir, "bad"),
      key,
    ),
    /paths/,
  );
  await assert.rejects(
    createBackup(source(), join(import.meta.dirname, "private.300vault"), key),
    /outside/,
  );
});

test("a malformed JSON record is preserved and reported rather than silently discarded", async (t) => {
  const { path } = await sandbox(t);
  const bytes = sample();
  bytes.get("progress/test.json").body = "{";
  const summary = await createBackup(source(bytes), path, randomBytes(32));
  assert.equal(summary.invalidJson, 1);
  assert.equal(summary.objects, 1);
});

test("without an ETag, a second download must match even when the length is unchanged", async (t) => {
  const { path, dir } = await sandbox(t);
  const key = randomBytes(32),
    data = sample();
  data.get("progress/test.json").etag = null;
  const old = source(data);
  let reads = 0;
  old.get = async (pathname) => {
    reads++;
    return {
      statusCode: 200,
      stream: new Response(data.get(pathname).body).body,
      blob: { pathname, etag: "", contentType: "application/json" },
    };
  };
  const saved = await createBackup(old, path, key);
  assert.equal(reads, 2);
  assert.equal(saved.rechecked, 1);
  const original = old.get;
  old.get = async (pathname) => {
    const result = await original(pathname);
    data.get(pathname).body = '{"ids":{}}';
    return result;
  };
  await assert.rejects(createBackup(old, join(dir, "changed"), key), /changed/);
  const mismatch = sample();
  mismatch.get("progress/test.json").body = JSON.stringify({
    userCode: "unrelated",
    ids: [],
  });
  assert.equal(
    (await createBackup(source(mismatch), join(dir, "mismatch"), key))
      .invalidProgress,
    1,
  );
});

test("never write a key, encrypted snapshot, or recovery tree inside a checkout or its alias", async (t) => {
  const { dir, path } = await sandbox(t);
  const key = randomBytes(32);
  await createBackup(source(), path, key);
  const project = join(dir, "other-project");
  await mkdir(project);
  await writeFile(join(project, "package.json"), "{}");
  const alias = join(dir, "alias");
  await symlink(project, alias, "dir");
  for (const folder of [project, alias]) {
    const target = join(folder, "in-repo");
    const result = spawnSync(process.execPath, [script, "keygen", target], {
      env: {},
      encoding: "utf8",
    });
    assert.equal(result.status, 1);
    assert.equal(result.stdout, "");
    await assert.rejects(createBackup(source(), target, key), /outside/);
    await assert.rejects(restoreBackup(path, key, target), /outside/);
    await assert.rejects(stat(target), { code: "ENOENT" });
  }
});
