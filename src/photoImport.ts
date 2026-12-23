import { ALL_TILES, RED_TILES, imageKey, sortTiles, tilesEqual, tileToString, type Meld, type Tile } from './tiles';
import { expectedHandSize } from './scoring';
import type { Conditions } from './types';

export const PHOTO_TILES = [...ALL_TILES, ...RED_TILES];
export const PHOTO_TILE_BY_KEY = new Map(PHOTO_TILES.map(tile => [imageKey(tile), tile]));
export const PHOTO_ZONES = [
  { id: 'hand', label: '暗手', limit: 13 },
  { id: 'win', label: '和牌', limit: 1 },
  { id: 'meld1', label: '副露第1组', limit: 4 },
  { id: 'meld2', label: '副露第2组', limit: 4 },
  { id: 'meld3', label: '副露第3组', limit: 4 },
  { id: 'meld4', label: '副露第4组', limit: 4 },
  { id: 'dora', label: '表宝指示牌', limit: 5 },
  { id: 'ura', label: '里宝指示牌', limit: 5 },
] as const;
export const PHOTO_REVIEW_ZONES = [...PHOTO_ZONES, { id: 'unassigned', label: '待分组', limit: 0 }] as const;
export type PhotoZone = typeof PHOTO_REVIEW_ZONES[number]['id'];
export type PhotoRect = { x: number; y: number; w: number; h: number };
export type PhotoSource = { width: number; height: number; jpeg: Blob; preview: string };
export type ReviewTile = { id: number; rect?: PhotoRect; tile?: Tile; uncertain: boolean };
export type Review = Map<PhotoZone, ReviewTile[]>;
export type ReviewIssue = { message: string; target: PhotoZone | 'riichi'; index?: number };
export const PHOTO_MELDS = PHOTO_ZONES.filter(zone => zone.id.startsWith('meld'));
const MAX_UPLOAD_BYTES = 6 * 1024 * 1024;

function copyPhoto(source: CanvasImageSource, width: number, height: number) {
  if (width < 320 || height < 180) throw new Error('图像分辨率太低，请使用看得清牌面的照片。');
  const scale = Math.min(1, 2560 / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  if (canvas.width < 320 || canvas.height < 180) throw new Error('照片比例过长，请裁去多余背景后重新选择。');
  const context = canvas.getContext('2d');
  if (!context) throw new Error('当前浏览器无法处理图片。');
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas;
}

async function preparePhoto(canvas: HTMLCanvasElement): Promise<PhotoSource> {
  // Encoding the full oriented canvas strips EXIF and keeps server coordinates aligned with the preview.
  for (const quality of [.94, .85, .75, .60]) {
    const jpeg = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('照片转换失败，请重新选择照片。')), 'image/jpeg', quality));
    if (jpeg.size <= MAX_UPLOAD_BYTES) {
      return { width: canvas.width, height: canvas.height, jpeg, preview: URL.createObjectURL(jpeg) };
    }
  }
  throw new Error('照片压缩后仍超过 6 MB，请选择较小的照片。');
}

export async function readPhoto(file: File): Promise<PhotoSource> {
  if (file.size > 20 * 1024 * 1024) throw new Error('请选择 20 MB 以内的照片。');
  const url = URL.createObjectURL(file);
  try {
    // HTMLImageElement applies image EXIF orientation before drawing in supported browsers.
    const image = new Image();
    image.src = url;
    await image.decode().catch(() => { throw new Error('无法读取这张图片，请选用 JPG、PNG 或 WebP。'); });
    return await preparePhoto(copyPhoto(image, image.naturalWidth, image.naturalHeight));
  } finally { URL.revokeObjectURL(url); }
}

export async function captureCameraPhoto(video: HTMLVideoElement): Promise<PhotoSource> {
  if (video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) throw new Error('相机还在准备，请稍后再拍。');
  return preparePhoto(copyPhoto(video, video.videoWidth, video.videoHeight));
}

