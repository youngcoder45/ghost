/** The ioredis client RateLimitModule connects at boot, shared by everything that needs Redis. */
export const REDIS = Symbol('REDIS');
