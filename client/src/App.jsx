import { useCallback, useEffect, useMemo, useRef, useState } from "react";

const PING_INTERVAL_MS = 25_000;
const RECONNECT_BASE_MS = 1_000;
const RECONNECT_MAX_MS = 30_000;

function wsUrl() {
  const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
  return `${proto}//${window.location.host}/ws/chat`;
}

export default function App() {
  const [status, setStatus] = useState("connecting");
  const [online, setOnline] = useState(0);
  const [instance, setInstance] = useState("");
  const [nickname, setNickname] = useState("");
  const [draftNick, setDraftNick] = useState("");
  const [input, setInput] = useState("");
  const [messages, setMessages] = useState([]);
  const wsRef = useRef(null);
  const bottomRef = useRef(null);
  const myIdRef = useRef(null);
  const pingTimerRef = useRef(null);
  const reconnectTimerRef = useRef(null);
  const reconnectDelayRef = useRef(RECONNECT_BASE_MS);
  const shouldReconnectRef = useRef(true);
  const preferredNickRef = useRef("");

  const statusLabel = useMemo(() => {
    if (status === "open") return "연결됨";
    if (status === "connecting") return "연결 중…";
    return "끊김";
  }, [status]);

  const clearTimers = useCallback(() => {
    if (pingTimerRef.current) {
      clearInterval(pingTimerRef.current);
      pingTimerRef.current = null;
    }
    if (reconnectTimerRef.current) {
      clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
  }, []);

  const appendSystem = useCallback((text, ts = new Date().toISOString()) => {
    setMessages((prev) => [
      ...prev,
      {
        key: `${ts}-sys-${Math.random()}`,
        kind: "system",
        text,
        ts,
      },
    ]);
  }, []);

  const handleMessage = useCallback(
    (ev) => {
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
        setInstance(data.instance || "");
        appendSystem(
          `채팅방에 입장했습니다. (id: ${data.id}, WAS: ${data.instance || "?"})`,
          data.ts
        );

        const preferred = preferredNickRef.current.trim();
        if (
          preferred &&
          preferred !== data.nickname &&
          wsRef.current?.readyState === 1
        ) {
          wsRef.current.send(
            JSON.stringify({ type: "nickname", nickname: preferred })
          );
        }
        return;
      }

      if (data.type === "pong") return;

      if (data.type === "system") {
        if (typeof data.online === "number") setOnline(data.online);
        appendSystem(data.message, data.ts);
        return;
      }

      if (data.type === "nickname_ok") {
        setNickname(data.nickname);
        setDraftNick(data.nickname);
        preferredNickRef.current = data.nickname;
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
    },
    [appendSystem]
  );

  const scheduleReconnect = useCallback(() => {
    if (!shouldReconnectRef.current) return;

    const delay = reconnectDelayRef.current;
    reconnectTimerRef.current = setTimeout(() => {
      connectRef.current?.();
      reconnectDelayRef.current = Math.min(
        reconnectDelayRef.current * 2,
        RECONNECT_MAX_MS
      );
    }, delay);
  }, []);

  const connectRef = useRef(null);

  const connect = useCallback(() => {
    clearTimers();

    const prev = wsRef.current;
    if (prev) {
      prev.onopen = null;
      prev.onclose = null;
      prev.onerror = null;
      prev.onmessage = null;
      if (prev.readyState === 0 || prev.readyState === 1) prev.close();
    }

    setStatus("connecting");
    const ws = new WebSocket(wsUrl());
    wsRef.current = ws;

    ws.onopen = () => {
      reconnectDelayRef.current = RECONNECT_BASE_MS;
      setStatus("open");
      pingTimerRef.current = setInterval(() => {
        if (ws.readyState === 1) {
          ws.send(JSON.stringify({ type: "ping" }));
        }
      }, PING_INTERVAL_MS);
    };

    ws.onclose = () => {
      clearTimers();
      setStatus("closed");
      scheduleReconnect();
    };

    ws.onerror = () => {
      setStatus("closed");
    };

    ws.onmessage = handleMessage;
  }, [clearTimers, handleMessage, scheduleReconnect]);

  connectRef.current = connect;

  useEffect(() => {
    shouldReconnectRef.current = true;
    connect();

    return () => {
      shouldReconnectRef.current = false;
      clearTimers();
      const ws = wsRef.current;
      if (ws) {
        ws.onopen = null;
        ws.onclose = null;
        ws.onerror = null;
        ws.onmessage = null;
        if (ws.readyState === 0 || ws.readyState === 1) ws.close();
      }
    };
  }, [clearTimers, connect]);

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
    preferredNickRef.current = next;
    wsRef.current.send(JSON.stringify({ type: "nickname", nickname: next }));
  }

  function reconnectNow() {
    reconnectDelayRef.current = RECONNECT_BASE_MS;
    connect();
  }

  return (
    <div className="page">
      <header className="top">
        <div>
          <h1>AWEN WS Chat (Redis)</h1>
          <p className="sub">멀티 레플리카 · Redis Pub/Sub · `/ws/chat`</p>
          {instance ? (
            <p className="instance">연결된 WAS: <code>{instance}</code></p>
          ) : null}
        </div>
        <div className="status-wrap">
          <div className={`badge ${status}`}>
            <span className="dot" />
            {statusLabel}
            {status === "open" ? ` · ${online}명` : ""}
          </div>
          {status === "closed" ? (
            <button type="button" className="reconnect" onClick={reconnectNow}>
              다시 연결
            </button>
          ) : null}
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
