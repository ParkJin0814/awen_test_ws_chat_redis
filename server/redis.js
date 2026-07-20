const Redis = require("ioredis");

function redisOptions() {
  return {
    maxRetriesPerRequest: null,
    enableReadyCheck: true,
    lazyConnect: true,
  };
}

function createRedis(label) {
  const url = process.env.REDIS_URL;
  const client = url
    ? new Redis(url, redisOptions())
    : new Redis({
        host: process.env.REDIS_HOST || "127.0.0.1",
        port: Number(process.env.REDIS_PORT || 6379),
        password: process.env.REDIS_PASSWORD || undefined,
        ...redisOptions(),
      });

  client.on("error", (err) => {
    console.error(`[Redis:${label}]`, err.message);
  });

  return client;
}

module.exports = { createRedis };
