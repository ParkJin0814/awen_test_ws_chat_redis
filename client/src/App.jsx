import { useEffect, useMemo, useRef, useState } from "react";

function wsUrl() {
  const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
  return `${proto}//${window.location.host}/ws/chat`;
}

export default function App() {
  const [status, setStatus] = useState("connecting");
  const [online, setOnline] = useState(0);
  const [nickname, setNickname] = useState("");
  const [draftNick, setDraftNick] = useState("");
  const [input, setInput] = useState("");
  const [messages, setMessages] = useState([]);
  const wsRef = useRef(null);
  const bottomRef = useRef(null);
  const myIdRef = useRef(null);

  const statusLabel = useMemo(() => {
    if (status === "open") return "연결됨";
    if (status === "connecting") return "연결 중…";
    return "끊김";
  }, [status]);

  useEffect(() => {
    const ws = new WebSocket(wsUrl());
    wsRef.current = ws;
    setStatus("connecting");

    ws.onopen = () => setStatus("open");
    ws.onclose = () => setStatus("closed");
    ws.onerror = () => setStatus("closed");

    ws.onmessage = (ev) => {
      let data;
      try {
        data = JSON.parse(ev.data);
      } catch {
        return;
      }

      if (data.type === "welcome") {
        myIdRef.current = data.id;
        setNickname(data.nickname);
        setDraftNick(data.nickname);
        setOnline(data.online);
        setMessages((prev) => [
          ...prev,
          {
            key: `${data.ts}-welcome`,
            kind: "system",
            text: `채팅방에 입장했습니다. (id: ${data.id})`,
            ts: data.ts,
          },
        ]);
        return;
      }

      if (data.type === "system") {
        if (typeof data.online === "number") setOnline(data.online);
        setMessages((prev) => [
          ...prev,
          {
            key: `${data.ts}-sys-${Math.random()}`,
            kind: "system",
            text: data.message,
            ts: data.ts,
          },
        ]);
        return;
      }

      if (data.type === "nickname_ok") {
        setNickname(data.nickname);
        return;
      }

      if (data.type === "chat") {
        setMessages((prev) => [
          ...prev,
          {
            key: `${data.ts}-${data.id}-${Math.random()}`,
            kind: "chat",
            mine: data.id === myIdRef.current,
            nickname: data.nickname,
            text: data.message,
            ts: data.ts,
          },
        ]);
      }
    };

    return () => ws.close();
  }, []);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  function sendChat(e) {
    e.preventDefault();
    const text = input.trim();
    if (!text || wsRef.current?.readyState !== 1) return;
    wsRef.current.send(JSON.stringify({ type: "chat", message: text }));
    setInput("");
  }

  function changeNick(e) {
    e.preventDefault();
    const next = draftNick.trim();
    if (!next || wsRef.current?.readyState !== 1) return;
    wsRef.current.send(JSON.stringify({ type: "nickname", nickname: next }));
  }

  return (
    <div className="page">
      <header className="top">
        <div>
          <h1>AWEN WS Chat (Redis)</h1>
          <p className="sub">멀티 레플리카 · Redis Pub/Sub · `/ws/chat`</p>
        </div>
        <div className={`badge ${status}`}>
          <span className="dot" />
          {statusLabel}
          {status === "open" ? ` · ${online}명` : ""}
        </div>
      </header>

      <form className="nick" onSubmit={changeNick}>
        <label htmlFor="nick">닉네임</label>
        <input
          id="nick"
          value={draftNick}
          onChange={(e) => setDraftNick(e.target.value)}
          maxLength={20}
          placeholder="닉네임"
        />
        <button type="submit" disabled={status !== "open"}>
          변경
        </button>
        <span className="hint">현재: {nickname || "-"}</span>
      </form>

      <main className="board">
        {messages.map((m) =>
          m.kind === "system" ? (
            <div key={m.key} className="row system">
              {m.text}
            </div>
          ) : (
            <div key={m.key} className={`row chat ${m.mine ? "mine" : ""}`}>
              <div className="meta">{m.nickname}</div>
              <div className="bubble">{m.text}</div>
            </div>
          )
        )}
        <div ref={bottomRef} />
      </main>

      <form className="composer" onSubmit={sendChat}>
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={status === "open" ? "메시지 입력…" : "연결 대기 중…"}
          disabled={status !== "open"}
          maxLength={500}
          autoComplete="off"
        />
        <button type="submit" disabled={status !== "open" || !input.trim()}>
          전송
        </button>
      </form>
    </div>
  );
}
