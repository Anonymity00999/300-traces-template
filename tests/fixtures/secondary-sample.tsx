import { createRoot } from "react-dom/client";
import React, { useState } from "react";
import { SecondarySection } from "../../app/secondary-section";
import { useFeedback } from "../../app/use-feedback";
import { resolvePageCopy } from "../../app/page-copy";
function App() {
  const [notice, setNotice] = useState("");
  const locale = "zh",
    t = resolvePageCopy(locale);
  const common = { locale, t, setNotice, triggerTimeGesture: () => {} };
  const { feedbackTriggerRef, openFeedback, feedbackDialog, showWitnessForm } = useFeedback({
    ...common,
    passport: "offline-fixture-only",
    confirmPass: (pass) => { document.body.dataset.confirmed = pass; },
  });
  const oldEvent = "event-world-water-day-2026-03-22";
  const readIds = ["trace-t1", oldEvent];
  const allTraces = [
    {
      id: 1,
      sourceId: "t1",
      type: "idea",
      title: "测试",
      sourceUrl: "https://test.example/traces/001",
      excerpt: "EXCLUDED",
    },
  ];
  return (
    <>
      <button id="open" ref={feedbackTriggerRef} onClick={openFeedback}>
        反馈
      </button>
      <SecondarySection
        {...common}
        passport="offline-fixture-only"
        readSet={new Set(readIds)}
        allTraces={allTraces}
        readIds={readIds}
        readingTime={{
          [oldEvent]: { firstOpenedAt: "2026-03-22T03:00:00.000Z", lastOpenedAt: "2026-03-22T08:00:00.000Z" },
        }}
        periodImageReadIds={[]}
        periodArticleReadIds={[]}
        relatedLinks={[]}
        publicEventEntries={[]}
        order={2}
        markContentRead={() => {}}
      />
      {feedbackDialog}
      {!showWitnessForm && <div id="notice">{notice}</div>}
    </>
  );
}
createRoot(document.getElementById("app")).render(<App />);
