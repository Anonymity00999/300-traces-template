import { list } from "@vercel/blob";
import { bodyOf, readJson, sendJson, softSubmissionRateLimited, validArchiveKey } from "./_archive.js";

import { safeWitness } from "../app/participant-data.js";
import { ownContributionRecords } from "../server/contribution-handlers.js";

type Submission = Record<string, unknown> & { id: string; createdAt: string; participantKey?: string };

// Old forms predate the private receipt index. Only read them on explicit
// request. Bound memory and fan-out, retaining no rows from other readers.
async function earlier(key: string) {
  const own: Submission[] = [];
  let truncated = false;
  for (const prefix of ["submissions/pending/", "submissions/approved/", "submissions/not-used/", "contributions/v1/records/"]) {
    let cursor: string | undefined;
    do {
      const page = await list({ prefix, limit: 1000, cursor });
      for (let i = 0; i < page.blobs.length; i += 6) {
        const batch = await Promise.all(page.blobs.slice(i, i + 6).map(blob => readJson<Submission>(blob.pathname)));
        for (const item of batch) {
          if (item && item.participantKey === key && item.recordKind !== "feedback" && item.recordKind !== "guestbook") {
            own.push(item);
            if (own.length > 500) {
              own.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
              own.length = 500;
              truncated = true;
            }
          }
        }
      }
      cursor = page.hasMore ? page.cursor : undefined;
    } while (cursor);
  }
  return { records: own, truncated };
}

export default async function handler(req: any, res: any) {
  res.setHeader("Cache-Control", "private, no-store");
  if (req.method === "OPTIONS") return sendJson(res, 204, {});
  if (req.method !== "POST") return sendJson(res, 405, { error: "只允许取回自己的足迹与见证。" });
  if (softSubmissionRateLimited(req)) { res.setHeader("retry-after", "600"); return sendJson(res, 429, { error: "请让这份资料停一会儿，再继续取回。" }); }
  const input = bodyOf(req);
  const key = input.key;
  if (!validArchiveKey(key)) return sendJson(res, 400, { error: "阅读凭证无效。" });
  try {
    const indexed = await ownContributionRecords(key as string);
    let complete = true;
    let older: Submission[] = [];
    if (input.includeEarlier === true) {
      try {
        const history = await earlier(key as string);
        older = history.records;
        complete = !history.truncated;
      }
      catch { complete = false; }
    }
    const byId = new Map<string, Record<string, string>>();
    for (const item of [...older, ...indexed]) {
      if (item.participantKey === key && typeof item.id === "string")
        byId.set(item.id, safeWitness(item));
    }
    const records = [...byId.values()].sort((a,b) => (a.createdAt || "").localeCompare(b.createdAt || ""));
    return sendJson(res, 200, {
      schemaVersion: 2,
      complete,
      exportedAt: new Date().toISOString(),
      project: "300 traces / 300条痕迹",
      scope: "participant-self-export",
      privacy: "Only records linked to this anonymous reading pass are included. No private review fields or media bytes are included.",
      records,
    });
  } catch {
    return sendJson(res, 503, { error: "自己的见证暂时没有取回；本机留下的资料仍然可以下载。" });
  }
}
