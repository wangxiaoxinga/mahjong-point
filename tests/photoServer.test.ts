import { afterEach, describe, expect, it, vi } from 'vitest';
import { parsePhotoResult, recognizePhoto } from '../src/photoServer';

const face = { zone: 'hand', rect: { x: .1, y: .2, w: .1, h: .2 }, label: '0s', confidence: .99, margin: .8, uncertain: false };

afterEach(() => vi.unstubAllGlobals());

describe('whole photo recognition protocol', () => {
  it('retains server order, regions and unsupported classes for manual review', () => {
    expect(parsePhotoResult({ tiles: [face, { ...face, label: 'back', zone: 'unassigned', uncertain: true }] }))
      .toEqual([face, { ...face, label: 'back', zone: 'unassigned', uncertain: true }]);
    expect(parsePhotoResult({ tiles: [] })).toEqual([]);
  });

  it('rejects malformed, partial, oversized and invalid coordinate responses', () => {
    for (const input of [
      null, {}, { tiles: [face, null] }, { tiles: Array(33).fill(face) },
      { tiles: [{ ...face, zone: 'unknown' }] }, { tiles: [{ ...face, margin: 1 }] },
      { tiles: [{ ...face, confidence: NaN }] }, { tiles: [{ ...face, uncertain: undefined }] },
      { tiles: [{ ...face, rect: { ...face.rect, w: -1 } }] },
      { tiles: [{ ...face, rect: { ...face.rect, x: .99 } }] },
    ]) expect(() => parsePhotoResult(input)).toThrow('识别结果无效');
  });

  function connected() {
    vi.stubGlobal('location', { protocol: 'https:' });
    vi.stubGlobal('navigator', { onLine: true });
    vi.stubGlobal('window', { setTimeout, clearTimeout });
  }

  it('uploads one complete JPEG body with no classifier or status request', async () => {
    connected();
    const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({ tiles: [face] }), {
      headers: { 'Content-Type': 'application/json' },
    }));
    vi.stubGlobal('fetch', fetch);
    const jpeg = new Blob(['full image'], { type: 'image/jpeg' });
    expect(await recognizePhoto(jpeg, new AbortController().signal)).toEqual([face]);
    expect(fetch).toHaveBeenCalledOnce();
    expect(fetch).toHaveBeenCalledWith('/api/photo/recognize', expect.objectContaining({
      method: 'POST', mode: 'same-origin', redirect: 'error', body: jpeg, headers: { 'Content-Type': 'image/jpeg' },
    }));
  });

  it('reports backend errors and has no local fallback', async () => {
    connected();
    const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: '服务端模型未配置' }), {
      status: 503, headers: { 'Content-Type': 'application/json' },
    }));
    vi.stubGlobal('fetch', fetch);
    await expect(recognizePhoto(new Blob(), new AbortController().signal)).rejects.toThrow('服务端模型未配置');
    expect(fetch).toHaveBeenCalledOnce();
  });

  it('requires an online website before sending a photo', async () => {
    connected();
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    vi.stubGlobal('navigator', { onLine: false });
    await expect(recognizePhoto(new Blob(), new AbortController().signal)).rejects.toThrow('离线');
    vi.stubGlobal('location', { protocol: 'file:' });
    await expect(recognizePhoto(new Blob(), new AbortController().signal)).rejects.toThrow('本站网址');
    expect(fetch).not.toHaveBeenCalled();
  });

  it('propagates dialog cancellation to the request', async () => {
    connected();
    const controller = new AbortController();
    vi.stubGlobal('fetch', vi.fn(async (_path, options: RequestInit) => {
      controller.abort();
      expect(options.signal?.aborted).toBe(true);
      throw new DOMException('Aborted', 'AbortError');
    }));
    await expect(recognizePhoto(new Blob(), controller.signal)).rejects.toMatchObject({ name: 'AbortError' });
  });
});
