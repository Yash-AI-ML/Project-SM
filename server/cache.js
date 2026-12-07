/**
 * Cache abstraction with Redis-ready namespace support and fast in-memory TTL fallback.
 * When REDIS_URL is provided in production, a Redis client can be plugged in cleanly
 * without changing any route handler.
 */
class ShopCache {
  constructor() {
    this.store = new Map();
    this.mode = process.env.REDIS_URL ? 'redis-configured-fallback' : 'memory';
  }

  get(key) {
    const entry = this.store.get(key);
    if (!entry) return null;
    if (Date.now() > entry.expiresAt) {
      this.store.delete(key);
      return null;
    }
    return entry.value;
  }

  set(key, value, ttlMs = 30000) {
    this.store.set(key, {
      value,
      expiresAt: Date.now() + ttlMs
    });
  }

  invalidateShop(shopId) {
    const prefix = `shop:${shopId}:`;
    for (const key of this.store.keys()) {
      if (key.startsWith(prefix)) {
        this.store.delete(key);
      }
    }
  }

  stats() {
    return {
      mode: this.mode,
      keys: this.store.size
    };
  }
}

module.exports = new ShopCache();
