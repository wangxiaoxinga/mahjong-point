import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

type Zone = 'hand' | 'win' | 'meld1' | 'meld2' | 'meld3' | 'meld4' | 'dora' | 'ura' | 'unassigned';
type RecognizedTile = {
  zone: Zone; label: string; rect: { x: number; y: number; w: number; h: number };
  confidence: number; margin: number; uncertain: boolean;
};

function responseTiles(groups: Partial<Record<Zone, string[]>>): RecognizedTile[] {
  const row: Record<Zone, number> = { hand: .4, win: .4, meld1: .7, meld2: .7, meld3: .7, meld4: .7, dora: .08, ura: .08, unassigned: .85 };
  const start: Record<Zone, number> = { hand: .02, win: .9, meld1: .02, meld2: .26, meld3: .5, meld4: .74, dora: .02, ura: .55, unassigned: .02 };
  return Object.entries(groups).flatMap(([zone, labels]) => labels!.map((label, index) => ({
    zone: zone as Zone, label, rect: { x: start[zone as Zone] + .055 * index, y: row[zone as Zone], w: .04, h: .1 },
    confidence: .98, margin: .95, uncertain: false,
  })));
}
function kanTiles() {
  return responseTiles({
    hand: ['1m', '1m', '1m', '2p', '2p', '2p', '3s', '3s', '3s', '4z'],
    win: ['4z'], meld1: ['0p', '5p', '5p', '5p'], dora: ['5z'], ura: ['9s'],
  });
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => Object.assign(window, { MAHJONG_CONFIG: { photo: true } }));
  await page.route('**/api/photo/recognize', route => route.fulfill({ json: { tiles: kanTiles() } }));
});

async function testPhoto(page: Page) {
  const keys = ['1m', '2p', '3s', '4z', '0p', '5p', '5z', '9s'];
  const assets = keys.map(key =>
    [key, 'data:image/png;base64,' + readFileSync(resolve('src/assets/tiles', key + '.png')).toString('base64')] as const);
  const encoded = await page.evaluate(async assets => {
    const canvas = document.createElement('canvas');
    canvas.width = 1400;
    canvas.height = 760;
    const context = canvas.getContext('2d')!;
    context.fillStyle = '#253533';
    context.fillRect(0, 0, canvas.width, canvas.height);
    for (const [index, [, url]] of assets.entries()) {
      const image = new Image();
      image.src = url;
      await image.decode();
      context.drawImage(image, 100 + index * 51, 300, 43, 62);
    }
    return canvas.toDataURL('image/jpeg', .92).split(',')[1];
  }, assets);
  return Buffer.from(encoded, 'base64');
}
async function openPhoto(page: Page) {
  await page.goto('/');
  const photo = await testPhoto(page);
  await page.getByRole('button', { name: '拍照录牌', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '拍照录牌' });
  await dialog.getByLabel('摆牌照片', { exact: true }).setInputFiles({ name: 'test-hand.jpg', mimeType: 'image/jpeg', buffer: photo });
  return dialog;
}

