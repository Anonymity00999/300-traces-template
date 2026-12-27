import { useRef, useMemo } from "react";
import { useModalDialog } from "./accessibility";
import { chooseDailyPaper } from "./comment-fragment-logic";
import { approvedDailyPapers } from "./data/approved-daily-paper";
import "./comment-fragments.css";

type Props = { locale: "zh" | "en"; date: string; open: boolean; draw: number; onClose: () => void };
export function DailyPaperSurprise({ locale, date, open, draw, onClose }: Props) {
  const dialog = useRef<HTMLElement>(null);
  useModalDialog(dialog, open, onClose);
  const paper = useMemo(() => chooseDailyPaper(approvedDailyPapers, date, draw), [date, draw]);
  const zh = locale === "zh";
  if (!open) return null;
  return <div className="dialog-backdrop" role="presentation">
    <section ref={dialog} className="qr-dialog daily-paper-surprise" tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="daily-paper-title">
      <button className="dialog-close" type="button" aria-label={zh ? "关闭" : "Close"} onClick={onClose}>×</button>
      <p className="eyebrow"><time dateTime={date}>{date}</time></p>
      <h2 id="daily-paper-title">{zh ? "那一日的报纸" : "A paper from that day"}</h2>
      {paper ? <><p>{paper.title}</p><a className="read-button" href={paper.href} target="_blank" rel="noopener noreferrer">{zh ? "展开这份日报（新窗口）" : "Open this edition (new window)"}</a></>
        : <p>{zh ? "这一天的报纸尚未正式刊出。" : "The paper for this day has not been published yet."}</p>}
    </section>
  </div>;
}
