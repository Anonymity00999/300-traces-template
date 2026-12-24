import { localRead, localWrite, makePassport, PASSPORT_KEY } from "./reader-storage";

export const ACTIVITY_LABELS = {
  contribution: ["投稿", "Contribution submitted"],
  "contribution-status": ["投稿进度", "Contribution status"],
  feedback: ["反馈已送达", "Feedback received"],
  "follow-up": ["补充反馈", "Follow-up sent"],
  "feedback-status": ["查看来信进度", "Feedback status checked"],
  instruction: ["我的指令", "My instruction"],
  "instruction-step": ["指令进度", "Instruction progress"],
  "room-join": ["进入观影房", "Joined the screening room"],
  "room-message": ["观影房发言", "Posted in the screening room"],
  "clock-open": ["开启时钟彩蛋", "Revealed the clock animation"],
  "clock-reset": ["还原时钟", "Reset the clock"],
  "clock-pause": ["暂停时钟", "Paused the clock"],
  "clock-resume": ["继续时钟", "Resumed the clock"],
  "river-pause": ["暂停名字河流", "Paused the river of names"],
  "river-resume": ["继续名字河流", "Resumed the river of names"],
  encounter: ["随机遇见", "Drew a new trace"],
  date: ["浏览日期", "Selected a day"],
  language: ["切换语言", "Changed language"],
  film: ["切换放映平台", "Switched video platform"],
  "scratch-reset": ["还原刮画", "Reset the scratch card"],
  "scratch-open": ["揭开彩蛋", "Revealed a hidden film"],
  "history-import": ["导入足迹", "Imported reading history"],
  backup: ["备份足迹", "Saved a reading backup"],
  restore: ["取回足迹", "Restored reading history"],
  export: ["导出个人档案", "Exported personal archive"],
  opened: ["打开内容", "Opened an item"],
  captions: ["切换字幕", "Changed captions"],
  "audio-play": ["收听", "Played audio"],
  "audio-pause": ["暂停收听", "Paused audio"],
  // Historical entries only. Keep existing activity logs readable.
  "audio-download": ["曾下载过音频", "Previously downloaded audio"],
  "film-play": ["打开影像", "Opened a film"],
  "film-stop": ["关闭影像", "Closed a film"],
  "project": ["查看项目材料", "Opened project materials"],
  "film-post-open": ["打开知乎观影活动帖", "Opened the Zhihu film invitation"],
  "instructions-open": ["打开指令库", "Opened the instruction library"],
} as const;
export type ReaderActivity = {
  kind: keyof typeof ACTIVITY_LABELS;
  id?: string;
  at?: string;
  firstAt?: string;
  count?: number;
  status?: string;
  receipt?: string;
  rating?: number;
  title?: string;
  detail?: string;
};

// Aggregate only explicit actions. Never persist input fields, pointer events,
// private letter text, lookup secrets or room messages in the activity log.
const STORAGE = "300-traces-actions-v1";
const validPass = (pass: unknown): pass is string => typeof pass === "string" && /^[\w-]{16,80}$/.test(pass);
const limit = 768;
type Stored = { owner: string; event: ReaderActivity };
function time(value?: string) {
  return typeof value === "string" && Number.isFinite(Date.parse(value)) ? new Date(value).toISOString() : undefined;
}
function clean(entry: ReaderActivity): ReaderActivity | undefined {
  if (!entry || typeof entry.kind !== "string" || !Object.prototype.hasOwnProperty.call(ACTIVITY_LABELS, entry.kind)) return;
  const data: ReaderActivity = {kind:entry.kind};
  if (typeof entry.id === "string" && /^[\w.-]{1,128}$/.test(entry.id)) data.id = entry.id;
  if (typeof entry.receipt === "string" && /^[a-z0-9]{8}$/i.test(entry.receipt)) data.receipt = entry.receipt;
  if (typeof entry.status === "string" && /^[\w-]{1,32}$/.test(entry.status)) data.status = entry.status;
  if (entry.kind === "feedback" && Number.isInteger(entry.rating) && entry.rating! >= 1 && entry.rating! <= 5)
    data.rating = entry.rating;
  data.firstAt = time(entry.firstAt);
  data.at = time(entry.at);
  data.count = Number.isSafeInteger(entry.count) && entry.count! > 0 ? entry.count : 1;
  return data;
}
function read(): Stored[] {
  try {
    const raw = localRead(STORAGE);
    if (!raw || raw.length > 262144) return [];
    const rows = JSON.parse(raw);
    if (!Array.isArray(rows)) return [];
    return rows.slice(-limit).flatMap(item => {
      const event = clean(item?.event);
      return event && validPass(item?.owner) ? [{ owner: item.owner, event }] : [];
    });
  } catch { return []; }
}
export function ownActivities(pass: string): ReaderActivity[] {
  return validPass(pass) ? read().filter(row => row.owner === pass).map(row => row.event) : [];
}
// Other tabs may switch their active reading pass without changing this one.
let currentPass: string | undefined;
export function setActivityPass(pass: string) { currentPass = pass; }
export function activityPass() { return currentPass ?? localRead(PASSPORT_KEY); }
export function recordActivity(input: ReaderActivity, pass = activityPass()) {
  const event = clean(input);
  if (!validPass(pass) || !event) return;
  const rows = read();
  const index = rows.findIndex(({owner,event:e}) => owner === pass && e.kind === event.kind &&
    e.id === event.id && e.receipt === event.receipt && e.status === event.status);
  const prior = index < 0 ? undefined : rows.splice(index,1)[0].event;
  if (prior && (event.kind === "contribution-status" || (event.at && prior.at === event.at))) return;
  event.at ??= new Date().toISOString();
  event.firstAt = prior?.firstAt || prior?.at || event.at;
  event.count = (prior?.count || 0) + 1;
  rows.push({ owner: pass, event });
  // Bound the shared on-device history across passes as well as row count.
  let retained = rows.slice(-limit);
  let value = JSON.stringify(retained);
  while (value.length > 245760) {
    retained = retained.slice(32);
    value = JSON.stringify(retained);
  }
  localWrite(STORAGE, value);
}
export function recordStandaloneActivity(input: ReaderActivity) {
  let pass = localRead(PASSPORT_KEY);
  if (!validPass(pass)) {
    pass = makePassport();
    localWrite(PASSPORT_KEY, pass);
  }
  recordActivity(input, pass);
}
