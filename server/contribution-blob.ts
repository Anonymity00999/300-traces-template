import { get, list, put, BlobPreconditionFailedError } from "@vercel/blob";
import type { ContributionStore } from "./contribution-service.js";
function conflict(error: unknown) { return error instanceof BlobPreconditionFailedError || error instanceof Error && /already exists|already exist/i.test(error.message); }
export const contributionStore: ContributionStore = {
  async read<T>(path: string) {
    const result = await get(path, { access: "private", useCache: false });
    if (!result) return null;
    if (result.statusCode !== 200 || !result.stream) throw new Error("contribution_read_failed");
    return { value: JSON.parse(await new Response(result.stream).text()) as T, etag: result.blob.etag };
  },
  async create(path, value) {
    try { await put(path, JSON.stringify(value), { access: "private", addRandomSuffix: false, allowOverwrite: false, contentType: "application/json", cacheControlMaxAge: 60 }); return true; }
    catch (error) { if (conflict(error)) return false; throw error; }
  },
  async replace(path, value, etag) {
    try { await put(path, JSON.stringify(value), { access: "private", addRandomSuffix: false, allowOverwrite: true, ifMatch: etag, contentType: "application/json", cacheControlMaxAge: 60 }); return true; }
    catch (error) { if (conflict(error)) return false; throw error; }
  },
  async list<T>(prefix: string) {
    const records: T[] = []; let cursor: string | undefined;
    do { const page = await list({ prefix, limit: 1000, cursor });
      // Bound concurrent reads; a busy review page must not flood the store.
      for (let i = 0; i < page.blobs.length; i += 12) {
        const batch = await Promise.all(page.blobs.slice(i, i + 12).map(blob => contributionStore.read<T>(blob.pathname)));
        records.push(...batch.flatMap(record => record ? [record.value] : []));
      }
      cursor = page.hasMore ? page.cursor : undefined;
    } while (cursor);
    return records;
  },
};