test('uploads one whole JPEG and imports the server result into scoring', async ({ page }) => {
  const requests: Buffer[] = [];
  const tiles = responseTiles({
    hand: ['2p', '2p', '2p', '3s', '3s', '7s', '7s', '7s', '4z', '4z'],
    win: ['3s'], meld1: ['1m', '1m', '1m'], dora: ['6p'],
  });
  await page.route('**/api/photo/recognize', async route => {
    expect(route.request().method()).toBe('POST');
    expect(route.request().headers()['content-type']).toContain('image/jpeg');
    const bytes = route.request().postDataBuffer()!;
    expect([...bytes.subarray(0, 2)]).toEqual([255, 216]);
    requests.push(bytes);
    await route.fulfill({ json: { tiles } });
  });
  const dialog = await openPhoto(page);
  await expect(dialog.getByText('15 张 · 0 张待确认')).toBeVisible();
  await expect(dialog.getByLabel('副露第1组类型')).toHaveValue('pon');
  expect(requests).toHaveLength(1);
  const dimensions = await page.evaluate(async encoded => {
    const image = new Image();
    image.src = 'data:image/jpeg;base64,' + encoded;
    await image.decode();
    return [image.naturalWidth, image.naturalHeight];
  }, requests[0].toString('base64'));
  expect(dimensions).toEqual([1400, 760]);
  await expect(dialog.getByText(/整张照片/)).toBeVisible();
  await expect(dialog.getByRole('button', { name: '导入 ONNX 模型' })).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: '试用示例' })).toHaveCount(0);
  await dialog.getByRole('button', { name: '表宝指示牌第1张，6筒' }).click();
  await expect(dialog.getByLabel('保存为本副牌模板')).toHaveCount(0);
  await dialog.getByRole('button', { name: '确认牌面' }).click();
  await dialog.getByRole('button', { name: '确认导入' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('button', { name: '移除第1组碰' })).toBeVisible();
  await page.getByRole('button', { name: '自摸', exact: true }).click();
  await page.getByRole('button', { name: '计算点数' }).click();
  await expect(page.locator('.yaku-list')).toContainText('对对和');
  await expect(page.locator('.yaku-list')).toContainText('三暗刻');
  await expect(page.getByTestId('total-score')).toHaveText('8,000点');
});

test('reviews uncertain tiles and preserves kan, riichi and undo validation on a 320px screen', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 760 });
  const tiles = kanTiles();
  tiles[0] = { ...tiles[0], label: '9m', confidence: .55, margin: .08, uncertain: true };
  await page.route('**/api/photo/recognize', route => route.fulfill({ json: { tiles } }));
  const dialog = await openPhoto(page);
  await expect(dialog.getByRole('heading', { name: '核对识别结果' })).toBeFocused();
  await expect(dialog.getByText('17 张 · 1 张待确认')).toBeVisible();
  const meldType = dialog.getByLabel('副露第1组类型');
  const confirm = dialog.getByRole('button', { name: '确认导入' });
  const issues = dialog.getByLabel('待处理项');
  await expect(issues.getByRole('button')).toHaveCount(3);
  await expect(issues).toContainText('暗手第1张');
  await expect(issues).toContainText('区分明杠和暗杠');
  await expect(issues).toContainText('没有立直时不能计里宝牌');
  await issues.getByRole('button', { name: /区分明杠和暗杠/ }).click();
  await expect(meldType).toBeFocused();
  await issues.getByRole('button', { name: /没有立直/ }).click();
  await expect(dialog.getByLabel('立直状态')).toBeFocused();
  await expect(meldType).toHaveValue('');
  await confirm.click();
  await expect(dialog.getByRole('alert')).toContainText('请先核对');
  await issues.getByRole('button', { name: /暗手第1张/ }).click();
  await expect(dialog.getByLabel('第 1 张牌')).toBeFocused();
  await expect(dialog.getByRole('button', { name: '确认牌面' })).toBeInViewport();
  await dialog.getByLabel('第 1 张牌').selectOption('1m');
  await dialog.getByRole('button', { name: '确认牌面' }).click();
  await expect(dialog.getByText('17 张 · 0 张待确认')).toBeVisible();
  const win = dialog.getByRole('button', { name: '从照片核对和牌第1张' });
  await win.click();
  await dialog.getByLabel('牌的归属').selectOption('hand');
  await dialog.getByRole('button', { name: '确认牌面' }).click();
  await expect(win).toHaveCount(0);
  await dialog.getByRole('button', { name: '从照片核对暗手第11张' }).click();
  await dialog.getByLabel('牌的归属').selectOption('win');
  await dialog.getByRole('button', { name: '确认牌面' }).click();
  await expect(win).toBeVisible();
  await confirm.click();
  await expect(dialog.getByRole('alert')).toContainText('区分明杠和暗杠');
  await meldType.selectOption('ankan');
  await confirm.click();
  await expect(dialog.getByRole('alert')).toContainText('没有立直时不能计里宝牌');
  await dialog.getByLabel('立直状态').selectOption('1');
  await expect(issues).toHaveCount(0);
  expect(await dialog.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
  await confirm.click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('button', { name: '移除第1组暗杠' })).toBeVisible();
  await expect(page.getByRole('button', { name: '用北作为和牌' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('button', { name: '移除里宝指示牌9索' })).toBeVisible();
  await page.getByRole('button', { name: '撤销上一步' }).click();
  await expect(page.getByRole('button', { name: '暗手 0 / 13' })).toBeVisible();
});

