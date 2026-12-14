import { newRecordId } from "./record-id";
import { type FormEvent, useMemo, useState } from "react";
import { recordStandaloneActivity } from "./reader-activity";

type RoomParticipant = { id: string; nickname: string; videoUrl?: string; joinedAt: string };
type RoomMessage = {
  id: string;
  participantId: string;
  nickname: string;
  message: string;
  createdAt: string;
};
type RoomPayload = {
  room: string;
  participants: RoomParticipant[];
  messages: RoomMessage[];
  retentionHours: number;
};

function cleanRoom(value: string) {
  return value
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 12);
}

function makeRoom() {
  return newRecordId().replace(/-/g, "").slice(0, 6).toUpperCase();
}

function roomReadPath(room: string) {
  return `/api/watch-room/${encodeURIComponent(room)}`;
}

const refreshNotice = "暂时无法更新聊天，请检查网络。";
const slowDownNotice = "操作过于频繁，请在 10 分钟后再试。";
const deliveryNotice = "暂时无法确认消息是否送达。请先查看聊天，再决定是否重发。";

async function readRoom(room: string): Promise<RoomPayload> {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 12000);
  try {
    const response = await fetch(roomReadPath(room), { cache: "no-store", signal: controller.signal });
    if (!response.ok) throw new Error("watch_room_unavailable");
    return await response.json();
  } finally {
    window.clearTimeout(timeout);
  }
}

