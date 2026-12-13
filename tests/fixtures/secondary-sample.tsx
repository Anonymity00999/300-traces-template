import { createRoot } from "react-dom/client";
import React, { useState } from "react";
import { SecondarySection } from "../../app/secondary-section";
import { useFeedback } from "../../app/use-feedback";
import { resolvePageCopy } from "../../app/page-copy";
function App() {
  const [notice, setNotice] = useState("");
  const locale = "zh",
    t = resolvePageCopy(locale, 1);
  const common = { locale, t, setNotice, triggerTimeGesture: () => {} };
  const { feedbackTriggerRef, openFeedback, feedbackDialog, showWitnessForm } = useFeedback(common);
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
        readSet={new Set(["trace-t1"])}
        allTraces={allTraces}
        readIds={["trace-t1"]}
        readingTime={{}}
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