test('swaps a full hand and win while retaining both crops and the original pending status', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const tiles = responseTiles({
    hand: ['1m', '3m', '4m', '5m', '6m', '2p', '3p', '4p', '8p', '8p', '1s', '2s', '3s'],
    win: ['2m'],
  });
  tiles[13].uncertain = true;
  await page.route('**/api/photo/recognize', route => route.fulfill({ json: { tiles } }));
  const dialog = await openPhoto(page);
  const firstTile = dialog.getByRole('button', { name: '暗手第1张，1万', exact: true });
  const origin = dialog.getByRole('button', { name: '和牌第1张，2万，待确认', exact: true });
  const handCrop = await firstTile.locator('svg').getAttribute('viewBox');
  const winCrop = await origin.locator('svg').getAttribute('viewBox');
  expect(handCrop).not.toEqual(winCrop);
  await firstTile.click();
  await dialog.getByRole('button', { name: '设为和牌', exact: true }).click();
  const swappedWin = dialog.getByRole('button', { name: '和牌第1张，1万', exact: true });
  const swappedHand = dialog.getByRole('button', { name: '暗手第1张，2万，待确认', exact: true });
  await expect(swappedWin.locator('svg')).toHaveAttribute('viewBox', handCrop!);
  await expect(swappedHand.locator('svg')).toHaveAttribute('viewBox', winCrop!);
  await expect(swappedWin).toBeFocused();
  await expect(dialog.getByText('14 张 · 1 张待确认')).toBeVisible();
  await dialog.getByRole('button', { name: '从照片核对暗手第1张', exact: true }).click();
  await dialog.getByRole('button', { name: '确认牌面' }).click();
  await expect(dialog.getByLabel('待处理项')).toHaveCount(0);
  await dialog.getByRole('button', { name: '确认导入' }).click();
  await expect(page.getByRole('button', { name: '用1万作为和牌' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.concealed-tiles img')).toHaveCount(13);
});

test('only shows used meld groups and opens the next empty group for correction', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  const dialog = await openPhoto(page);
  const addMeld = dialog.getByRole('button', { name: '添加副露', exact: true });
  const groups = dialog.getByRole('region', { name: /副露第\d组/ });
  await expect(groups).toHaveCount(1);
  await addMeld.click();
  await expect(dialog.getByLabel('第 1 张牌')).toBeFocused();
  await dialog.getByRole('button', { name: '取消', exact: true }).click();
  await expect(groups).toHaveCount(1);
  await addMeld.click();
  await dialog.getByLabel('第 1 张牌').selectOption('2s');
  await dialog.getByRole('button', { name: '确认牌面' }).click();
  await expect(groups).toHaveCount(2);
  await expect(dialog.getByLabel('待处理项')).toContainText('副露第2组不足三张');
  await dialog.getByRole('button', { name: '副露第2组第1张，2索', exact: true }).click();
  await dialog.getByRole('button', { name: '移除此张' }).click();
  await expect(groups).toHaveCount(1);
  await expect(addMeld).toBeEnabled();
  expect(await dialog.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
});

test('keeps the review open when final inventory validation fails and allows correcting it', async ({ page }) => {
  const tiles = kanTiles();
  const indicator = tiles.find(tile => tile.zone === 'dora')!;
  indicator.label = '5p'; // Four fives are already in the kan.
  await page.route('**/api/photo/recognize', route => route.fulfill({ json: { tiles } }));
  const dialog = await openPhoto(page);
  await dialog.getByLabel('副露第1组类型').selectOption('ankan');
  await dialog.getByLabel('立直状态').selectOption('1');
  await expect(dialog.getByLabel('待处理项')).toHaveCount(0);
  await dialog.getByRole('button', { name: '确认导入' }).click();
  await expect(dialog.getByRole('alert')).toContainText('不能超过4张');
  await expect(dialog.getByRole('alert')).toBeFocused();
  await dialog.getByRole('button', { name: '表宝指示牌第1张，5筒' }).click();
  await dialog.getByLabel('第 1 张牌').selectOption('5z');
  await dialog.getByRole('button', { name: '确认牌面' }).click();
  await dialog.getByRole('button', { name: '确认导入' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('button', { name: '移除表宝指示牌白' })).toBeVisible();
});

test('reports server failure and retries the selected photo without a local fallback', async ({ page }) => {
  let failed = true;
  let attempts = 0;
  await page.route('**/api/photo/recognize', route => {
    attempts++;
    return route.fulfill(failed
      ? { status: 503, json: { error: '测试识别服务暂时不可用，请重试。' } }
      : { json: { tiles: kanTiles() } });
  });
  const dialog = await openPhoto(page);
  await expect(dialog.getByRole('alert')).toContainText('测试识别服务暂时不可用');
  await expect(dialog.locator('.photo-image')).toBeVisible();
  await expect(dialog.locator('.photo-pick')).toHaveCount(0);
  failed = false;
  await dialog.getByRole('button', { name: '重新识别' }).click();
  await expect(dialog.getByText('17 张 · 0 张待确认')).toBeVisible();
  expect(attempts).toBe(2);

  // A later failure must retain the user's review instead of replacing it.
  await dialog.getByRole('button', { name: '暗手第1张，1万', exact: true }).click();
  await dialog.getByRole('button', { name: '移除此张' }).click();
  failed = true;
  await dialog.getByRole('button', { name: '重新识别' }).click();
  await expect(dialog.getByRole('alert')).toContainText('测试识别服务暂时不可用');
  await expect(dialog.getByText('16 张 · 0 张待确认')).toBeVisible();
});

test('locks review controls during recognition so later responses cannot overwrite new edits', async ({ page }) => {
  let start!: () => void;
  let finish!: () => void;
  const started = new Promise<void>(resolve => { start = resolve; });
  const gate = new Promise<void>(resolve => { finish = resolve; });
  const dialog = await openPhoto(page);
  await expect(dialog.getByText('17 张 · 0 张待确认')).toBeVisible();
  await page.route('**/api/photo/recognize', async route => {
    start();
    await gate;
    await route.fulfill({ json: { tiles: kanTiles() } });
  });
  await dialog.getByRole('button', { name: '重新识别' }).click();
  await started;
  try {
    for (const control of await dialog.locator('.photo-review button, .photo-review select, .photo-detection').all()) {
      await expect(control).toBeDisabled();
    }
    await expect(dialog.getByRole('button', { name: '选择照片', exact: true })).toBeDisabled();
  } finally { finish(); }
  await expect(dialog.getByRole('button', { name: '重新识别' })).toBeEnabled();
  await expect(dialog.getByRole('button', { name: '暗手第1张，1万', exact: true })).toBeEnabled();
});

test('rejects a malformed response and lets the user retry without showing invented tiles', async ({ page }) => {
  await page.route('**/api/photo/recognize', route => route.fulfill({
    json: { tiles: [{ ...kanTiles()[0], rect: { x: -1, y: .2, w: .1, h: .1 } }] },
  }));
  const dialog = await openPhoto(page);
  await expect(dialog.getByRole('alert')).toBeVisible();
  await expect(dialog.locator('.photo-pick')).toHaveCount(0);
  await page.route('**/api/photo/recognize', route => route.fulfill({ json: { tiles: [] } }));
  await dialog.getByRole('button', { name: '重新识别' }).click();
  await expect(dialog.getByText('0 张 · 0 张待确认')).toBeVisible();
  await expect(dialog.getByRole('button', { name: '补录暗手', exact: true })).toBeEnabled();
});

test('portable HTML explains that photo recognition needs a server', async ({ page }) => {
  await page.route(/^https?:/, route => route.abort());
  await page.goto(pathToFileURL(resolve('dist/index.html')).href);
  const photo = await testPhoto(page);
  await page.getByRole('button', { name: '拍照录牌', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '拍照录牌' });
  await dialog.getByLabel('摆牌照片', { exact: true }).setInputFiles({ name: 'offline.jpg', mimeType: 'image/jpeg', buffer: photo });
  await expect(dialog.getByRole('alert')).toBeVisible();
  await expect(dialog.locator('.photo-pick')).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: '试用示例' })).toHaveCount(0);
});

