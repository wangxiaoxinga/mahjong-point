import { PHOTO_REVIEW_ZONES, type PhotoRect, type PhotoZone } from './photoImport';

export type RecognizedPhotoTile = {
  zone: PhotoZone; rect: PhotoRect; label: string; confidence: number; margin: number; uncertain: boolean;
};

/** Reject malformed responses before rendering coordinates or accepting partial results. */
export function parsePhotoResult(value: unknown): RecognizedPhotoTile[] {
  const tiles = (value as { tiles?: unknown } | null)?.tiles;
  if (!Array.isArray(tiles) || tiles.length > 32) throw new Error('服务端返回的识别结果无效，请重试。');
  return tiles.map(entry => {
    const rect = entry?.rect;
    if (!entry || !PHOTO_REVIEW_ZONES.some(zone => zone.id === entry.zone) || typeof entry.label !== 'string'
      || entry.label.length > 32 || typeof entry.uncertain !== 'boolean'
      || !Number.isFinite(entry.confidence) || entry.confidence < 0 || entry.confidence > 1
      || !Number.isFinite(entry.margin) || entry.margin < 0 || entry.margin > entry.confidence
      || !rect || ![rect.x, rect.y, rect.w, rect.h].every(Number.isFinite)
      || rect.x < 0 || rect.y < 0 || rect.w <= 0 || rect.h <= 0
      || rect.x + rect.w > 1.000001 || rect.y + rect.h > 1.000001) {
      throw new Error('服务端返回的识别结果无效，请重试。');
    }
    return { zone: entry.zone, rect: { x: rect.x, y: rect.y, w: rect.w, h: rect.h },
      label: entry.label, confidence: entry.confidence, margin: entry.margin, uncertain: entry.uncertain };
  });
}

export async function recognizePhoto(jpeg: Blob, signal: AbortSignal) {
  if (!['http:', 'https:'].includes(location.protocol)) throw new Error('拍照识别需要联网，请通过本站网址打开页面。');
  if (!navigator.onLine) throw new Error('当前处于离线状态，请联网后重新识别。');
  const controller = new AbortController();
  const cancel = () => controller.abort();
  signal.addEventListener('abort', cancel, { once: true });
  if (signal.aborted) cancel();
  const timer = window.setTimeout(cancel, 60000);
  try {
    const response = await fetch('/api/photo/recognize', {
      method: 'POST', mode: 'same-origin', redirect: 'error',
      headers: { 'Content-Type': 'image/jpeg' }, body: jpeg, signal: controller.signal,
    });
    const json: unknown = response.headers.get('content-type')?.includes('application/json')
      ? await response.json().catch(() => { throw new Error('服务端返回的识别结果无效，请重试。'); }) : undefined;
    if (!response.ok) {
      const error = (json as { error?: unknown } | undefined)?.error;
      throw new Error(typeof error === 'string' && error.length <= 200 ? error :
        response.status === 413 ? '照片超过服务端大小限制，请裁去多余背景后重试。' :
        response.status === 429 ? '识别请求过于频繁，请稍后重试。' : '服务端识别暂时不可用，请稍后重新识别。');
    }
    return parsePhotoResult(json);
  } catch (reason) {
    if (controller.signal.aborted && !signal.aborted) throw new Error('识别超时，请稍后重新识别。');
    if (reason instanceof TypeError) throw new Error('无法连接识别服务，请检查网络后重新识别。');
    if (reason instanceof SyntaxError) throw new Error('服务端返回的识别结果无效，请重试。');
    throw reason;
  } finally {
    window.clearTimeout(timer);
    signal.removeEventListener('abort', cancel);
  }
}
