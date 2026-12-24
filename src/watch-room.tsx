import { WatchRoom } from "../app/watch-room";
import { WATCH_ROOM_ENABLED } from "../app/watch-room-availability";
import { mountReader } from "./mount-reader";
import "../app/globals.css";

if (WATCH_ROOM_ENABLED) {
  mountReader(<WatchRoom />);
} else {
  document.title = "观影房暂未开放 · Screening room closed";
  mountReader(
    <main className="watch-room-shell">
      <section className="watch-room-intro">
        <h1>观影房暂未开放</h1>
        <p lang="en">The screening room is currently closed.</p>
        <a className="watch-room-back dormant-return" href="/">
          返回《300 条痕迹》 <span lang="en">Back to 300 Traces</span>
        </a>
      </section>
    </main>,
  );
}