test('an offline page keeps the selected photo and can recognize after reconnecting', async ({ page }) => {
  await page.addInitScript(() => { Object.defineProperty(navigator, 'onLine', { configurable: true, value: false }); });
  let requests = 0;
  await page.route('**/api/photo/recognize', route => {
    requests++;
    return route.fulfill({ json: { tiles: kanTiles() } });
  });
  const dialog = await openPhoto(page);
  await expect(dialog.getByRole('alert')).toContainText('离线');
  expect(requests).toBe(0);
  await expect(dialog.locator('.photo-image')).toBeVisible();
  await page.evaluate(() => { Object.defineProperty(navigator, 'onLine', { configurable: true, value: true }); });
  await dialog.getByRole('button', { name: '重新识别' }).click();
  await expect(dialog.getByText('17 张 · 0 张待确认')).toBeVisible();
  expect(requests).toBe(1);
});

test('a non-playing label needs manual selection even when the server marks it confident', async ({ page }) => {
  const tiles = kanTiles();
  tiles[0] = { ...tiles[0], label: 'back' };
  await page.route('**/api/photo/recognize', route => route.fulfill({ json: { tiles } }));
  const dialog = await openPhoto(page);
  await expect(dialog.getByText('17 张 · 1 张待确认')).toBeVisible();
  await dialog.getByRole('button', { name: '暗手第1张，未知，待确认', exact: true }).click();
  await expect(dialog.getByRole('button', { name: '确认牌面' })).toBeDisabled();
  await dialog.getByLabel('第 1 张牌').selectOption('1m');
  await dialog.getByRole('button', { name: '确认牌面' }).click();
  await expect(dialog.getByText('17 张 · 0 张待确认')).toBeVisible();
});

