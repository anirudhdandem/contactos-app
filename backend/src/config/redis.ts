import { createClient, RedisClientType } from 'redis';
import { logger } from '../utils/logger';

const REDIS_URL = process.env.REDIS_URL!;  // validated by env.ts at startup

let redisClient: RedisClientType | null = null;

export async function initRedis(): Promise<RedisClientType> {
  redisClient = createClient({ url: REDIS_URL });

  redisClient.on('error', (err) => logger.error({ err }, 'Redis error'));

  await redisClient.connect();
  return redisClient;
}

export function getRedisClient(): RedisClientType {
  if (!redisClient) throw new Error('Redis not initialized');
  return redisClient;
}

export async function publishLog(campaignId: string, message: string): Promise<void> {
  const channel = `lookup-logs:${campaignId}`;
  await getRedisClient().publish(channel, message);
}

export async function getRedis(key: string): Promise<string | null> {
  return await getRedisClient().get(key);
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
    await getRedisClient().setEx(key, expirySeconds, value);
  } else {
    await getRedisClient().set(key, value);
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
  await getRedisClient().del(key);
}

export async function getAndDeleteRedis(key: string): Promise<string | null> {
  const value = await getRedisClient().get(key);
  if (value) await getRedisClient().del(key);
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
  await getRedisClient().rPush(queueKey, JSON.stringify(jobData));
}

export async function getNextFromQueue(queueKey: string): Promise<any | null> {
  const jobString = await getRedisClient().lPop(queueKey);
  return jobString ? JSON.parse(jobString) : null;
}

export async function blockingPopFromQueue(
  queueKey: string,
  timeoutSeconds: number = 5
): Promise<any | null> {
  const result = await getRedisClient().blPop(queueKey, timeoutSeconds);
  return result ? JSON.parse(result.element) : null;
}

export async function getQueueLength(queueKey: string): Promise<number> {
  return await getRedisClient().lLen(queueKey);
}

export async function closeRedis(): Promise<void> {
  if (redisClient) {
    await redisClient.quit();
  }
}
