import { createRoot } from "react-dom/client";
import React, { useState } from "react";
import { PeriodSoundSection, AmbientSoundButton } from "../../app/period-sound";
import { claimPlayback } from "../../app/media-coordination";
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
      <button id="day" onClick={() => setDay(17)}>
        17
      </button>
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
        onRead={() => set((x) => x + 1)}
      />
      <AmbientSoundButton src="/ambient.mp3" {...common} />
    </>
  );
}
createRoot(document.getElementById("app")).render(<App />);