type TestCameraWindow = typeof window & { cameraTracks: MediaStreamTrack[]; finishOpeningCamera: () => void };

test('camera uploads the full frame and releases streams after cancellation, capture and closing', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  const photo = await testPhoto(page);
  await page.evaluate(async encoded => {
    const image = new Image();
    image.src = 'data:image/jpeg;base64,' + encoded;
    await image.decode();
    const cameraWindow = window as TestCameraWindow;
    cameraWindow.cameraTracks = [];
    const canvas = document.createElement('canvas');
    canvas.width = 1200;
    canvas.height = 1500;
    const context = canvas.getContext('2d')!;
    Object.defineProperty(navigator.mediaDevices, 'getUserMedia', { value: async () => {
      const stream = canvas.captureStream(0);
      const [track] = stream.getVideoTracks() as CanvasCaptureMediaStreamTrack[];
      cameraWindow.cameraTracks.push(track);
      context.fillStyle = '#bbb';
      context.fillRect(0, 0, 1200, 1500);
      context.drawImage(image, 0, 800);
      track.requestFrame();
      return new Promise<MediaStream>(resolve => {
        cameraWindow.finishOpeningCamera = () => resolve(stream);
      });
    } });
  }, photo.toString('base64'));
  const uploads: Buffer[] = [];
  await page.route('**/api/photo/recognize', route => {
    uploads.push(route.request().postDataBuffer()!);
    return route.fulfill({ json: { tiles: kanTiles() } });
  });
  await page.getByRole('button', { name: '拍照录牌', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '拍照录牌' });
  const open = dialog.getByRole('button', { name: '打开相机' });
  const shutter = dialog.getByRole('button', { name: '拍照并识别' });
  await open.click();
  await expect(shutter).toBeDisabled();
  await dialog.getByRole('button', { name: '取消拍照' }).click();
  await page.evaluate(() => (window as TestCameraWindow).finishOpeningCamera());
  await expect.poll(() => page.evaluate(() => (window as TestCameraWindow).cameraTracks[0].readyState)).toBe('ended');
  await open.click();
  await page.evaluate(() => (window as TestCameraWindow).finishOpeningCamera());
  await expect(shutter).toBeEnabled();
  await expect(dialog.locator('video')).toBeVisible();
  await expect(dialog.getByLabel('拍摄辅助线')).toBeVisible();
  expect(await dialog.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
  await shutter.click();
  await expect(dialog.getByRole('heading', { name: '核对识别结果' })).toBeFocused();
  await expect(dialog.getByText('17 张 · 0 张待确认')).toBeVisible();
  expect(uploads).toHaveLength(1);
  const dimensions = await page.evaluate(async encoded => {
    const image = new Image();
    image.src = 'data:image/jpeg;base64,' + encoded;
    await image.decode();
    return [image.naturalWidth, image.naturalHeight];
  }, uploads[0].toString('base64'));
  expect(dimensions).toEqual([1200, 1500]);
  await expect(dialog.locator('video')).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => (window as TestCameraWindow).cameraTracks[1].readyState)).toBe('ended');
  await dialog.getByRole('button', { name: '重新拍照' }).click();
  await page.evaluate(() => (window as TestCameraWindow).finishOpeningCamera());
  await expect(shutter).toBeEnabled();
  await dialog.getByRole('button', { name: '关闭拍照录牌' }).click();
  await expect.poll(() => page.evaluate(() => (window as TestCameraWindow).cameraTracks[2].readyState)).toBe('ended');
});

