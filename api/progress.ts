import { bodyOf, sendJson, validArchiveKey } from "./_archive.js";
import { contributionStore } from "../server/contribution-blob.js";
import { createProgressService } from "../server/progress-service.js";

const progress = createProgressService(contributionStore);

export default async function handler(req: any, res: any) {
  res.setHeader("cache-control", "no-store");
  if (req.method !== "POST") return sendJson(res, 405, { error: "只允许取回或保存足迹。" });
  const input = bodyOf(req);
  const key = input?.key;
  if (typeof key !== "string" || !validArchiveKey(key))
    return sendJson(res, 400, { error: "阅读凭证无效。" });
  try {
    const result = input.action === "read" ? await progress.read(key) : await progress.save(key, input);
    return sendJson(res, 200, result);
  } catch {
    return sendJson(res, 503, { error: "足迹暂时留在此设备。" });
  }
}
