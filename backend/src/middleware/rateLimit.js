const buckets = new Map();

/**
 * Lightweight in-memory sliding-window rate limiter.
 * Disabled automatically when NODE_ENV === 'test' unless explicitly forced.
 */
export function createRateLimiter({
  windowMs = 60_000,
  max = 60,
  keyPrefix = 'global',
  message = 'Too many requests. Please slow down and try again shortly.'
} = {}) {
  return function rateLimitMiddleware(req, res, next) {
    if (process.env.DISABLE_RATE_LIMIT === 'true') {
      return next();
    }

    const identity = req.user?._id?.toString() || req.ip || 'unknown';
    const key = `${keyPrefix}:${identity}`;
    const now = Date.now();
    const cutoff = now - windowMs;

    let timestamps = buckets.get(key);
    if (!timestamps) {
      timestamps = [];
      buckets.set(key, timestamps);
    }

    while (timestamps.length > 0 && timestamps[0] <= cutoff) {
      timestamps.shift();
    }

    if (timestamps.length >= max) {
      const retryAfterSec = Math.max(1, Math.ceil((timestamps[0] + windowMs - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      return res.status(429).json({
        success: false,
        error: {
          code: 'RATE_LIMITED',
          message
        }
      });
    }

    timestamps.push(now);
    return next();
  };
}
