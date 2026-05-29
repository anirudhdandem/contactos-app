import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { logger } from './logger';

// Store local uploads outside the repo so Next/ts-node-dev watchers don't
// restart or refresh the app on every generated CSV write.
const LOCAL_UPLOAD_DIR =
  process.env.LOCAL_UPLOAD_DIR || path.join(os.tmpdir(), 'contactos-app-uploads');

async function ensureLocalDir(): Promise<void> {
  try {
    await fs.mkdir(LOCAL_UPLOAD_DIR, { recursive: true });
  } catch {
    // ignore
  }
}

/**
 * Uploads to S3 if AWS credentials are set, otherwise stores locally.
 * Returns a URL/path that can be passed to downloadFromS3.
 */
export async function uploadToS3(fileName: string, buffer: Buffer): Promise<string> {
  const hasAws =
    process.env.AWS_ACCESS_KEY_ID &&
    process.env.AWS_SECRET_ACCESS_KEY &&
    process.env.AWS_S3_BUCKET;

  if (!hasAws) {
    await ensureLocalDir();
    const safeName = fileName.replace(/[^a-zA-Z0-9._-]/g, '_');
    const filePath = path.join(LOCAL_UPLOAD_DIR, safeName);
    await fs.writeFile(filePath, buffer);
    logger.info({ filePath }, 'Stored CSV locally (AWS not configured)');
    return `local://${safeName}`;
  }

  // Lazy load AWS SDK so installing is optional
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const AWS = require('aws-sdk');
    const s3 = new AWS.S3({ region: process.env.AWS_REGION });
    const key = fileName;
    await s3
      .putObject({
        Bucket: process.env.AWS_S3_BUCKET,
        Key: key,
        Body: buffer,
        ContentType: 'text/csv',
      })
      .promise();
    return `s3://${process.env.AWS_S3_BUCKET}/${key}`;
  } catch (err) {
    logger.warn({ err }, 'AWS SDK not available, falling back to local storage');
    await ensureLocalDir();
    const safeName = fileName.replace(/[^a-zA-Z0-9._-]/g, '_');
    const filePath = path.join(LOCAL_UPLOAD_DIR, safeName);
    await fs.writeFile(filePath, buffer);
    return `local://${safeName}`;
  }
}

export async function downloadFromS3(url: string): Promise<string> {
  if (url.startsWith('local://')) {
    const fileName = url.replace('local://', '');
    const filePath = path.join(LOCAL_UPLOAD_DIR, fileName);
    return await fs.readFile(filePath, 'utf-8');
  }

  if (url.startsWith('s3://')) {
    const match = url.match(/^s3:\/\/([^/]+)\/(.+)$/);
    if (!match) throw new Error(`Invalid S3 URL: ${url}`);
    const [, bucket, key] = match;
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const AWS = require('aws-sdk');
    const s3 = new AWS.S3({ region: process.env.AWS_REGION });
    const obj = await s3.getObject({ Bucket: bucket, Key: key }).promise();
    return obj.Body.toString('utf-8');
  }

  throw new Error(`Unsupported URL scheme: ${url}`);
}
