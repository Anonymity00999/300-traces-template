"use client";

import { FormEvent, useMemo, useState } from "react";
import { TRACE_DATA, TYPE_LABELS, type TraceType } from "./data/traces-admin";
import {
  DEFAULT_CONTENT_ORDER,
  normalizeContentOrder,
  type ManagedContentId,
  type RelatedLink,
  type RelatedLinkKind,
} from "./data/site-settings";
import { defaultPageCopy } from "./page-copy";
import { archiveRequest } from "./archive-service";

type TextBlock = Record<string, string | undefined>;
type Settings = {
  zh?: TextBlock;
  en?: TextBlock;
  backgroundOpacity?: number;
  vimeoUrl?: string;
  zhihuVideoUrl?: string;
  bilibiliVideoUrl?: string;
  contentOrder?: string[];
  relatedLinks?: RelatedLink[];
};
type RecordKind = "witness" | "guestbook" | "event" | "media";
type Submission = {
  id: string;
  recordKind?: RecordKind;
  url?: string;
  date?: string;
  sourceLabel?: string;
  publishedAt?: string;
  title?: string;
  excerpt?: string;
  reason?: string;
  message?: string;
  name?: string;
  createdAt: string;
  type?: TraceType;
  kind?: "image" | "audio";
  caption?: string;
  media?: { pathname: string; contentType: string; bytes: number; durationSeconds?: number };
  metadata?: {
    status: "fetched" | "unavailable" | "not-html";
    fetchedAt: string;
    sourceDomain: string;
    finalUrl?: string;
    title?: string;
    excerpt?: string;
    publishedAt?: string;
    siteName?: string;
  };
  status: "pending" | "approved" | "not-used";
  sourceRegion?: "global" | "mainland";
};
type Feedback = {
  id: string;
  recordKind: "feedback";
  rating?: number;
  message?: string;
  contact?: string;
  createdAt: string;
  status: "received";
};
type LibraryEntry = {
  id: string;
  recordKind: RecordKind;
  title: string;
  excerpt: string;
  url?: string;
  date?: string;
  type?: TraceType;
  kind?: "image" | "audio";
  state: "原有档案" | "等待审核" | "已接住";
};

function recordKindLabel(item: Pick<Submission, "recordKind" | "kind">) {
  if (item.recordKind === "guestbook") return "留言";
  if (item.recordKind === "event") return "当天事件";
  if (item.recordKind === "media") return item.kind === "audio" ? "参与者声音" : "参与者照片";
  return "参考见证";
}

function toLibraryEntry(entry: Submission, state: LibraryEntry["state"]): LibraryEntry {
  if (entry.recordKind === "guestbook")
    return {
      id: entry.id,
      recordKind: "guestbook",
      title: entry.name || "匿名留言",
      excerpt: entry.message || "",
      date: entry.createdAt,
      state,
    };
  if (entry.recordKind === "event")
    return {
      id: entry.id,
      recordKind: "event",
      title: entry.title || entry.url || "未命名当天事件",
      excerpt: entry.excerpt || "",
      url: entry.url,
      date: entry.date,
      state,
    };
  if (entry.recordKind === "media")
    return {
      id: entry.id,
      recordKind: "media",
      title: entry.title || recordKindLabel(entry),
      excerpt: entry.caption || "",
      url: entry.url,
      date: entry.publishedAt,
      kind: entry.kind,
      state,
    };
  return {
    id: entry.id,
    recordKind: "witness",
    title: entry.title || entry.url || "未命名参考",
    excerpt: entry.excerpt || "",
    url: entry.url,
    date: entry.publishedAt,
    type: entry.type,
    state,
  };
}

function metadataNote(metadata: Submission["metadata"]) {
  if (!metadata) return "";
  if (metadata.status === "fetched") return "链接已自动整理；请核对识别出的标题、摘要和日期。";
  if (metadata.status === "not-html") return "链接指向的不是网页；请手动核对标题和来源。";
  return "链接暂时没有读到页面信息；请手动核对标题、摘要和日期。";
}

type LinkGroup = { key: string; activityId?: string; links: RelatedLink[] };

function linkGroupsFrom(links: RelatedLink[]): LinkGroup[] {
  return Array.from(
    links
      .reduce((groups, link) => {
        const key = link.activityId || `single-${link.id}`;
        const group = groups.get(key) || { key, activityId: link.activityId, links: [] as RelatedLink[] };
        group.links.push(link);
        groups.set(key, group);
        return groups;
      }, new Map<string, LinkGroup>())
      .values(),
  );
}

function currentEditableCopy(locale: "zh" | "en", overrides: TextBlock | undefined) {
  const defaults = defaultPageCopy(locale, TRACE_DATA.length) as Record<string, string>;
  return Object.fromEntries(
    Object.keys(defaults).map((name) => [name, overrides?.[name] ?? defaults[name]]),
  );
}

