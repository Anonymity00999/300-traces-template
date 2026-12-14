import { scrollToBlock } from "./browser-support.ts";
import { recordActivity } from "./reader-activity";
import { useEffect, useRef, useState } from "react";
import type { RelatedLink } from "./data/site-settings";
import type { CopyLocale } from "./page-copy";
import { exportFormats, type ExportFormat } from "./participant-data";
import type { TimeGesture } from "./reader-clock";
import { downloadPersonalData, type ReaderExportInput } from "./reader-export";
import { traceSourceLabel } from "./reader-labels";

type SecondaryProps = ReaderExportInput & {
  order: number;
  downloadRequest?: number;
  historyTransfer?: React.ReactNode;
  triggerTimeGesture: (gesture: TimeGesture) => void;
  markContentRead: (kind: "link", id: string) => void;
};

function groupLinks(links: readonly RelatedLink[], kind: RelatedLink["kind"]) {
  const groups = new Map<string, RelatedLink[]>();
  for (const link of links) {
    if (link.kind !== kind) continue;
    const key = link.activityId || `single-${link.id}`;
    const group = groups.get(key) ?? [];
    group.push(link);
    groups.set(key, group);
  }
  return Array.from(groups, ([key, group]) => {
    const primary = group.find((link) => link.activityRole === "activity") || group[0];
    return { key, primary, children: group.filter((link) => link.id !== primary.id) };
  });
}

function channelFor(url: string, locale: CopyLocale) {
  try {
    const host = new URL(url).hostname.replace(/^www\./, "");
    if (host === "zhihu.com" || host.endsWith(".zhihu.com")) return traceSourceLabel("知乎", locale);
    if (host === "notion.so" || host === "notion.site" || host.endsWith(".notion.site")) return "Notion";
    if (host === "apps.apple.com") return "App Store";
    return host;
  } catch {
    return locale === "zh" ? "链接" : "Link";
  }
}

function RelatedLinksSection({
  locale,
  t,
  relatedLinks,
  markContentRead,
}: Pick<SecondaryProps, "locale" | "t" | "relatedLinks" | "markContentRead">) {
  const titleFor = (link: RelatedLink) =>
    locale === "en" ? link.titleEn || link.titleZh : link.titleZh || link.titleEn;

  function renderLink(link: RelatedLink) {
    const title = titleFor(link);
    const note = locale === "en" ? link.noteEn || link.noteZh : link.noteZh || link.noteEn;
    const onClick = () => markContentRead("link", link.id);
    return (
      <article className="related-link" key={link.id}>
        <div className="related-link-content">
          <span className="related-link-kind">{channelFor(link.url, locale)}</span>
          <a
            className="related-link-title"
            href={link.url}
            target="_blank"
            rel="noreferrer"
            onClick={onClick}
          >
            <strong>{title}</strong>
          </a>
          {note && <small>{note}</small>}
        </div>
        <div className="related-link-actions">
          <a
            className="related-link-open"
            href={link.url}
            aria-label={`${t.linksOpen}: ${title}`}
            target="_blank"
            rel="noreferrer"
            onClick={onClick}
          >
            {t.linksOpen} ↗
          </a>
        </div>
      </article>
    );
  }

  function renderCategory(kind: RelatedLink["kind"], title: string) {
    const groups = groupLinks(relatedLinks, kind);
    return (
      <div className={`related-links-category related-links-${kind}`}>
        <p className="period-fragment-meta">{title}</p>
        {groups.length ? (
          groups.map(({ key, primary, children }) => (
            <article className="related-activity" key={key}>
              <div className="related-activity-heading">
                <div className="related-activity-heading-copy">
                  <strong>{titleFor(primary)}</strong>
                </div>
                <div className="related-activity-actions">
                  <a
                    className="related-activity-open"
                    href={primary.url}
                    target="_blank"
                    rel="noreferrer"
                    onClick={() => markContentRead("link", primary.id)}
                  >
                    {t.linksOpen} ↗
                  </a>
                </div>
              </div>
              {children.length > 0 && (
                <div className="related-activity-links">{children.map(renderLink)}</div>
              )}
            </article>
          ))
        ) : (
          <p className="period-empty">{t.linksEmpty}</p>
        )}
      </div>
    );
  }

  if (!relatedLinks.length) return null;
  return (
    <section
      className="related-links-section"
      data-content-section="links"
      style={{ order: 0 }}
      aria-labelledby="related-links-heading"
    >
      <div className="section-heading">
        <div>
          <h2 id="related-links-heading">{t.linksTitle}</h2>
        </div>
      </div>
      <div className="related-links-groups">
        {renderCategory("work", t.linksWork)}
        {renderCategory("community", t.linksCommunity)}
      </div>
    </section>
  );
}

