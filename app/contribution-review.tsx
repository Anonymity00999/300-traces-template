import { useRef, useState, type FormEvent } from "react";
import { archiveRequest } from "./archive-service";
import {
  CONTRIBUTION_DATES,
  contributionName,
  contributionTitle,
  contributionSourceHost,
  type PublicContribution,
} from "./contribution-logic";
import { notifyContributionsUpdated } from "./contribution-channel";
import { AccessibilityControls } from "./accessibility";
type ReviewItem = PublicContribution & {
  status: "pending" | "approved" | "not-used";
  confirmed: boolean;
};
export function ContributionReview() {
  const [locale, setLocale] = useState<"zh" | "en">("zh"),
    [key, setKey] = useState(""),
    [unlocked, setUnlocked] = useState(false),
    [items, setItems] = useState<ReviewItem[]>([]),
    [filter, setFilter] = useState("pending"),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [busy, setBusy] = useState<string | null>(null);
  const inFlight = useRef(false),
    retry = useRef(new Map<string, Record<string, unknown>>());
  const [links, setLinks] = useState<Record<string, string>>({});
  const zh = locale === "zh";
  const message = (code: string) =>
    ({
      unauthorised: zh
        ? "审核钥匙不正确，或已经失效。"
        : "The review key is incorrect or no longer valid.",
      review_conflict: zh
        ? "这条投稿已在另一处修改，请刷新列表。"
        : "This contribution changed elsewhere. Refresh the list.",
      invalid_url: zh ? "请检查来源链接。" : "Check the source link.",
      invalid_fields: zh ? "请检查文字长度。" : "Check the text lengths.",
      invalid_date: zh ? "请选择这一周内的日期。" : "Choose a date within this week.",
    })[code] ||
    (zh
      ? "尚未确认发布结果。内容已保留，请刷新后重试。"
      : "Publication has not been confirmed. Your content is kept; refresh and retry.");
  async function load(event?: FormEvent) {
    event?.preventDefault();
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy("load");
    setError("");
    setNotice("");
    try {
      const r = await archiveRequest("/api/review", {
        headers: { "x-archive-admin-key": key },
        cache: "no-store",
      });
      const data = await r.json();
      if (!r.ok || !Array.isArray(data.items)) throw Error(data.code || "unavailable");
      setItems(data.items);
      setUnlocked(true);
    } catch (reason) {
      const code = reason instanceof Error ? reason.message : "unavailable";
      setError(message(code));
      if (code === "unauthorised") setUnlocked(false);
    } finally {
      inFlight.current = false;
      setBusy(null);
    }
  }
  function edit(id: string, field: keyof PublicContribution, value: string) {
    retry.current.delete(id);
    setItems((previous) => previous.map((item) => (item.id === id ? { ...item, [field]: value } : item)));
    setNotice("");
  }
  async function decide(item: ReviewItem, action: "approve" | "decline") {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(item.id);
    setError("");
    setNotice("");
    let payload = retry.current.get(item.id);
    if (!payload || payload.action !== action) {
      payload = {
        id: item.id,
        expectedRevision: item.revision,
        actionId: crypto.randomUUID(),
        action,
        date: item.date,
        url: item.url,
        title: item.title,
        excerpt: item.excerpt,
        name: item.name,
        titleEn: item.titleEn || "",
        excerptEn: item.excerptEn || "",
      };
      retry.current.set(item.id, payload);
    }
    try {
      const r = await archiveRequest("/api/review", {
        method: "POST",
        headers: { "content-type": "application/json", "x-archive-admin-key": key },
        body: JSON.stringify(payload),
      });
      const result = await r.json();
      if (!r.ok || !result.ok || result.confirmed !== true)
        throw Error(result.code || "publication_unconfirmed");
      // A separate public request verifies what ordinary readers actually receive.
      const publicResponse = await archiveRequest(
        `/api/contributions?revision=${item.id}-${result.item.revision}`,
        { cache: "no-store" },
      );
      const publicData = await publicResponse.json(),
        visible = Array.isArray(publicData.items)
          ? publicData.items.find((entry: PublicContribution) => entry.id === item.id)
          : undefined;
      if (
        !publicResponse.ok ||
        (action === "approve"
          ? !visible ||
            ["revision", "date", "url", "title", "excerpt", "name", "titleEn", "excerptEn"].some(
              (field) => visible[field] !== result.item[field],
            )
          : visible)
      )
        throw Error("publication_unconfirmed");
      setItems((previous) =>
        previous.map((entry) =>
          entry.id === item.id ? { ...result.item, status: result.status, confirmed: true } : entry,
        ),
      );
      setLinks((previous) => {
        const next = { ...previous };
        if (result.publicPath) next[item.id] = result.publicPath;
        else delete next[item.id];
        return next;
      });
      retry.current.delete(item.id);
      notifyContributionsUpdated();
      setNotice(
        zh
          ? action === "approve"
            ? "已发布，前台已确认。"
            : "已撤回，前台已确认。"
          : action === "approve"
            ? "Published and verified on the public page."
            : "Withdrawn and verified on the public page.",
      );
    } catch (reason) {
      setError(message(reason instanceof Error ? reason.message : "unavailable"));
    } finally {
      inFlight.current = false;
      setBusy(null);
    }
  }
  const filtered = items.filter((item) =>
    filter === "all" || filter === "unconfirmed"
      ? filter === "all" || !item.confirmed
      : item.status === filter,
  );
  return (
    <main className="contribution-review" lang={zh ? "zh-CN" : "en"}>
      <header>
        <a href="/">{zh ? "返回作品" : "Back to the work"}</a>
        <div>
          <button
            type="button"
            className="quiet-link"
            onClick={() => {
              setLocale(zh ? "en" : "zh");
              setNotice("");
              setError("");
            }}
          >
            {zh ? "EN" : "中文"}
          </button>
          <AccessibilityControls locale={locale} />
        </div>
      </header>
      <h1>{zh ? "投稿审核" : "Contribution review"}</h1>
      {!unlocked ? (
        <form className="review-unlock" onSubmit={load}>
          <label htmlFor="review-key">{zh ? "审核钥匙" : "Review key"}</label>
          <input
            id="review-key"
            type="password"
            autoComplete="off"
            required
            value={key}
            onChange={(event) => setKey(event.target.value)}
          />
          <button className="read-button" type="submit" disabled={Boolean(busy)}>
            {busy ? (zh ? "正在打开…" : "Opening…") : zh ? "打开审核" : "Open review"}
          </button>
        </form>
      ) : (
        <>
          <nav className="review-filters" aria-label={zh ? "投稿状态" : "Contribution status"}>
            {[
              ["pending", zh ? "待审核" : "Pending"],
              ["approved", zh ? "已发布" : "Published"],
              ["not-used", zh ? "已撤回" : "Withdrawn"],
              ["unconfirmed", zh ? "待确认" : "Unconfirmed"],
              ["all", zh ? "全部" : "All"],
            ].map(([id, label]) => (
              <button
                className="quiet-link"
                type="button"
                key={id}
                aria-pressed={filter === id}
                onClick={() => setFilter(id)}
              >
                {label}{" "}
                <span>
                  {
                    items.filter((item) =>
                      id === "all" || id === "unconfirmed"
                        ? id === "all" || !item.confirmed
                        : item.status === id,
                    ).length
                  }
                </span>
              </button>
            ))}
          </nav>
          <div className="review-tools">
            <button
              className="quiet-link"
              disabled={Boolean(busy)}
              type="button"
              onClick={() => void load()}
            >
              {zh ? "刷新列表" : "Refresh list"}
            </button>
            <button
              className="quiet-link"
              type="button"
              disabled={Boolean(busy)}
              onClick={() => {
                setUnlocked(false);
                setKey("");
                setItems([]);
                retry.current.clear();
                setNotice("");
              }}
            >
              {zh ? "锁定" : "Lock"}
            </button>
          </div>
          <p role="status" className="review-notice">
            {notice}
          </p>
          {!filtered.length && (
            <p className="review-empty">{zh ? "这里暂时没有投稿。" : "No contributions here yet."}</p>
          )}
          {filtered.map((item) => (
            <article className="review-card" key={item.id}>
              <div className="review-card-heading">
                <h2>{contributionTitle(item, locale)}</h2>
                <span>{contributionName(item.name, locale)}</span>
              </div>
              <a href={item.url} target="_blank" rel="noreferrer" className="review-source">
                {zh ? "穿梭" : "Traverse"} ↗ <span>{contributionSourceHost(item.url)}</span>
              </a>
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  void decide(item, "approve");
                }}
                aria-busy={busy === item.id}
              >
                <div className="review-fields">
                  <label>
                    {zh ? "日期" : "Date"}
                    <select
                      value={item.date}
                      onChange={(event) => edit(item.id, "date", event.target.value)}
                      disabled={Boolean(busy)}
                    >
                      {CONTRIBUTION_DATES.map((date) => (
                        <option key={date} value={date}>
                          {date}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    {zh ? "昵称（选填，公开显示）" : "Nickname (optional, public)"}
                    <input
                      maxLength={50}
                      value={item.name}
                      onChange={(event) => edit(item.id, "name", event.target.value)}
                      disabled={Boolean(busy)}
                    />
                  </label>
                  <label className="review-wide">
                    {zh ? "外部链接" : "External link"}
                    <input
                      type="url"
                      required
                      maxLength={2048}
                      value={item.url}
                      onChange={(event) => edit(item.id, "url", event.target.value)}
                      disabled={Boolean(busy)}
                    />
                  </label>
                  <label>
                    {zh ? "标题（选填）" : "Title (optional)"}
                    <input
                      maxLength={160}
                      value={item.title}
                      onChange={(event) => edit(item.id, "title", event.target.value)}
                      disabled={Boolean(busy)}
                    />
                  </label>
                  <label>
                    {zh ? "英文标题（选填）" : "English title (optional)"}
                    <input
                      maxLength={160}
                      value={item.titleEn || ""}
                      onChange={(event) => edit(item.id, "titleEn", event.target.value)}
                      disabled={Boolean(busy)}
                    />
                  </label>
                  <label>
                    {zh ? "短说明（选填）" : "Short text (optional)"}
                    <textarea
                      rows={3}
                      maxLength={500}
                      value={item.excerpt}
                      onChange={(event) => edit(item.id, "excerpt", event.target.value)}
                      disabled={Boolean(busy)}
                    />
                  </label>
                  <label>
                    {zh ? "英文短说明（选填）" : "English short text (optional)"}
                    <textarea
                      rows={3}
                      maxLength={500}
                      value={item.excerptEn || ""}
                      onChange={(event) => edit(item.id, "excerptEn", event.target.value)}
                      disabled={Boolean(busy)}
                    />
                  </label>
                </div>
                <div className="review-actions">
                  <button className="read-button" type="submit" disabled={Boolean(busy)}>
                    {busy === item.id
                      ? zh
                        ? "正在确认…"
                        : "Verifying…"
                      : item.status === "approved"
                        ? zh
                          ? "保存并确认发布"
                          : "Save and verify publication"
                        : zh
                          ? "通过并发布"
                          : "Approve and publish"}
                  </button>
                  <button
                    className="quiet-link"
                    type="button"
                    disabled={Boolean(busy)}
                    onClick={() => void decide(item, "decline")}
                  >
                    {zh ? "不收录 / 撤回" : "Withhold / withdraw"}
                  </button>
                  {(links[item.id] || (item.status === "approved" && item.confirmed)) && (
                    <a
                      target="_blank"
                      rel="noreferrer"
                      href={
                        links[item.id] ||
                        `/?day=${item.date}&publication=${item.id}-${item.revision}#week-contributions`
                      }
                    >
                      {zh ? "查看前台" : "View public page"} ↗
                    </a>
                  )}
                  {!item.confirmed && (
                    <span>{zh ? "前台尚未确认" : "Public visibility unconfirmed"}</span>
                  )}
                </div>
              </form>
            </article>
          ))}
        </>
      )}
      {error && (
        <p className="contribution-error review-error" role="alert">
          {error}
        </p>
      )}
    </main>
  );
}