test('denied live camera can use the system camera and uploads its photo', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator.mediaDevices, 'getUserMedia', {
      value: () => Promise.reject(new DOMException('Test permission denial', 'NotAllowedError')),
    });
  });
  await page.goto('/');
  const photo = await testPhoto(page);
  await page.getByRole('button', { name: '拍照录牌', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '拍照录牌' });
  await dialog.getByRole('button', { name: '打开相机' }).click();
  await expect(dialog.getByText('相机权限未开启。', { exact: false })).toBeVisible();
  const chooser = page.waitForEvent('filechooser');
  await dialog.getByRole('button', { name: '使用系统相机', exact: true }).click();
  await (await chooser).setFiles({ name: 'captured.jpg', mimeType: 'image/jpeg', buffer: photo });
  await expect(dialog.getByRole('heading', { name: '核对识别结果' })).toBeFocused();
  await expect(dialog.getByText('17 张 · 0 张待确认')).toBeVisible();
});

test('a page without live camera access opens the system camera directly', async ({ page }) => {
  await page.addInitScript(() => { Object.defineProperty(navigator, 'mediaDevices', { value: undefined }); });
  await page.goto('/');
  await page.getByRole('button', { name: '拍照录牌', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '拍照录牌' });
  const pendingChooser = page.waitForEvent('filechooser');
  await dialog.getByRole('button', { name: '打开相机' }).click();
  const chooser = await pendingChooser;
  expect(await chooser.element().getAttribute('capture')).toBe('environment');
  await expect(dialog.getByText('此页面可使用系统相机，拍完会自动识别。')).toBeVisible();
});
