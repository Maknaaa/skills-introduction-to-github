// Media storage: local disk by default, S3-compatible object storage when S3_BUCKET is set.
import fs from 'node:fs/promises';
import path from 'node:path';

const DIR = path.resolve(process.env.UPLOAD_DIR || './uploads');
const BUCKET = process.env.S3_BUCKET;
let s3 = null;

async function s3Client() {
  if (s3) return s3;
  const { S3Client } = await import('@aws-sdk/client-s3');
  s3 = new S3Client({
    region: process.env.S3_REGION || 'us-east-1',
    endpoint: process.env.S3_ENDPOINT || undefined,
    forcePathStyle: !!process.env.S3_ENDPOINT,
    credentials: process.env.S3_ACCESS_KEY_ID ? { accessKeyId: process.env.S3_ACCESS_KEY_ID, secretAccessKey: process.env.S3_SECRET_ACCESS_KEY } : undefined,
  });
  return s3;
}

export async function saveFile(id, file) {
  const key = `${id}${path.extname(file.originalname || '') || ''}`.replace(/[^\w.-]/g, '');
  if (BUCKET) {
    const { PutObjectCommand } = await import('@aws-sdk/client-s3');
    await (await s3Client()).send(new PutObjectCommand({ Bucket: BUCKET, Key: key, Body: file.buffer, ContentType: file.mimetype }));
  } else {
    await fs.mkdir(DIR, { recursive: true });
    await fs.writeFile(path.join(DIR, key), file.buffer);
  }
  return key;
}

export async function readFile(key) {
  if (BUCKET) {
    const { GetObjectCommand } = await import('@aws-sdk/client-s3');
    const out = await (await s3Client()).send(new GetObjectCommand({ Bucket: BUCKET, Key: key }));
    return Buffer.from(await out.Body.transformToByteArray());
  }
  return fs.readFile(path.join(DIR, path.basename(key)));
}
