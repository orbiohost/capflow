// One-time move of the old local storage/ folder into the S3 bucket.
//   npm run move-storage-to-s3
// Uploads storage/uploads/* and storage/outputs/* under the same keys (uploads/x.mp4, outputs/y.srt),
// which is exactly what existing projects point at. The local folder is deleted only if every file made it.
import './load-env.js';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3';

const serverDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const storageDir = path.join(serverDir, 'storage');

const { S3_BUCKET, AWS_REGION, S3_ENDPOINT } = process.env;
if (!S3_BUCKET || !AWS_REGION) {
  console.error('Set S3_BUCKET and AWS_REGION (and the AWS keys) in server/.env first.');
  process.exit(1);
}
if (!fs.existsSync(storageDir)) {
  console.log('No local storage folder, nothing to move.');
  process.exit(0);
}

const s3 = new S3Client({ region: AWS_REGION, ...(S3_ENDPOINT ? { endpoint: S3_ENDPOINT, forcePathStyle: true } : {}) });

const TYPES = {
  '.mp4': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm', '.mkv': 'video/x-matroska',
  '.avi': 'video/x-msvideo', '.m4v': 'video/mp4', '.wav': 'audio/wav', '.jpg': 'image/jpeg', '.png': 'image/png',
  '.srt': 'text/plain; charset=utf-8', '.ass': 'text/plain; charset=utf-8', '.txt': 'text/plain; charset=utf-8',
  '.vtt': 'text/vtt; charset=utf-8', '.json': 'application/json; charset=utf-8',
};

let moved = 0;
let failed = 0;
for (const folder of ['uploads', 'outputs']) {
  const dir = path.join(storageDir, folder);
  if (!fs.existsSync(dir)) continue;

  for (const name of fs.readdirSync(dir)) {
    const file = path.join(dir, name);
    if (!fs.statSync(file).isFile() || name.startsWith('.')) continue;

    const key = `${folder}/${name}`;
    try {
      await s3.send(
        new PutObjectCommand({
          Bucket: S3_BUCKET,
          Key: key,
          Body: fs.createReadStream(file),
          ContentLength: fs.statSync(file).size,
          ContentType: TYPES[path.extname(name).toLowerCase()] || 'application/octet-stream',
        }),
      );
      moved++;
      console.log(`  + ${key}`);
    } catch (err) {
      failed++;
      console.error(`  ! ${key}: ${err.message}`);
    }
  }
}

console.log(`\nUploaded ${moved} files, ${failed} failed.`);
if (failed) {
  console.log('Local storage folder kept. Fix the errors above and run this again.');
  process.exitCode = 1;
} else {
  try {
    fs.rmSync(storageDir, { recursive: true, force: true });
    console.log('Removed the local storage folder. Everything now lives in S3.');
  } catch (err) {
    // e.g. a read-only Docker volume mounted for the move; remove the volume itself afterwards
    console.log(`Everything is in S3. Couldn't remove ${storageDir} (${err.code}); delete it yourself.`);
  }
}