export function ArchiveWorkspace() {
  const [key, setKey] = useState("");
  const [ready, setReady] = useState(false);
  const [pending, setPending] = useState<Submission[]>([]);
  const [approved, setApproved] = useState<Submission[]>([]);
  const [feedback, setFeedback] = useState<Feedback[]>([]);
  const [settings, setSettings] = useState<Settings>({});
  const [links, setLinks] = useState<RelatedLink[]>([]);
  const [contentOrder, setContentOrder] = useState<ManagedContentId[]>(DEFAULT_CONTENT_ORDER);
  const [linkDraft, setLinkDraft] = useState<{
    kind: RelatedLinkKind;
    activityId: string;
    activityRole: "activity" | "related";
    titleZh: string;
    titleEn: string;
    url: string;
    noteZh: string;
    noteEn: string;
  }>({
    kind: "work",
    activityId: "",
    activityRole: "activity",
    titleZh: "",
    titleEn: "",
    url: "",
    noteZh: "",
    noteEn: "",
  });
  const [layoutSaved, setLayoutSaved] = useState(false);
  const [media, setMedia] = useState<{ image: string | null; audio: string | null }>({
    image: null,
    audio: null,
  });
  const [message, setMessage] = useState("");
  const [saved, setSaved] = useState(false);
  const [backupBusy, setBackupBusy] = useState(false);
  const [query, setQuery] = useState("");
  const [libraryState, setLibraryState] = useState<"all" | LibraryEntry["state"]>("all");
  const [reviewTypes, setReviewTypes] = useState<Record<string, TraceType>>({});

  async function open(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage("正在打开审核台…");
    try {
      const headers = { "x-archive-admin-key": key };
      const globalResult = await archiveRequest("/api/admin", { headers });
      const data = await globalResult.json();
      if (!globalResult.ok) return setMessage(data.error || "无法打开工作台。");
      const [communityResult, regionalCommunityResult, copy, atmosphere] = await Promise.all([
        archiveRequest("/api/community").then((result) => result.json()),
        Promise.resolve({ traces: [], guestbook: [], events: [], media: [] }),
        archiveRequest("/api/site-settings").then((result) => result.json()),
        archiveRequest("/api/atmosphere").then((result) => result.json()),
      ]);
      const approvedByKey = new Map<string, Submission>();
      const addApproved = (item: Submission) => {
        const recordKind = item.recordKind || "witness";
        const itemKey = `${recordKind}:${item.id || item.url || item.createdAt}`;
        approvedByKey.set(itemKey, item);
      };
      [...(communityResult.traces || []), ...(regionalCommunityResult.traces || [])].forEach(addApproved);
      [...(communityResult.guestbook || []), ...(regionalCommunityResult.guestbook || [])].forEach(
        addApproved,
      );
      [...(communityResult.events || []), ...(regionalCommunityResult.events || [])].forEach(addApproved);
      [...(communityResult.media || []), ...(regionalCommunityResult.media || [])].forEach(addApproved);
      setPending([
        ...(data.submissions || []).map((item: Submission) => ({
          ...item,
          sourceRegion: item.sourceRegion ?? "global",
        })),
      ]);
      setFeedback(Array.isArray(data.feedback) ? data.feedback : []);
      setApproved([...approvedByKey.values()]);
      setSettings(copy);
      setLinks(Array.isArray(copy.relatedLinks) ? copy.relatedLinks : []);
      setContentOrder(normalizeContentOrder(copy.contentOrder));
      setMedia(atmosphere);
      setReady(true);
      setMessage("");
    } catch {
      setMessage("审核台暂时没有接住，请检查网络后再试；资料没有改变。");
    }
  }

  async function review(id: string, action: "approve" | "decline") {
    setMessage(action === "approve" ? "正在把这条资料接住…" : "正在把这条资料放回…");
    try {
      const response = await archiveRequest("/api/admin", {
        method: "POST",
        headers: { "content-type": "application/json", "x-archive-admin-key": key },
        body: JSON.stringify({ id, action, type: reviewTypes[id] ?? "article" }),
      });
      const data = await response.json();
      if (!response.ok) return setMessage(data.error || "暂时无法处理；这条资料没有改变。请再试一次。");
      await open({ preventDefault() {} } as FormEvent<HTMLFormElement>);
      setMessage(action === "approve" ? "这条资料已经接住。" : "这条资料已暂不采用。");
    } catch {
      setMessage("审核入口暂时没有接住；这条资料没有改变。请再试一次。");
    }
  }

  async function deleteRecord(id: string) {
    if (!window.confirm("删除这条资料？删除后它不会再出现在阅读页或审核台中。")) return;
    setMessage("正在删除这条资料…");
    try {
      const response = await archiveRequest("/api/admin", {
        method: "POST",
        headers: { "content-type": "application/json", "x-archive-admin-key": key },
        body: JSON.stringify({ id, action: "delete" }),
      });
      const data = await response.json();
      if (!response.ok) return setMessage(data.error || "暂时无法删除；这条资料没有改变。请再试一次。");
      await open({ preventDefault() {} } as FormEvent<HTMLFormElement>);
      setMessage("这条资料已经删除。");
    } catch {
      setMessage("删除入口暂时没有接住；这条资料没有改变。请再试一次。");
    }
  }

  async function saveCopy(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const block = (locale: "zh" | "en") =>
      Object.fromEntries(
        Object.keys(defaultPageCopy(locale, TRACE_DATA.length)).map((name) => [
          name,
          String(form.get(`${locale}.${name}`) || ""),
        ]),
      );
    const response = await archiveRequest("/api/site-settings", {
      method: "POST",
      headers: { "content-type": "application/json", "x-archive-admin-key": key },
      body: JSON.stringify({
        ...settings,
        zh: block("zh"),
        en: block("en"),
        vimeoUrl: String(form.get("vimeoUrl") || ""),
        zhihuVideoUrl: String(form.get("zhihuVideoUrl") || ""),
        bilibiliVideoUrl: String(form.get("bilibiliVideoUrl") || ""),
        backgroundOpacity: Number(form.get("backgroundOpacity")),
      }),
    });
    const data = await response.json();
    if (!response.ok) return setMessage(data.error || "暂时无法保存文字。");
    setSettings(data);
    setSaved(true);
    setMessage("文字已经保存到阅读页。");
  }

  function updateLink(id: string, patch: Partial<RelatedLink>) {
    setLinks((current) => current.map((link) => (link.id === id ? { ...link, ...patch } : link)));
    setLayoutSaved(false);
  }

  function removeLink(id: string) {
    setLinks((current) => current.filter((link) => link.id !== id));
    setLayoutSaved(false);
    setMessage("链接已从待保存的公开列表移除；保存后才会从阅读页消失。");
  }

  function moveContent(index: number, delta: number) {
    setContentOrder((current) => {
      const nextIndex = index + delta;
      if (nextIndex < 0 || nextIndex >= current.length) return current;
      const next = [...current];
      [next[index], next[nextIndex]] = [next[nextIndex], next[index]];
      return next;
    });
    setLayoutSaved(false);
  }

  function moveLinkGroup(keyToMove: string, delta: number) {
    setLinks((current) => {
      const groups = linkGroupsFrom(current);
      const index = groups.findIndex((group) => group.key === keyToMove);
      const nextIndex = index + delta;
      if (index < 0 || nextIndex < 0 || nextIndex >= groups.length) return current;
      [groups[index], groups[nextIndex]] = [groups[nextIndex], groups[index]];
      return groups.flatMap((group) => group.links);
    });
    setLayoutSaved(false);
  }

  function moveLinkWithinGroup(groupKey: string, linkId: string, delta: number) {
    setLinks((current) => {
      const groups = linkGroupsFrom(current);
      const group = groups.find((candidate) => candidate.key === groupKey);
      if (!group) return current;
      const index = group.links.findIndex((link) => link.id === linkId);
      const nextIndex = index + delta;
      if (index < 0 || nextIndex < 0 || nextIndex >= group.links.length) return current;
      [group.links[index], group.links[nextIndex]] = [group.links[nextIndex], group.links[index]];
      return groups.flatMap((candidate) => candidate.links);
    });
    setLayoutSaved(false);
  }

  function addLink() {
    const titleZh = linkDraft.titleZh.trim();
    const titleEn = linkDraft.titleEn.trim();
    const url = linkDraft.url.trim();
    try {
      const parsed = new URL(url);
      if ((parsed.protocol !== "http:" && parsed.protocol !== "https:") || (!titleZh && !titleEn))
        throw new Error();
    } catch {
      return setMessage("请留下一个 http 或 https 链接，并至少填写一种语言的标题。");
    }
    const activityId = linkDraft.activityId.trim();
    setLinks((current) => [
      ...current,
      {
        id: `link-${Date.now()}`,
        kind: linkDraft.kind,
        ...(activityId ? { activityId, activityRole: linkDraft.activityRole } : {}),
        titleZh: titleZh || titleEn,
        titleEn: titleEn || titleZh,
        url,
        noteZh: linkDraft.noteZh.trim(),
        noteEn: linkDraft.noteEn.trim(),
        enabled: true,
      },
    ]);
    setLinkDraft({
      kind: "work",
      activityId: "",
      activityRole: "activity",
      titleZh: "",
      titleEn: "",
      url: "",
      noteZh: "",
      noteEn: "",
    });
    setLayoutSaved(false);
    setMessage("链接已经放入待保存的版面。");
  }

  async function saveLayout() {
    setMessage("");
    const response = await archiveRequest("/api/site-settings", {
      method: "POST",
      headers: { "content-type": "application/json", "x-archive-admin-key": key },
      body: JSON.stringify({ ...settings, contentOrder, relatedLinks: links }),
    });
    const data = await response.json();
    if (!response.ok) return setMessage(data.error || "暂时无法保存链接与版面顺序。");
    setSettings(data);
    setLinks(Array.isArray(data.relatedLinks) ? data.relatedLinks : []);
    setContentOrder(normalizeContentOrder(data.contentOrder));
    setLayoutSaved(true);
    setMessage("链接与版面顺序已经保存到阅读页。");
  }

  async function upload(kind: "image" | "audio", file?: File) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      const response = await archiveRequest("/api/atmosphere", {
        method: "POST",
        headers: { "content-type": "application/json", "x-archive-admin-key": key },
        body: JSON.stringify({ kind, dataUrl: reader.result }),
      });
      const data = await response.json();
      if (!response.ok) return setMessage(data.error || "暂时无法上传。");
      setMedia(await archiveRequest("/api/atmosphere").then((result) => result.json()));
      setMessage("背景已经被接住。");
    };
    reader.readAsDataURL(file);
  }

  async function removeMedia(kind: "image" | "audio") {
    const response = await archiveRequest("/api/atmosphere", {
      method: "POST",
      headers: { "content-type": "application/json", "x-archive-admin-key": key },
      body: JSON.stringify({ kind, remove: true }),
    });
    if (!response.ok) return setMessage("暂时无法调整背景。");
    setMedia(await archiveRequest("/api/atmosphere").then((result) => result.json()));
    setMessage("背景已被暂时隐去。");
  }

  async function downloadBackup() {
    setBackupBusy(true);
    setMessage("");
    try {
      const response = await archiveRequest("/api/backup", { headers: { "x-archive-admin-key": key } });
      const data = await response.json();
      if (!response.ok) return setMessage(data.error || "暂时无法留下备份。");
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `300-traces-backup-${new Date().toISOString().slice(0, 10)}.json`;
      link.click();
      URL.revokeObjectURL(url);
      setMessage("资料库备份已经下载，也在云端留下了一份副本。");
    } catch {
      setMessage("备份暂时没有完成，请稍后再试。");
    } finally {
      setBackupBusy(false);
    }
  }

  async function restoreBackup(file?: File) {
    if (!file) return;
    if (!window.confirm("这会把备份中的资料补回当前资料库，不会删除现在已有的资料。继续吗？")) return;
    setBackupBusy(true);
    setMessage("正在把资料接回来…");
    try {
      const snapshot = JSON.parse(await file.text());
      const response = await archiveRequest("/api/backup", {
        method: "POST",
        headers: { "content-type": "application/json", "x-archive-admin-key": key },
        body: JSON.stringify({ action: "restore", snapshot }),
      });
      const data = await response.json();
      if (!response.ok) return setMessage(data.error || "暂时无法恢复备份。");
      const restoreMessage = data.message || "备份已经恢复。";
      await open({ preventDefault() {} } as FormEvent<HTMLFormElement>);
      setMessage(restoreMessage);
    } catch {
      setMessage("这份备份无法读取，资料库没有被改动。");
    } finally {
      setBackupBusy(false);
    }
  }

  const library = useMemo<LibraryEntry[]>(
    () => [
      ...TRACE_DATA.map((trace) => ({
        id: trace.sourceId,
        recordKind: "witness" as const,
        title: trace.title,
        excerpt: trace.excerpt,
        url: trace.sourceUrl,
        date: trace.createdAt,
        type: trace.type,
        state: "原有档案" as const,
      })),
      ...approved.map((entry) => toLibraryEntry(entry, "已接住")),
      ...pending.map((entry) => toLibraryEntry(entry, "等待审核")),
    ],
    [approved, pending],
  );
  const visible = library.filter(
    (entry) =>
      (libraryState === "all" || entry.state === libraryState) &&
      `${entry.title} ${entry.excerpt} ${entry.url || ""}`.toLowerCase().includes(query.toLowerCase()),
  );
  const zh = currentEditableCopy("zh", settings.zh);
  const en = currentEditableCopy("en", settings.en);
  const contentLabels: Record<ManagedContentId, string> = {
    period: "时间层",
    encounter: "随机遇见",
    participation: "提交见证",
    recent: "实时新增",
    secondary: "友情链接",
  };
  const linkGroups = linkGroupsFrom(links);
  const activePending = pending.filter((item) => (item.recordKind || "witness") === "witness");
  const legacyPending = pending.filter((item) => (item.recordKind || "witness") !== "witness");

  return (
    <main className="workspace-shell">
      <p className="eyebrow">300 traces · review workspace</p>
      <h1>审核台</h1>
      <p className="workspace-intro">审核、版面、文字与备份。</p>
      {!ready ? (
        <form className="workspace-unlock" onSubmit={open}>
          <label>
            审核钥匙
            <input type="password" value={key} onChange={(event) => setKey(event.target.value)} />
          </label>
          <button className="open-button" type="submit">
            打开工作台
          </button>
          {message && <p className="notice">{message}</p>}
        </form>
      ) : (
        <>
          <div className="workspace-summary">
            <span>原有档案 {TRACE_DATA.length}</span>
            <span>等待审核 {pending.length}</span>
            <span>已接住 {approved.length}</span>
            <span>反馈 {feedback.length}</span>
          </div>
          <details className="workspace-section">
            <summary>
              反馈 <span>{feedback.length}</span>
            </summary>
            {feedback.length ? (
              <div className="review-list">
                {feedback.map((item) => (
                  <article key={item.id}>
                    <p>{new Date(item.createdAt).toLocaleString("zh-CN")}</p>
                    <p>
                      {"★".repeat(item.rating || 0)}
                      {"☆".repeat(5 - (item.rating || 0))}
                    </p>
                    {item.message && <p>“{item.message}”</p>}
                    {item.contact && <p>{item.contact}</p>}
                  </article>
                ))}
              </div>
            ) : (
              <p className="workspace-empty">还没有收到反馈。</p>
            )}
          </details>
          <details className="workspace-section" open>
            <summary>
              待审核的见证 <span>{activePending.length}</span>
            </summary>
            {activePending.length ? (
              <div className="review-list">
                {activePending.map((item) => {
                  const kind = item.recordKind || "witness";
                  return (
                    <article key={item.id}>
                      <p>
                        {recordKindLabel(item)} ·{" "}
                        {kind === "event"
                          ? item.date || "未留下日期"
                          : kind === "guestbook"
                            ? item.createdAt
                            : item.publishedAt || item.createdAt}
                      </p>
                      {kind === "guestbook" && (
                        <>
                          <h2>{item.name || "匿名"}</h2>
                          <p>“{item.message}”</p>
                        </>
                      )}
                      {kind === "event" && (
                        <>
                          <h2>{item.title || item.url}</h2>
                          {item.excerpt && <p>“{item.excerpt}”</p>}
                          {item.reason && <p className="admin-reason">{item.reason}</p>}
                          {item.metadata && (
                            <p className="admin-auto-note">
                              {metadataNote(item.metadata)}
                              {item.metadata.sourceDomain ? ` · ${item.metadata.sourceDomain}` : ""}
                            </p>
                          )}
                          {item.sourceLabel && <p>{item.sourceLabel}</p>}
                          {item.url && (
                            <a href={item.url} target="_blank" rel="noreferrer">
                              查看事件来源 ↗
                            </a>
                          )}
                        </>
                      )}
                      {kind === "media" && (
                        <>
                          <h2>{recordKindLabel(item)}</h2>
                          {item.title && <p>{item.title}</p>}
                          {item.caption && <p>“{item.caption}”</p>}
                          <p className="admin-reason">
                            文件已暂存；接住后才会出现在近来的见证里。
                            {item.media?.bytes ? ` · ${Math.round(item.media.bytes / 1024)} KB` : ""}
                          </p>
                        </>
                      )}
                      {kind === "witness" && (
                        <>
                          <h2>{item.title || item.url}</h2>
                          {item.excerpt && <p>“{item.excerpt}”</p>}
                          {item.reason && <p className="admin-reason">{item.reason}</p>}
                          {item.metadata && (
                            <p className="admin-auto-note">
                              {metadataNote(item.metadata)}
                              {item.metadata.sourceDomain ? ` · ${item.metadata.sourceDomain}` : ""}
                            </p>
                          )}
                          {item.url && (
                            <a href={item.url} target="_blank" rel="noreferrer">
                              查看原文 ↗
                            </a>
                          )}
                          <label className="review-type">
                            让它以
                            <select
                              value={reviewTypes[item.id] ?? "article"}
                              onChange={(event) =>
                                setReviewTypes((types) => ({
                                  ...types,
                                  [item.id]: event.target.value as TraceType,
                                }))
                              }
                            >
                              <option value="idea">想法</option>
                              <option value="article">文章</option>
                              <option value="answer">回答</option>
                            </select>
                            的方式被遇见
                          </label>
                        </>
                      )}
                      <div>
                        <button
                          className="open-button"
                          onClick={() => review(item.id, "approve")}
                          type="button"
                        >
                          接住并加入
                        </button>
                        <button
                          className="read-button"
                          onClick={() => review(item.id, "decline")}
                          type="button"
                        >
                          暂不采用
                        </button>
                        <button
                          className="read-button danger-button"
                          onClick={() => void deleteRecord(item.id)}
                          type="button"
                        >
                          删除
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            ) : (
              <p className="workspace-empty">此刻没有等待中的见证。</p>
            )}
          </details>
          {legacyPending.length > 0 && (
            <details className="workspace-section legacy-review-section">
              <summary>
                兼容存档（旧入口） <span>{legacyPending.length}</span>
              </summary>
              <p className="workspace-empty">
                这些记录保留在资料库与备份中，但不再对应当前阅读页的公开入口。
              </p>
              <div className="review-list">
                {legacyPending.map((item) => {
                  const kind = item.recordKind || "witness";
                  return (
                    <article key={item.id}>
                      <p>
                        {recordKindLabel(item)} ·{" "}
                        {kind === "event"
                          ? item.date || "未留下日期"
                          : kind === "guestbook"
                            ? item.createdAt
                            : item.publishedAt || item.createdAt}
                      </p>
                      <h2>{item.title || item.name || recordKindLabel(item)}</h2>
                      {item.excerpt && <p>“{item.excerpt}”</p>}
                      {item.message && <p>“{item.message}”</p>}
                      {item.caption && <p>“{item.caption}”</p>}
                      {item.url && (
                        <a href={item.url} target="_blank" rel="noreferrer">
                          穿梭 ↗
                        </a>
                      )}
                      <div>
                        <button
                          className="read-button"
                          onClick={() => review(item.id, "decline")}
                          type="button"
                        >
                          暂不采用
                        </button>
                        <button
                          className="read-button danger-button"
                          onClick={() => void deleteRecord(item.id)}
                          type="button"
                        >
                          删除
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            </details>
          )}
          <details className="workspace-section">
            <summary>
              资料库 <span>{library.length}</span>
            </summary>
            <div className="library-tools">
              <input
                aria-label="搜索资料库"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="搜索标题、留言、摘录或链接"
              />
              <div className="filter-row">
                {(["all", "原有档案", "等待审核", "已接住"] as const).map((item) => (
                  <button
                    key={item}
                    type="button"
                    className={`filter-button ${libraryState === item ? "is-active" : ""}`}
                    onClick={() => setLibraryState(item)}
                  >
                    {item === "all" ? "全部" : item}
                  </button>
                ))}
              </div>
              <p>{visible.length} 条正在此处。</p>
            </div>
            <section className="library-list">
              {visible.map((entry) => (
                <article key={`${entry.state}-${entry.recordKind}-${entry.id}`}>
                  <div>
                    <p className="library-meta">
                      {entry.state} · {recordKindLabel(entry)}
                      {entry.type ? ` · ${TYPE_LABELS[entry.type]}` : ""}
                      {entry.date ? ` · ${entry.date}` : ""}
                    </p>
                    <h2>{entry.title}</h2>
                    {entry.excerpt && <p>“{entry.excerpt}”</p>}
                  </div>
                  <div className="library-actions">
                    {entry.url && (
                      <a href={entry.url} target="_blank" rel="noreferrer">
                        穿梭 ↗
                      </a>
                    )}
                    {entry.state !== "原有档案" && (
                      <button
                        className="read-button danger-button"
                        type="button"
                        onClick={() => void deleteRecord(entry.id)}
                      >
                        删除
                      </button>
                    )}
                  </div>
                </article>
              ))}
            </section>
          </details>
          <details className="workspace-section">
            <summary>备份</summary>
            <section className="media-panel">
              <p>待审核、已接住、暂不采用的资料，以及阅读页设置。</p>
              <button
                className="open-button"
                type="button"
                onClick={() => void downloadBackup()}
                disabled={backupBusy}
              >
                {backupBusy ? "正在接住备份…" : "下载一份资料库备份"}
              </button>
              <label>
                从备份恢复（只补回缺少的资料）
                <input
                  type="file"
                  accept="application/json,.json"
                  disabled={backupBusy}
                  onChange={(event) => void restoreBackup(event.target.files?.[0])}
                />
              </label>
            </section>
          </details>
          <details className="workspace-section">
            <summary>
              前台内容{" "}
              <span>
                {links.length} 条友情链接 · {linkGroups.length} 组
              </span>
            </summary>
            <section className="layout-panel">
              <p>这里仅保留当前阅读页的区块与友情链接；旧入口资料仍在资料库和备份中，不会被删除。</p>
              <div className="content-order-list">
                <h3>区块顺序</h3>
                {contentOrder.map((id, index) => (
                  <div className="content-order-row" key={id}>
                    <span>{index + 1}</span>
                    <strong>{contentLabels[id]}</strong>
                    <button
                      className="read-button"
                      type="button"
                      aria-label={`将${contentLabels[id]}上移`}
                      disabled={index === 0}
                      onClick={() => moveContent(index, -1)}
                    >
                      ↑
                    </button>
                    <button
                      className="read-button"
                      type="button"
                      aria-label={`将${contentLabels[id]}下移`}
                      disabled={index === contentOrder.length - 1}
                      onClick={() => moveContent(index, 1)}
                    >
                      ↓
                    </button>
                  </div>
                ))}
              </div>
              <div className="link-editor">
                <h3>新增友情链接</h3>
                <p className="admin-auto-note">
                  同一场相遇使用同一个关联组编号；主入口与相关链接会在阅读页合并显示。
                </p>
                <div className="link-editor-grid">
                  <label>
                    归类
                    <select
                      value={linkDraft.kind}
                      onChange={(event) =>
                        setLinkDraft((current) => ({
                          ...current,
                          kind: event.target.value as RelatedLinkKind,
                        }))
                      }
                    >
                      <option value="work">以前的作品</option>
                      <option value="community">社区创作</option>
                    </select>
                  </label>
                  <label>
                    中文标题
                    <input
                      value={linkDraft.titleZh}
                      onChange={(event) =>
                        setLinkDraft((current) => ({ ...current, titleZh: event.target.value }))
                      }
                    />
                  </label>
                  <label>
                    English title
                    <input
                      value={linkDraft.titleEn}
                      onChange={(event) =>
                        setLinkDraft((current) => ({ ...current, titleEn: event.target.value }))
                      }
                    />
                  </label>
                  <label className="link-editor-wide">
                    链接
                    <input
                      type="url"
                      placeholder="https://"
                      value={linkDraft.url}
                      onChange={(event) =>
                        setLinkDraft((current) => ({ ...current, url: event.target.value }))
                      }
                    />
                  </label>
                  <label>
                    关联组编号（选填）
                    <input
                      value={linkDraft.activityId}
                      onChange={(event) =>
                        setLinkDraft((current) => ({ ...current, activityId: event.target.value }))
                      }
                      placeholder="例如 sooon-ai"
                    />
                  </label>
                  <label>
                    组内位置
                    <select
                      value={linkDraft.activityRole}
                      onChange={(event) =>
                        setLinkDraft((current) => ({
                          ...current,
                          activityRole: event.target.value === "related" ? "related" : "activity",
                        }))
                      }
                    >
                      <option value="activity">主入口</option>
                      <option value="related">相关链接</option>
                    </select>
                  </label>
                  <label>
                    中文说明（选填）
                    <textarea
                      rows={2}
                      value={linkDraft.noteZh}
                      onChange={(event) =>
                        setLinkDraft((current) => ({ ...current, noteZh: event.target.value }))
                      }
                    />
                  </label>
                  <label>
                    English note (optional)
                    <textarea
                      rows={2}
                      value={linkDraft.noteEn}
                      onChange={(event) =>
                        setLinkDraft((current) => ({ ...current, noteEn: event.target.value }))
                      }
                    />
                  </label>
                </div>
                <button className="open-button" type="button" onClick={addLink}>
                  加入待保存的链接
                </button>
              </div>
              {links.length > 0 && (
                <div className="link-editor existing-link-groups">
                  <h3>相遇组与二级链接 · {links.length}</h3>
                  <p className="admin-auto-note">
                    上移或下移整组会一起移动主入口与二级链接；展开单条后可精确修改、调整组内顺序或隐藏。
                  </p>
                  {linkGroups.map((group, groupIndex) => {
                    const primary =
                      group.links.find((link) => link.activityRole === "activity") || group.links[0];
                    const title = primary.titleZh || primary.titleEn || primary.url;
                    return (
                      <section className="link-group-editor" key={group.key}>
                        <div className="link-group-heading">
                          <div>
                            <span>{group.activityId ? "相遇组" : "独立链接"}</span>
                            <strong>{title}</strong>
                            <small>
                              {group.activityId
                                ? `编号：${group.activityId} · ${group.links.length} 条`
                                : "未建立二级项"}
                            </small>
                          </div>
                          <div className="link-group-actions">
                            <button
                              className="read-button"
                              type="button"
                              aria-label={`将${title}整组上移`}
                              disabled={groupIndex === 0}
                              onClick={() => moveLinkGroup(group.key, -1)}
                            >
                              ↑
                            </button>
                            <button
                              className="read-button"
                              type="button"
                              aria-label={`将${title}整组下移`}
                              disabled={groupIndex === linkGroups.length - 1}
                              onClick={() => moveLinkGroup(group.key, 1)}
                            >
                              ↓
                            </button>
                          </div>
                        </div>
                        <div className="link-group-children">
                          {group.links.map((link, childIndex) => (
                            <details
                              className="link-child-editor"
                              key={link.id}
                              open={group.links.length === 1}
                            >
                              <summary>
                                <span>
                                  {childIndex + 1} · {link.kind === "work" ? "以前的作品" : "社区创作"}
                                </span>
                                <strong>{link.titleZh || link.titleEn || link.url}</strong>
                              </summary>
                              <div className="link-edit-row">
                                <div className="link-edit-heading">
                                  <strong>第 {childIndex + 1} 条</strong>
                                  <div>
                                    <button
                                      className="read-button"
                                      type="button"
                                      aria-label="将这条链接上移"
                                      disabled={childIndex === 0}
                                      onClick={() => moveLinkWithinGroup(group.key, link.id, -1)}
                                    >
                                      ↑
                                    </button>
                                    <button
                                      className="read-button"
                                      type="button"
                                      aria-label="将这条链接下移"
                                      disabled={childIndex === group.links.length - 1}
                                      onClick={() => moveLinkWithinGroup(group.key, link.id, 1)}
                                    >
                                      ↓
                                    </button>
                                  </div>
                                </div>
                                <label>
                                  归类
                                  <select
                                    value={link.kind}
                                    onChange={(event) =>
                                      updateLink(link.id, { kind: event.target.value as RelatedLinkKind })
                                    }
                                  >
                                    <option value="work">以前的作品</option>
                                    <option value="community">社区创作</option>
                                  </select>
                                </label>
                                <label>
                                  中文标题
                                  <input
                                    value={link.titleZh}
                                    onChange={(event) =>
                                      updateLink(link.id, { titleZh: event.target.value })
                                    }
                                  />
                                </label>
                                <label>
                                  English title
                                  <input
                                    value={link.titleEn}
                                    onChange={(event) =>
                                      updateLink(link.id, { titleEn: event.target.value })
                                    }
                                  />
                                </label>
                                <label className="link-editor-wide">
                                  链接
                                  <input
                                    type="url"
                                    value={link.url}
                                    onChange={(event) => updateLink(link.id, { url: event.target.value })}
                                  />
                                </label>
                                <label>
                                  关联组编号（选填）
                                  <input
                                    value={link.activityId || ""}
                                    onChange={(event) =>
                                      updateLink(link.id, { activityId: event.target.value })
                                    }
                                    placeholder="留空则独立显示"
                                  />
                                </label>
                                <label>
                                  组内位置
                                  <select
                                    value={link.activityRole || "activity"}
                                    onChange={(event) =>
                                      updateLink(link.id, {
                                        activityRole:
                                          event.target.value === "related" ? "related" : "activity",
                                      })
                                    }
                                  >
                                    <option value="activity">主入口</option>
                                    <option value="related">相关链接</option>
                                  </select>
                                </label>
                                <label>
                                  中文说明（选填）
                                  <textarea
                                    rows={2}
                                    value={link.noteZh || ""}
                                    onChange={(event) =>
                                      updateLink(link.id, { noteZh: event.target.value })
                                    }
                                  />
                                </label>
                                <label>
                                  English note (optional)
                                  <textarea
                                    rows={2}
                                    value={link.noteEn || ""}
                                    onChange={(event) =>
                                      updateLink(link.id, { noteEn: event.target.value })
                                    }
                                  />
                                </label>
                                <label className="link-enabled">
                                  <input
                                    type="checkbox"
                                    checked={link.enabled !== false}
                                    onChange={(event) =>
                                      updateLink(link.id, { enabled: event.target.checked })
                                    }
                                  />{" "}
                                  在公开页显示
                                </label>
                                <button
                                  className="read-button"
                                  type="button"
                                  onClick={() => removeLink(link.id)}
                                >
                                  移除这个链接
                                </button>
                              </div>
                            </details>
                          ))}
                        </div>
                      </section>
                    );
                  })}
                </div>
              )}
              <button className="open-button" type="button" onClick={() => void saveLayout()}>
                保存友情链接与版面顺序
              </button>
              {layoutSaved && (
                <p className="save-feedback" role="status">
                  链接和顺序已经保存。刷新阅读页后即可看见。
                </p>
              )}
            </section>
          </details>
          <details className="workspace-section">
            <summary>调整阅读页文字</summary>
            <form className="copy-panel" onSubmit={saveCopy} onChange={() => setSaved(false)}>
              <p>中文与英文是一组对应文案；改动其中一边时，请把另一边也一并改好。</p>
              <div className="copy-columns">
                <section>
                  <h3>中文</h3>
                  {Object.entries(zh).map(([name, value]) => (
                    <label key={`zh-${name}`}>
                      {name}
                      <textarea
                        name={`zh.${name}`}
                        defaultValue={value}
                        rows={
                          name === "intro" ||
                          name === "submitIntro" ||
                          name === "passportIntro" ||
                          name === "consent" ||
                          name === "guestbookIntro"
                            ? 3
                            : 2
                        }
                      />
                    </label>
                  ))}
                </section>
                <section>
                  <h3>English</h3>
                  {Object.entries(en).map(([name, value]) => (
                    <label key={`en-${name}`}>
                      {name}
                      <textarea
                        name={`en.${name}`}
                        defaultValue={value}
                        rows={
                          name === "intro" ||
                          name === "submitIntro" ||
                          name === "passportIntro" ||
                          name === "consent" ||
                          name === "guestbookIntro"
                            ? 3
                            : 2
                        }
                      />
                    </label>
                  ))}
                </section>
              </div>
              <label>
                Vimeo 视频链接（留空则不显示；会出现在主标题上方）
                <input
                  name="vimeoUrl"
                  type="url"
                  placeholder="https://vimeo.com/..."
                  defaultValue={settings.vimeoUrl ?? ""}
                />
              </label>
              <label>
                知乎视频备用链接（可留空；大陆入口优先使用它）
                <input
                  name="zhihuVideoUrl"
                  type="url"
                  placeholder="https://www.zhihu.com/video/..."
                  defaultValue={settings.zhihuVideoUrl ?? ""}
                />
              </label>
              <label>
                Bilibili 视频链接（留空则不显示；大陆入口可用）
                <input
                  name="bilibiliVideoUrl"
                  type="url"
                  placeholder="https://www.bilibili.com/video/..."
                  defaultValue={settings.bilibiliVideoUrl ?? ""}
                />
              </label>
              <label>
                背景出现的强度（0 = 隐去，0.35 = 最明显）
                <input
                  name="backgroundOpacity"
                  type="number"
                  min="0"
                  max="0.35"
                  step="0.01"
                  defaultValue={settings.backgroundOpacity ?? 0.15}
                />
              </label>
              <button className="open-button" type="submit">
                保存到阅读页
              </button>
              {saved && (
                <p className="save-feedback" role="status">
                  已保存。刷新阅读页后，就会看见这次留下的文字。
                </p>
              )}
            </form>
          </details>
          <details className="workspace-section">
            <summary>背景中的痕迹</summary>
            <section className="media-panel">
              <p>图片不超过 1.5 MB；音频不超过 2 MB。新文件会替换旧文件。</p>
              <label>
                背景图片
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={(event) => upload("image", event.target.files?.[0])}
                />
              </label>
              <button className="read-button" type="button" onClick={() => removeMedia("image")}>
                {media.image ? "暂时隐去图片" : "图片尚未留下"}
              </button>
              <label>
                背景音频
                <input
                  type="file"
                  accept="audio/mpeg,audio/wav,audio/ogg,audio/mp4"
                  onChange={(event) => upload("audio", event.target.files?.[0])}
                />
              </label>
              <button className="read-button" type="button" onClick={() => removeMedia("audio")}>
                {media.audio ? "暂时隐去声音" : "声音尚未留下"}
              </button>
            </section>
          </details>
          {message && <p className="notice">{message}</p>}
        </>
      )}
    </main>
  );
}
