const { WebSocketServer } = require("ws");
const { randomUUID } = require("crypto");
const { createRedis } = require("./redis");

const PATH = "/ws/chat";
const CHANNEL = "awen:ws-chat";
const ONLINE_KEY = "awen:ws-chat:online";

/** @type {Map<string, { ws: import("ws").WebSocket, nickname: string, clientIp: string }>} */
const localClients = new Map();

function send(ws, payload) {
  if (ws.readyState === 1) ws.send(JSON.stringify(payload));
}

function deliverLocal(payload, exceptId = null) {
  const data = JSON.stringify(payload);
  for (const [id, client] of localClients) {
    if (id === exceptId) continue;
    if (client.ws.readyState === 1) client.ws.send(data);
  }
}

async function attachChatWebSocket(server, { instanceId = "unknown" } = {}) {
  const pub = createRedis("pub");
  const sub = createRedis("sub");

  await pub.connect();
  await sub.connect();
  await sub.subscribe(CHANNEL);

  sub.on("message", (channel, raw) => {
    if (channel !== CHANNEL) return;
    let envelope;
    try {
      envelope = JSON.parse(raw);
    } catch {
      return;
    }
    deliverLocal(envelope.payload, envelope.exceptId || null);
  });

  async function onlineCount() {
    return pub.scard(ONLINE_KEY);
  }

  async function publish(payload, exceptId = null) {
    await pub.publish(
      CHANNEL,
      JSON.stringify({ payload, exceptId })
    );
  }

  const wss = new WebSocketServer({ noServer: true, perMessageDeflate: false });

  server.on("upgrade", (req, socket, head) => {
    let pathname;
    try {
      pathname = new URL(req.url, `http://${req.headers.host}`).pathname;
    } catch {
      socket.destroy();
      return;
    }

    if (pathname !== PATH) {
      socket.destroy();
      return;
    }

    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit("connection", ws, req);
    });
  });

  wss.on("connection", async (ws, req) => {
    const id = randomUUID().slice(0, 8);
    const clientIp =
      req.headers["x-forwarded-for"]?.split(",")[0]?.trim() ||
      req.socket.remoteAddress;

    localClients.set(id, { ws, nickname: `guest-${id}`, clientIp });

    try {
      await pub.sadd(ONLINE_KEY, id);
    } catch (err) {
      console.error(`[WS] sadd online failed:`, err.message);
    }

    const online = await onlineCount().catch(() => localClients.size);

    // welcome 은 이 연결에만 (다른 인스턴스로 전파하지 않음)
    send(ws, {
      type: "welcome",
      id,
      nickname: `guest-${id}`,
      online,
      instance: instanceId,
      ts: new Date().toISOString(),
    });

    // 입장 공지는 Redis 로 전 인스턴스에 전파 (본인 except)
    await publish(
      {
        type: "system",
        message: `guest-${id} 님이 입장했습니다.`,
        online,
        ts: new Date().toISOString(),
      },
      id
    );

    ws.on("message", async (raw) => {
      let msg;
      try {
        msg = JSON.parse(String(raw));
      } catch {
        send(ws, { type: "error", message: "invalid json" });
        return;
      }

      const client = localClients.get(id);
      if (!client) return;

      if (msg.type === "ping") {
        send(ws, { type: "pong", ts: new Date().toISOString() });
        return;
      }

      if (msg.type === "nickname" && typeof msg.nickname === "string") {
        const next = msg.nickname.trim().slice(0, 20);
        if (!next) return;
        const prev = client.nickname;
        client.nickname = next;
        const count = await onlineCount().catch(() => localClients.size);
        await publish({
          type: "system",
          message: `${prev} → ${next} 으로 닉네임 변경`,
          online: count,
          ts: new Date().toISOString(),
        });
        send(ws, { type: "nickname_ok", nickname: next });
        return;
      }

      if (msg.type === "chat" && typeof msg.message === "string") {
        const text = msg.message.trim().slice(0, 500);
        if (!text) return;
        await publish({
          type: "chat",
          id,
          nickname: client.nickname,
          message: text,
          ts: new Date().toISOString(),
        });
      }
    });

    ws.on("close", async () => {
      const client = localClients.get(id);
      localClients.delete(id);
      try {
        await pub.srem(ONLINE_KEY, id);
      } catch (err) {
        console.error(`[WS] srem online failed:`, err.message);
      }
      const count = await onlineCount().catch(() => localClients.size);
      await publish({
        type: "system",
        message: `${client?.nickname || id} 님이 퇴장했습니다.`,
        online: count,
        ts: new Date().toISOString(),
      });
    });

    ws.on("error", (err) => {
      console.error(`[WS] ${id} error:`, err.message);
    });
  });

  console.log(`[WS] chat endpoint ready: ${PATH} (Redis Pub/Sub)`);

  return { pub, sub, localClients, onlineCount };
}

module.exports = { attachChatWebSocket };
