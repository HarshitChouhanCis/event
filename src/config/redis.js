const Redis = require('ioredis');
const { promisify } = require('util');

// Create Redis client
const redisClient = new Redis({
  host: process.env.REDIS_HOST || 'localhost',
  port: process.env.REDIS_PORT || 6379,
  password: process.env.REDIS_PASSWORD || '',
  db: process.env.REDIS_DB || 0,
  keyPrefix: 'membership:'
});

// Handle Redis connection events
redisClient.on('connect', () => {
  console.log('Connected to Redis');
});

redisClient.on('error', (err) => {
  console.error('Redis connection error:', err);
});

// Set maximum cache size (1000 records)
const MAX_CACHE_SIZE = 1000;

// Cache TTL in seconds (10 minutes + buffer)
const CACHE_TTL = 60 * 11; // 11 minutes

// Keys
const KEYS = {
  MEMBERSHIP_LIST: 'membership:list',
  MEMBERSHIP_LIST_METADATA: 'membership:list:metadata'
};

module.exports = {
  redisClient,
  MAX_CACHE_SIZE,
  CACHE_TTL,
  KEYS,
  // Helper functions
  getAsync: promisify(redisClient.get).bind(redisClient),
  setAsync: promisify(redisClient.set).bind(redisClient),
  setexAsync: promisify(redisClient.setex).bind(redisClient),
  delAsync: promisify(redisClient.del).bind(redisClient)
}; 