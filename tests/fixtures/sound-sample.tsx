import { createRoot } from "react-dom/client";
import React, { useState } from "react";
import { PeriodSoundSection, AmbientSoundButton } from "../../app/period-sound";
import { claimPlayback } from "../../app/media-coordination";
import { AccessibilityProvider } from "../../app/accessibility";
function App() {
  const [locale, lang] = useState("en");
  const [day, setDay] = useState(16);
  const [notice, setNotice] = useState("");
  const [reads, set] = useState(0);
  const common = {
    text: { periodSoundPlay: "Play", silence: "Pause", audio: "Ambient", periodSoundOpen: "Open" },
    locale,
    onNotice: setNotice,
    onGesture: () => {},
  };
  return (
    <>
      <button id="lang" onClick={() => lang("zh")}>
        中
      </button>
      {[17, 18, 19, 20].map(value => (
        <button key={value} id={value === 17 ? "day" : "day-" + value} onClick={() => setDay(value)}>
          {value}
        </button>
      ))}
      <button id="film" onClick={() => claimPlayback("main-film")}>
        Film
      </button>
      <span id="count">{reads}</span>
      <p>{notice}</p>
      <PeriodSoundSection
        {...common}
        date={"2026-03-" + day}
        dateLabel={"March " + day}
        order={1}
        readSet={new Set()}
        onFinished={(id) => { document.body.dataset.finished = id; }}
        onRead={() => set((x) => x + 1)}
      />
      <AmbientSoundButton src="/ambient.mp3" {...common} />
    </>
  );
}
createRoot(document.getElementById("app")).render(
  <AccessibilityProvider><App /></AccessibilityProvider>,
);