function ProjectMaterials({ t }: Pick<SecondaryProps, "t">) {
  return (
    <details className="project-materials-section" aria-labelledby="project-materials-heading">
      <summary className="project-materials-toggle">
        <span className="project-materials-summary">
          <strong id="project-materials-heading">{t.materialsTitle}</strong>
        </span>
        <span className="project-materials-mark" aria-hidden="true">
          ＋
        </span>
      </summary>
      <div className="project-materials-content">
        <div className="project-materials-links">
          <a
            className="offer-button"
            href="https://github.com/Anonymity00999/300-traces-template"
            onClick={() => recordActivity({ kind: "project" })}
            target="_blank"
            rel="noreferrer"
          >
            {t.materialsSource} <span aria-hidden="true">↗</span>
          </a>
        </div>
        {t.materialsSourceNote && <p className="project-materials-note">{t.materialsSourceNote}</p>}
      </div>
    </details>
  );
}

const formatLabels: Record<ExportFormat, Record<CopyLocale, string>> = {
  txt: { zh: "纯文本 (.txt)", en: "Plain text (.txt)" },
  html: { zh: "离线网页 (.html)", en: "Offline web page (.html)" },
  csv: { zh: "表格 (.csv)", en: "Spreadsheet (.csv)" },
  md: { zh: "Markdown (.md)", en: "Markdown (.md)" },
  json: { zh: "JSON (.json)", en: "JSON (.json)" },
};

export function SecondarySection(props: SecondaryProps) {
  const { t, order, triggerTimeGesture, locale } = props;
  const { downloadRequest = 0 } = props;
  const [panel, setPanel] = useState({ open: false, request: 0 });
  // A new request opens the panel even when the last manual action closed it.
  const open = panel.open || panel.request !== downloadRequest;
  const picker = useRef<HTMLSelectElement>(null);
  // Wait for the pass dialog to release focus before showing the format picker.
  useEffect(() => {
    if (!downloadRequest) return;
    const frame = requestAnimationFrame(() => {
      picker.current?.focus({ preventScroll: true });
      scrollToBlock(picker.current, "center");
    });
    return () => cancelAnimationFrame(frame);
  }, [downloadRequest]);
  const [includeEarlier, setIncludeEarlier] = useState(false);
  const [format, setFormat] = useState<ExportFormat | "">("");
  const [exportStatus, setExportStatus] = useState<"idle" | "pending" | "started" | "partial" | "failed">(
    "idle",
  );
  const pending = exportStatus === "pending";
  const prompt = locale === "zh" ? "选择文件格式" : "Choose a file format";

  async function download() {
    if (pending || !format) return;
    setExportStatus("pending");
    try {
      const complete = await downloadPersonalData(props, format, includeEarlier);
      setExportStatus(complete ? "started" : "partial");
      if (complete) triggerTimeGesture("export");
    } catch {
      setExportStatus("failed");
    }
  }

  return (
    <section
      className="secondary-section"
      data-content-section="secondary"
      style={{ order }}
      aria-labelledby="secondary-heading"
    >
      <h2 className="secondary-heading">
        <button
          className="secondary-toggle"
          type="button"
          aria-expanded={open}
          aria-controls="secondary-panel"
          onClick={() => {
            if (!pending) setExportStatus("idle");
            setPanel({ open: !open, request: downloadRequest });
            triggerTimeGesture("encounter");
          }}
        >
          <strong id="secondary-heading">{t.secondaryTitle}</strong>
          <span className="secondary-toggle-mark" aria-hidden="true">
            {open ? "−" : "+"}
          </span>
        </button>
      </h2>
      {!open && t.secondaryIntro && <p className="secondary-preview">{t.secondaryIntro}</p>}
      {open && (
        <div className="secondary-panel" id="secondary-panel">
          <RelatedLinksSection {...props} />
          <section className="participant-export-section" aria-labelledby="participant-export-heading">
            <h2 id="participant-export-heading">{t.exportTitle}</h2>
            {t.exportIntro && <p>{t.exportIntro}</p>}
            <div className="participant-export-option">
              <p>{t.personalExportIntro}</p>
              <label className="include-earlier">
                <input type="checkbox" checked={includeEarlier} disabled={pending}
                  onChange={event => setIncludeEarlier(event.target.checked)} />
                {locale === "zh" ? "补查早期投稿" : "Include older submissions"}
              </label>
              <div className="participant-export-actions">
                <select
                  id="participant-export-format"
                  ref={picker}
                  aria-label={prompt}
                  value={format}
                  required
                  disabled={pending}
                  onChange={(event) => {
                    const selected = event.currentTarget.value;
                    setFormat(exportFormats.find((item) => item === selected) ?? "");
                    setExportStatus("idle");
                  }}
                >
                  <option value="" disabled>
                    {prompt}
                  </option>
                  {exportFormats.map((item) => (
                    <option key={item} value={item}>
                      {formatLabels[item][locale]}
                    </option>
                  ))}
                </select>
                <button
                  className="read-button"
                  type="button"
                  disabled={pending || !format}
                  onClick={download}
                >
                  {pending ? t.personalExporting : t.personalExportButton} <span aria-hidden="true">↓</span>
                </button>
              </div>
              {exportStatus !== "idle" && !pending && (
                <p className="save-feedback" role="status">
                  {exportStatus === "started"
                    ? t.personalExported
                    : exportStatus === "partial"
                      ? t.personalExportPartial
                      : t.personalExportError}
                </p>
              )}
            </div>
            {props.historyTransfer}
          </section>
          <ProjectMaterials t={t} />
        </div>
      )}
    </section>
  );
}
