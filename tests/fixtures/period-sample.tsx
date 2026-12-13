import { StrictMode, useState } from "react";
import { createRoot } from "react-dom/client";
import { PeriodSection, INITIAL_PERIOD_DATE } from "../../app/period-section";
import { initialTraceData } from "../../app/data/traces";
import { PERIOD_EVENTS } from "../../app/data/period-events";
import { defaultPageCopy } from "../../app/page-copy";
import "../../app/globals.css";
import "../../app/held-water.css";
import "../../app/accessibility.css";
const extra = {
  id: "x",
  name: "Test",
  url: "https://offline.test/submission",
  title: "S",
  titleEn: "E",
  date: INITIAL_PERIOD_DATE,
};
function Entry() {
  const [periodImageReadIds, setPeriodImageReadIds] = useState<string[]>([]);
  const [periodArticleReadIds, setPeriodArticleReadIds] = useState<string[]>([]);
  const [opened, record] = useState<string[]>([]);
  const [periodDate, setPeriodDate] = useState(INITIAL_PERIOD_DATE);
  const [locale, lang] = useState<"en" | "zh">("zh");
  const [empty, setEmpty] = useState(false);
  return (
    <>
      <button id="lang" onClick={() => lang(current => current === "zh" ? "en" : "zh")}>
        lang
      </button>
      <button id="empty" onClick={() => setEmpty(!empty)}>
        empty
      </button>
      <output id="count">
        {periodImageReadIds.length}:{periodArticleReadIds.length}:{opened.join(",")}
      </output>
      <PeriodSection
        {...{
          periodImageReadIds,
          setPeriodImageReadIds,
          periodArticleReadIds,
          setPeriodArticleReadIds,
          periodDate,
          setPeriodDate,
          locale,
        }}
        t={defaultPageCopy(locale)}
        allTraces={empty ? [] : initialTraceData}
        publicEventEntries={[...PERIOD_EVENTS, { ...PERIOD_EVENTS[0], ...extra }]}
        contributionIds={new Set([extra.id])}
        contributions={[extra]}
        localStorageHydrated={true}
        order={1}
        onOpen={(kind, id) => record((rows) => [...rows, kind + ":" + id])}
        onTrace={(trace) => record((rows) => [...rows, "trace:" + trace.sourceId])}
      />
    </>
  );
}
createRoot(document.querySelector("#app")!).render(
  <StrictMode>
    <Entry />
  </StrictMode>,
);