function timeLabel(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "刚刚"
    : date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

export function WatchRoom() {
  const initialRoom = useMemo(
    () => cleanRoom(new URLSearchParams(window.location.search).get("room") || ""),
    [],
  );
  const [roomCode, setRoomCode] = useState(initialRoom);
  const [nickname, setNickname] = useState(() => {
    try {
      return sessionStorage.getItem("watch-room-nickname") || "";
    } catch {
      return "";
    }
  });
  const [videoUrl, setVideoUrl] = useState("");
  const [message, setMessage] = useState("");
  const [room, setRoom] = useState<RoomPayload | null>(null);
  const [participantId, setParticipantId] = useState("");
  const [viewerId, setViewerId] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");

  // Joining and sending already return a complete view. A quiet tab costs no requests.
  async function refresh() {
    if (busy || !room || !participantId || refreshing) return;
    setRefreshing(true);
    try {
      const latest = await readRoom(room.room);
      setRoom(latest);
      setNotice("消息已刷新。");
    } catch {
      setNotice(refreshNotice);
    } finally {
      setRefreshing(false);
    }
  }

  async function enter(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const nextRoom = cleanRoom(roomCode);
    const nextNickname = nickname.trim().slice(0, 40);
    if (nextRoom.length < 4) return setNotice("请输入 4 至 12 位字母或数字作为房间码。");
    if (!nextNickname) return setNotice("请输入昵称。");
    setBusy(true);
    setNotice("");
    try {
      const response = await fetch("/api/watch-room", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "join", room: nextRoom, nickname: nextNickname, videoUrl }),
      });
      if (response.status === 429) return setNotice(slowDownNotice);
      if (response.status === 400) return setNotice("请检查房间码和昵称，再试一次。");
      if (!response.ok) return setNotice("暂时无法进入房间，请稍后再试。");
      const data = (await response.json()) as RoomPayload & { participantId?: string; viewerId?: string };
      if (!data.participantId) return setNotice("暂时无法进入房间，请稍后再试。");
      setRoomCode(nextRoom);
      setParticipantId(data.participantId);
      setViewerId(data.viewerId ?? data.participantId);
      setRoom(data);
      try {
        sessionStorage.setItem("watch-room-nickname", nextNickname);
      } catch {
        // The current visit still works without a remembered nickname.
      }
      window.history.replaceState({}, "", `/watch-room/?room=${encodeURIComponent(nextRoom)}`);
      setNotice("已进入房间。点「刷新消息」查看新留言。");
      recordStandaloneActivity({ kind: "room-join" });
    } catch {
      setNotice("暂时无法进入房间，请检查网络后重试。");
    } finally {
      setBusy(false);
    }
  }

  async function sendMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = message.trim();
    if (!value || !roomCode || !participantId || busy || refreshing) return;
    setBusy(true);
    try {
      const response = await fetch("/api/watch-room", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "message", room: roomCode, participantId, message: value }),
      });
      if (response.status === 404) return setNotice("请先复制你写的话，离开后重新进入房间再发送。");
      if (response.status === 429) return setNotice(slowDownNotice);
      if (response.status === 400) return setNotice("请检查消息内容，再试一次。");
      if (!response.ok) return setNotice(deliveryNotice);
      const data = (await response.json()) as RoomPayload;
      setRoom(data);
      setMessage("");
      setNotice("");
      recordStandaloneActivity({ kind: "room-message" });
    } catch {
      setNotice(deliveryNotice);
    } finally {
      setBusy(false);
    }
  }

  async function leave() {
    if (!roomCode || !participantId) return;
    setBusy(true);
    let confirmed = false;
    try {
      const response = await fetch("/api/watch-room", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "leave", room: roomCode, participantId }),
      });
      confirmed = response.ok;
    } catch {
      // Let the visitor leave even when the room is offline.
    } finally {
      setRoom(null);
      setParticipantId("");
      setViewerId("");
      setMessage("");
      setNotice(confirmed ? "已离开房间。" : "已在这台设备上退出，房间名单可能还没更新。");
      setBusy(false);
    }
  }

  async function copyInvite() {
    const url = `${window.location.origin}/watch-room/?room=${encodeURIComponent(roomCode)}`;
    try {
      await navigator.clipboard.writeText(url);
      setNotice("房间入口已经复制。");
    } catch {
      setNotice(url);
    }
  }

  return (
    <main className="watch-room-shell">
      <header className="watch-room-header">
        <a href="/" className="watch-room-back">
          ↖ 返回 300条痕迹
        </a>
        <span>临时房间 · {roomCode || "尚未进入"}</span>
      </header>
      <section className="watch-room-intro">
        <p className="eyebrow">另一个入口</p>
        <h1>
          同步观影，<em>在场</em>说话。
        </h1>
        <p>分享视频链接，一边看，一边聊。</p>
      </section>
      {!room ? (
        <form className="watch-room-entry" onSubmit={enter}>
          <div className="watch-room-entry-heading">
            <div>
              <p className="eyebrow">进入一间房</p>
              <h2>把入口交给同行的人。</h2>
            </div>
            <button
              className="watch-room-quiet-button"
              type="button"
              onClick={() => setRoomCode(makeRoom())}
            >
              随机开一间
            </button>
          </div>
          <label>
            房间码
            <input
              required
              value={roomCode}
              onChange={(event) => setRoomCode(cleanRoom(event.target.value))}
              placeholder="例如 SEA2026"
              maxLength={12}
            />
          </label>
          <label>
            昵称
            <input
              required
              value={nickname}
              onChange={(event) => setNickname(event.target.value.slice(0, 40))}
              placeholder="可以不是真名"
              maxLength={40}
            />
          </label>
          <label>
            我的视频链接（选填）
            <input
              type="url"
              value={videoUrl}
              onChange={(event) => setVideoUrl(event.target.value)}
              placeholder="https://…"
              maxLength={500}
            />
          </label>
          <button className="watch-room-submit" type="submit" disabled={busy}>
            {busy ? "正在进入…" : "进入房间"} <span aria-hidden="true">↗</span>
          </button>
        </form>
      ) : (
        <section className="watch-room-active">
          <div className="watch-room-active-head">
            <div>
              <p className="eyebrow">正在一起</p>
              <h2>房间 {room.room}</h2>
            </div>
            <div className="watch-room-active-actions">
              <button
                className="watch-room-quiet-button"
                type="button"
                onClick={() => void refresh()}
                disabled={busy || refreshing}
              >
                {refreshing ? "刷新中…" : "刷新消息"} / <span lang="en">{refreshing ? "Refreshing…" : "Refresh"}</span>
              </button>
              <button className="watch-room-quiet-button" type="button" onClick={() => void copyInvite()}>
                复制入口
              </button>
              <button
                className="watch-room-quiet-button"
                type="button"
                onClick={() => void leave()}
                disabled={busy || refreshing}
              >
                离开
              </button>
            </div>
          </div>
          <div className="watch-room-grid">
            <aside className="watch-room-people">
              <p className="watch-room-label">在场的人 · {room.participants.length}</p>
              {room.participants.length ? (
                <ul>
                  {room.participants.map((person) => (
                    <li key={person.id}>
                      <span>{person.nickname}</span>
                      {person.videoUrl && (
                        <a href={person.videoUrl} target="_blank" rel="noreferrer">
                          打开视频 ↗
                        </a>
                      )}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="watch-room-empty">还没有人留下视频入口。</p>
              )}
              <p className="watch-room-retention">
                消息通常保留约 {room.retentionHours} 小时，这里显示最近 80 条。
              </p>
            </aside>
            <div className="watch-room-chat">
              <div className="watch-room-messages" aria-live="polite">
                {room.messages.length ? (
                  room.messages.map((item) => (
                    <article
                      className={item.participantId === viewerId ? "is-me" : ""}
                      key={item.id}
                    >
                      <header>
                        <strong>{item.nickname}</strong>
                        <time>{timeLabel(item.createdAt)}</time>
                      </header>
                      <p>{item.message}</p>
                    </article>
                  ))
                ) : (
                  <p className="watch-room-empty">还没有话。可以从正在看的画面说起。</p>
                )}
              </div>
              <form className="watch-room-message-form" onSubmit={sendMessage}>
                <input
                  aria-label="写一句话"
                  value={message}
                  onChange={(event) => setMessage(event.target.value.slice(0, 280))}
                  placeholder="写下一句话…"
                  maxLength={280}
                />
                <button className="watch-room-submit" type="submit" disabled={busy || refreshing || !message.trim()}>
                  留下
                </button>
              </form>
            </div>
          </div>
        </section>
      )}
      {notice && (
        <p className="watch-room-notice" role="status">
          {notice}
        </p>
      )}
      <footer className="watch-room-footer">
        <span>聊天不收进《300条痕迹》。</span>
      </footer>
    </main>
  );
}