export function suggestMeld(tiles: Tile[]): Meld['type'] | '' {
  if (tiles.length !== 3) return '';
  if (tiles.every(tile => tilesEqual(tile, tiles[0]))) return 'pon';
  const sorted = sortTiles(tiles);
  if (sorted[0].suit !== 'z' && sorted.every((tile, index) =>
    tile.suit === sorted[0].suit && tile.value === sorted[0].value + index)) return 'chi';
  return '';
}

// Keep recognition uncertainty separate from incomplete groups. A confirmed tile
// can still need a destination, and four identical tiles need the player's call.
export function inspectPhoto(review: Review, meldTypes: Partial<Record<PhotoZone, Meld['type']>>, riichi: Conditions['riichi']) {
  const issues: ReviewIssue[] = [];
  const melds: Meld[] = [];
  let pending = 0;
  for (const zone of PHOTO_REVIEW_ZONES) {
    review.get(zone.id)?.forEach((entry, index) => {
      if (entry.uncertain || !entry.tile) {
        pending++;
        const face = entry.tile ? tileToString(entry.tile) : '未知';
        issues.push({ target: zone.id, index, message: `请先核对${zone.label}第${index + 1}张（${face}）` });
      } else if (zone.id === 'unassigned') {
        issues.push({ target: zone.id, index, message: `请给第${index + 1}张待分组牌（${tileToString(entry.tile)}）选择归属` });
      }
    });
  }
  const count = (zone: PhotoZone) => review.get(zone)?.length ?? 0;
  if (count('win') !== 1) {
    issues.push({ target: 'win', index: 0, message: count('win') ? '和牌区只保留一张牌' : '请补录和牌，或点暗手设为和牌' });
  }
  const groups = PHOTO_MELDS.filter(zone => count(zone.id));
  for (const zone of groups) {
    const tiles = review.get(zone.id)!.flatMap(entry => entry.tile ? [entry.tile] : []);
    if (tiles.length !== count(zone.id)) continue;
    const inferred = suggestMeld(tiles);
    const type = meldTypes[zone.id] ?? inferred;
    if (tiles.length < 3) {
      issues.push({ target: zone.id, index: tiles.length, message: `${zone.label}不足三张，请补录或调整归属` });
    } else if (tiles.length === 4 && tiles.every(tile => tilesEqual(tile, tiles[0]))) {
      if (type === 'kan' || type === 'ankan') melds.push({ type, tiles });
      else issues.push({ target: zone.id, message: `${zone.label}需要区分明杠和暗杠` });
    } else if (!inferred) {
      issues.push({ target: zone.id, index: 0, message: `${zone.label}未组成顺子、刻子或杠，请核对牌面` });
    } else if (type !== inferred) {
      issues.push({ target: zone.id, message: `请更正${zone.label}的类型` });
    } else melds.push({ type, tiles });
  }
  const open = melds.some(meld => meld.type !== 'ankan');
  if (open && count('ura')) {
    issues.push({ target: 'ura', index: 0, message: '吃、碰或明杠后不能计里宝，请调整归属或移除' });
  } else if (!riichi && count('ura')) {
    issues.push({ target: 'riichi', message: '没有立直时不能计里宝牌，请检查立直状态' });
  }
  if (open && riichi) issues.push({ target: 'riichi', message: '吃、碰或明杠后不能立直' });
  for (const zone of PHOTO_ZONES) {
    if ((zone.id === 'dora' || zone.id === 'ura') && count(zone.id) > zone.limit) {
      issues.push({ target: zone.id, index: zone.limit, message: `${zone.label}最多${zone.limit}张，请调整归属或移除` });
    }
  }
  if (count('ura') > count('dora') && count('dora') < 5) {
    issues.push({ target: 'dora', index: count('dora'), message: '里宝指示牌多于表宝，请补录或调整归属' });
  }
  const expected = expectedHandSize(melds);
  if (groups.length === melds.length && count('hand') !== expected) {
    issues.push({ target: 'hand', index: count('hand') < expected ? count('hand') : expected,
      message: `暗手应有${expected}张，当前${count('hand')}张` });
  }
  return { pending, issues, melds };
}
