const Redis = require("ioredis");

function redisOptions() {
  return {
    maxRetriesPerRequest: null,
    enableReadyCheck: true,
    lazyConnect: true,
    connectTimeout: 10000,
    retryStrategy(times) {
      if (times > 3) return null;
      return Math.min(times * 200, 1000);
    },
  };
}

/**
 * Redis 연결 설정.
 *
 * 우선순위:
 * 1) REDIS_URL
 * 2) REDIS_HOST (+ REDIS_PORT/USER/PASSWORD/DB)
 * 3) DB_HOST (+ DB_PORT/USER/PASSWORD/NAME)  ← AWEN 관리형 Redis가 DB_* 로 올 때
 * 4) 127.0.0.1:6379
 *
 * AWEN이 분석만 하고 Redis 호스팅을 안 만들면 REDIS_HOST=redis 같은
 * placeholder 가 들어올 수 있다. 그 경우 DNS 실패(ENOTFOUND redis)가 난다.
 */
function resolveRedisConfig() {
  if (process.env.REDIS_URL) {
    return {
      source: "REDIS_URL",
      url: process.env.REDIS_URL,
    };
  }

  const hasRedisHost = Boolean(process.env.REDIS_HOST);
  const host = hasRedisHost
    ? process.env.REDIS_HOST
    : process.env.DB_HOST || "127.0.0.1";
  const port = Number(
    hasRedisHost
      ? process.env.REDIS_PORT || 6379
      : process.env.DB_PORT || process.env.REDIS_PORT || 6379
  );
  const username = hasRedisHost
    ? process.env.REDIS_USER || undefined
    : process.env.DB_USER || process.env.REDIS_USER || undefined;
  const password = hasRedisHost
    ? process.env.REDIS_PASSWORD || undefined
    : process.env.DB_PASSWORD || process.env.REDIS_PASSWORD || undefined;
  const dbRaw = hasRedisHost
    ? process.env.REDIS_DB
    : process.env.DB_NAME || process.env.REDIS_DB;
  const db =
    dbRaw !== undefined && dbRaw !== "" && !Number.isNaN(Number(dbRaw))
      ? Number(dbRaw)
      : 0;

  return {
    source: hasRedisHost ? "REDIS_*" : process.env.DB_HOST ? "DB_*" : "default",
    host,
    port,
    username,
    password,
    db,
  };
}

function describeRedisTarget(cfg) {
  if (cfg.url) {
    try {
      const u = new URL(cfg.url);
      return `${cfg.source} → ${u.hostname}:${u.port || 6379}`;
    } catch {
      return `${cfg.source} → (REDIS_URL)`;
    }
  }
  return `${cfg.source} → ${cfg.host}:${cfg.port} db=${cfg.db}`;
}

function createRedis(label) {
  const cfg = resolveRedisConfig();
  const client = cfg.url
    ? new Redis(cfg.url, redisOptions())
    : new Redis({
        host: cfg.host,
        port: cfg.port,
        username: cfg.username,
        password: cfg.password,
        db: cfg.db,
        ...redisOptions(),
      });

  client.on("error", (err) => {
    console.error(`[Redis:${label}]`, err.message);
  });

  return client;
}

module.exports = { createRedis, resolveRedisConfig, describeRedisTarget };
