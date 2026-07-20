const Redis = require("ioredis");

function redisOptions() {
  return {
    maxRetriesPerRequest: null,
    enableReadyCheck: true,
    lazyConnect: true,
  };
}

/**
 * AWEN 배포 시 Redis 연결도 DB_* 환경변수를 주입한다.
 * 로컬은 REDIS_* 또는 REDIS_URL 로도 가능.
 *
 * process.env.DB_HOST | REDIS_HOST
 * process.env.DB_PORT | REDIS_PORT
 * process.env.DB_NAME | REDIS_DB   (Redis DB index)
 * process.env.DB_USER | REDIS_USER
 * process.env.DB_PASSWORD | REDIS_PASSWORD
 */
function resolveRedisConfig() {
  if (process.env.REDIS_URL) {
    return { url: process.env.REDIS_URL };
  }

  const host =
    process.env.DB_HOST || process.env.REDIS_HOST || "127.0.0.1";
  const port = Number(
    process.env.DB_PORT || process.env.REDIS_PORT || 6379
  );
  const username =
    process.env.DB_USER || process.env.REDIS_USER || undefined;
  const password =
    process.env.DB_PASSWORD || process.env.REDIS_PASSWORD || undefined;
  const dbRaw = process.env.DB_NAME || process.env.REDIS_DB;
  const db =
    dbRaw !== undefined && dbRaw !== "" && !Number.isNaN(Number(dbRaw))
      ? Number(dbRaw)
      : 0;

  return { host, port, username, password, db };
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

module.exports = { createRedis, resolveRedisConfig };
