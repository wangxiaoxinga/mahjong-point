import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';

const directory = new URL('../backend/local/', import.meta.url);
const target = new URL('mahjong-yolon-best.onnx', directory);
const upstream = 'https://raw.githubusercontent.com/nikmomo/Mahjong-YOLO/main/models/nano/mahjong-yolon-best.onnx';
const expected = '3c7732c022d41c1a3f48cea931ce626416d92486ab5b86692312941d0cc22226';

async function download() {
  console.log('Downloading Mahjong-YOLO nano from GitHub…');
  const response = await fetch(upstream, { signal: AbortSignal.timeout(120000) });
  if (!response.ok) throw new Error(`Detector download failed: HTTP ${response.status}`);
  return Buffer.from(await response.arrayBuffer());
}

const present = existsSync(target);
const bytes = present ? await readFile(target) : await download();
if (createHash('sha256').update(bytes).digest('hex') !== expected) {
  throw new Error('Mahjong-YOLO checksum mismatch. No file was overwritten. See backend/deploy/photo-model-deploy.md.');
}
if (!present) {
  await mkdir(directory, { recursive: true });
  await writeFile(target, bytes, { flag: 'wx' });
}
console.log('Verified backend/local/mahjong-yolon-best.onnx');
