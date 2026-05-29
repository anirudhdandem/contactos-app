import { createClient, RedisClientType } from 'redis';
import { logger } from '../utils/logger';

const REDIS_URL = process.env.REDIS_URL || 'redis://localhost:6379';

let redisClient: RedisClientType | null = null;

export async function initRedis(): Promise<RedisClientType> {
  redisClient = createClient({ url: REDIS_URL });

  redisClient.on('error', (err) => logger.error({ err }, 'Redis error'));

  await redisClient.connect();
  return redisClient;
}

function client(): RedisClientType {
  if (!redisClient) throw new Error('Redis not initialized');
  return redisClient;
}

export async function getRedis(key: string): Promise<string | null> {
  return await client().get(key);
}

export async function getRedisJSON<T = any>(key: string): Promise<T | null> {
  const value = await getRedis(key);
  return value ? (JSON.parse(value) as T) : null;
}

export async function setRedis(
  key: string,
  value: string,
  expirySeconds?: number
): Promise<void> {
  if (expirySeconds) {
    await client().setEx(key, expirySeconds, value);
  } else {
    await client().set(key, value);
  }
}

export async function setRedisJSON(
  key: string,
  value: any,
  expirySeconds?: number
): Promise<void> {
  await setRedis(key, JSON.stringify(value), expirySeconds);
}

export async function deleteRedis(key: string): Promise<void> {
  await client().del(key);
}

export async function getAndDeleteRedis(key: string): Promise<string | null> {
  const value = await client().get(key);
  if (value) await client().del(key);
  return value;
}

export async function setSessionData(
  key: string,
  value: any,
  expirySeconds: number = 3600
): Promise<void> {
  await setRedisJSON(key, value, expirySeconds);
}

export async function addToQueue(queueKey: string, jobData: any): Promise<void> {
  await client().rPush(queueKey, JSON.stringify(jobData));
}

export async function getNextFromQueue(queueKey: string): Promise<any | null> {
  const jobString = await client().lPop(queueKey);
  return jobString ? JSON.parse(jobString) : null;
}

export async function blockingPopFromQueue(
  queueKey: string,
  timeoutSeconds: number = 5
): Promise<any | null> {
  const result = await client().blPop(queueKey, timeoutSeconds);
  return result ? JSON.parse(result.element) : null;
}

export async function getQueueLength(queueKey: string): Promise<number> {
  return await client().lLen(queueKey);
}

export async function closeRedis(): Promise<void> {
  if (redisClient) {
    await redisClient.quit();
  }
}
