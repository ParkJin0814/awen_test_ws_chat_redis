const http = require("http");
const os = require("os");
const path = require("path");
const { randomUUID } = require("crypto");
const express = require("express");
const { attachChatWebSocket } = require("./chat");
const { resolveRedisConfig, describeRedisTarget } = require("./redis");

const app = express();
const PORT = Number(process.env.APP_PORT || process.env.PORT || 3000);
// 레플리카끼리 hostname 이 같아도 프로세스마다 구분되도록 boot UUID 를 붙인다.
const INSTANCE = `${process.env.HOSTNAME || os.hostname()}-${randomUUID().slice(0, 8)}`;

let redisReady = false;
let chatState = null;

app.get("/health", async (_req, res) => {
  let online = null;
  let redis = "disconnected";
  try {
    if (chatState?.pub) {
      const pong = await chatState.pub.ping();
      redis = pong === "PONG" ? "ok" : "error";
      online = await chatState.onlineCount();
    }
  } catch {
    redis = "error";
  }

  res.json({
    ok: redis === "ok",
    service: "awen-test-ws-chat-redis",
    instance: INSTANCE,
    redis,
    redisTarget: describeRedisTarget(resolveRedisConfig()),
    online,
    localClients: chatState?.localClients?.size ?? 0,
  });
});

const clientDist = path.join(__dirname, "..", "client", "dist");
app.use(express.static(clientDist));
app.get("*", (req, res, next) => {
  if (req.path.startsWith("/ws")) return next();
  res.sendFile(path.join(clientDist, "index.html"), (err) => {
    if (err) next();
  });
});

async function main() {
  const cfg = resolveRedisConfig();
  console.log(`[Redis] connecting via ${describeRedisTarget(cfg)}`);

  const server = http.createServer(app);
  chatState = await attachChatWebSocket(server, { instanceId: INSTANCE });
  redisReady = true;

  server.listen(PORT, "0.0.0.0", () => {
    console.log(`[HTTP] listening on 0.0.0.0:${PORT}`);
    console.log(`[WS]   endpoint: /ws/chat`);
    console.log(`[INST] ${INSTANCE}`);
    console.log(`[Redis] ready=${redisReady}`);
  });
}

main().catch((err) => {
  const cfg = resolveRedisConfig();
  console.error("[boot] failed:", err.message || err);
  console.error(
    `[boot] Redis target was ${describeRedisTarget(cfg)}. ` +
      "AWEN이 REDIS_HOST=redis 같은 placeholder만 넣고 실제 Redis 호스팅을 안 만들면 ENOTFOUND redis 가 납니다. " +
      "외부 Redis의 REDIS_HOST/REDIS_PORT/REDIS_PASSWORD 또는 REDIS_URL 을 주입하세요."
  );
  process.exit(1);
});
