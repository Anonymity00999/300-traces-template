import assert from "node:assert/strict";
import { registerHooks } from "node:module";

// Exercise both HTTP routes and their real storage adapter against an isolated store.
const fakeBlob = {
  data: new Map(),
  version: 0,
  reads: 0,
  lists: 0,
  async get(path, options) {
    assert.equal(options.access, "private");
    assert.equal(options.useCache, false);
    this.reads++;
    const entry = this.data.get(path);
    return entry
      ? { statusCode: 200, stream: new Response(entry.body).body, blob: { etag: entry.etag } }
      : null;
  },
  async put(path, body, options) {
    assert.equal(options.access, "private");
    assert.equal(options.addRandomSuffix, false);
    if (this.fail) throw new Error("private storage error");
    const previous = this.data.get(path);
    if (options.allowOverwrite ? !options.ifMatch || options.ifMatch !== previous?.etag : previous)
      throw new Error("already exists");
    this.data.set(path, { body, etag: String(++this.version) });
  },
  async list({ prefix, limit, cursor }) {
    this.lists++;
    const start = Number(cursor || 0);
    const paths = [...this.data.keys()].filter((path) => path.startsWith(prefix)).sort();
    const blobs = paths.slice(start, start + limit).map((pathname) => ({ pathname }));
    return { blobs, hasMore: start + limit < paths.length, cursor: String(start + limit) };
  },
};
globalThis.testFeedbackBlob = fakeBlob;
const source = `
  const store = globalThis.testFeedbackBlob;
  export const get = store.get.bind(store), put = store.put.bind(store), list = store.list.bind(store);
  export const del = () => { throw Error("unexpected delete") };
  export class BlobPreconditionFailedError extends Error {}
`;
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === "@vercel/blob")
      return { shortCircuit: true, url: "data:text/javascript," + encodeURIComponent(source) };
    if (specifier.startsWith(".") && specifier.endsWith(".js") && context.parentURL?.endsWith(".ts"))
      return next(specifier.slice(0, -3) + ".ts", context);
    return next(specifier, context);
  },
});
const { default: submit } = await import("../api/guestbook.ts");
const { default: admin } = await import("../api/admin.ts");
const key = crypto.randomUUID();
process.env.ARCHIVE_ADMIN_KEY = key;
export { admin, submit, key, fakeBlob };
