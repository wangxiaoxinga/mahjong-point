import { test, expect } from '@playwright/test';
import { handExample } from '../src/examples';
import { calculateScore } from '../src/scoring';
import type { PracticeHand } from '../src/practiceReview';

const input = handExample('123456m23488p123s', '1m');
const result = calculateScore(input);

test('default practice draws, grades and reviews a saved hand without any API calls', async ({ page }) => {
  const calls: string[] = [];
  await page.route('**/api/**', route => {
    calls.push(route.request().url());
    return route.abort();
  });
  await page.goto('/#/practice');
  const filter = page.getByRole('combobox', { name: '和牌方式' });
  const situation = page.getByRole('region', { name: '本题局况' });
  const toolbar = page.locator('.practice-toolbar');
  await expect(page.getByText('本地题库', { exact: true })).toBeVisible();
  await expect(situation).toContainText('场风');
  await expect(toolbar).not.toContainText(/牌谱来源|天凤/);
  await expect(page.locator('.practice-question')).not.toContainText(/天凤|凤凰桌|王座间|局次|20\d\d/);
  await expect(page.getByTestId('total-score')).toHaveCount(0);
  await filter.selectOption('tsumo');
  await expect(situation.getByText('自摸', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: '1番', exact: true }).click();
  await page.getByRole('button', { name: '30符', exact: true }).click();
  for (const field of await page.locator('.practice-payment-fields input').all()) await field.fill('0');
  await page.getByRole('button', { name: '提交答案' }).click();
  await expect(page.getByRole('heading', { name: /还差一点/ })).toBeVisible();
  await expect(toolbar).toContainText('本次答对 0 / 1');
  await expect(page.locator('.practice-verdict')).toContainText('本地引擎计算');
  await page.getByRole('button', { name: '收藏错题' }).click();
  await expect(page.getByRole('button', { name: '取消收藏' })).toBeVisible();
  const saved: PracticeHand[] = await page.evaluate(() => JSON.parse(localStorage.getItem('mahjong-point:mistakes:v1')!));
  expect(saved).toHaveLength(1);
  expect(saved[0]).toEqual({ input: saved[0].input, source: { platform: 'local' } });
  expect(saved[0].input.winType).toBe('tsumo');
  const expected = calculateScore(saved[0].input);
  await expect(page.getByTestId('total-score')).toHaveText(expected.totalScore.toLocaleString('zh-CN') + '点');
  await page.getByRole('button', { name: '继续下一题 →' }).click();
  await expect(filter).toHaveValue('tsumo');
  await expect(page.getByRole('combobox', { name: '番数', exact: true })).toHaveValue('');
  await page.reload();
  await page.getByRole('button', { name: '错题本（1）' }).click();
  if (expected.yakumanCount) {
    await page.getByRole('radio', { name: '役满', exact: true }).check();
    await page.getByRole('combobox', { name: '役满倍数' }).selectOption(String(expected.yakumanCount));
  } else {
    await page.getByRole('combobox', { name: '番数', exact: true }).selectOption(String(expected.han));
    await page.getByRole('combobox', { name: '符数', exact: true }).selectOption(String(expected.fu));
  }
  for (const { label, withHonba } of expected.payments) {
    await page.getByLabel(label + '付款', { exact: true }).fill(String(withHonba));
  }
  await page.getByRole('button', { name: '提交答案' }).click();
  await expect(page.getByRole('heading', { name: '回答正确！' })).toBeVisible();
  await page.getByRole('button', { name: '取消收藏' }).click();
  await page.getByRole('button', { name: '返回随机练习' }).click();
  await expect(toolbar).toContainText('本次答对 0 / 0');
  await expect(page.getByRole('button', { name: /错题本/ })).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem('mahjong-point:mistakes:v1'))).toBe('[]');
  expect(calls).toEqual([]);
});

test('local practice supports ron, reveals without grading and can reopen older mistakes on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  await page.addInitScript(hands => localStorage.setItem('mahjong-point:mistakes:v1', JSON.stringify(hands)), [
    { input, source: { platform: 'tenhou', year: 2024, kyoku: 2 } },
    { input, source: { platform: 'majsoul', year: 2025, kyoku: 3 } },
  ]);
  await page.goto('/#/practice');
  const filter = page.getByRole('combobox', { name: '和牌方式' });
  await filter.selectOption('ron');
  await page.getByLabel('放铳者付款', { exact: true }).fill('1000');
  page.once('dialog', dialog => dialog.dismiss());
  await filter.selectOption('tsumo');
  await expect(filter).toHaveValue('ron');
  await expect(page.getByLabel('放铳者付款', { exact: true })).toHaveValue('1000');
  await page.getByRole('button', { name: '先看解析' }).click();
  await expect(page.getByRole('heading', { name: '答案解析' })).toBeVisible();
  await expect(page.locator('.practice-toolbar')).toContainText('本次答对 0 / 0');
  await expect(page.getByRole('table', { name: '答案对照' })).toHaveCount(0);
  await page.getByRole('button', { name: '错题本（2）' }).click();
  await expect(page.getByText('本地错题', { exact: true })).toBeVisible();
  await expect(page.locator('.practice-question')).not.toContainText(/天凤|凤凰桌|王座间|局次|2024|2025/);
  await page.getByRole('button', { name: '先看解析' }).click();
  await expect(page.getByTestId('total-score')).toHaveText('1,000点');
  await page.getByRole('button', { name: '继续下一题 →' }).click();
  await expect(page.getByRole('combobox', { name: '错题重练' })).toHaveValue('1');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

const remoteTest = test.extend({
  page: async ({ page }, use) => {
    await page.addInitScript(() => { Object.assign(window, { MAHJONG_CONFIG: { practice: 'remote' } }); });
    await use(page);
  },
});

remoteTest('mobile navigation and score tools stay consistent without resetting either exercise', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  let draws = 0;
  await page.route('**/api/practice/question?*', route => route.fulfill({ json: {
    id: 'practice-' + (++draws), input, source: { platform: 'majsoul', year: 2024, kyoku: 1 }, expiresInSeconds: 1200,
  } }));
  await page.goto('/');
  const header = page.getByRole('banner');
  const trigger = header.getByRole('button', { name: '算点工具' });
  const dialog = page.getByRole('dialog');
  const linkPositions = () => header.getByRole('link').evaluateAll(links => links.map(link => link.getBoundingClientRect().toJSON()));
  const positions = await linkPositions();
  for (const [route, title] of [['calculator', '点数计算'], ['practice', '算点练习'], ['discard', '何切训练']]) {
    if (route !== 'calculator') await header.getByRole('link', { name: title }).click();
    await expect(header.locator('[aria-current="page"]')).toHaveText(title);
    await expect(header.getByRole('button')).toHaveCount(1);
    expect(await linkPositions()).toEqual(positions);
    if (route === 'practice') await page.getByLabel('放铳者付款', { exact: true }).fill('1000');
    if (route === 'discard') await page.getByRole('button', { name: /^选择摸牌/ }).click();
    const drawsBeforeTools = draws;
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: `artifacts/mobile-${route}-header.png`, clip: { x: 0, y: 0, width: 390, height: 162 } });
    await trigger.click();
    await expect(dialog.getByRole('button', { name: '快速算点' })).toHaveAttribute('aria-pressed', 'true');
    await expect(dialog.getByRole('button', { name: '导入', exact: true })).toHaveCount(route === 'calculator' ? 1 : 0);
    await dialog.getByRole('button', { name: '点数早见表' }).click();
    await expect(dialog.getByRole('table')).toBeVisible();
    await dialog.getByRole('button', { name: '计算规则' }).click();
    if (route !== 'calculator') await dialog.getByLabel('切上满贯').check();
    await page.keyboard.press('Escape');
    await expect(trigger).toBeFocused();
    if (route === 'practice') {
      await expect(page.getByLabel('放铳者付款', { exact: true })).toHaveValue('1000');
      expect(draws).toBe(drawsBeforeTools);
    }
    if (route === 'discard') await expect(page.getByRole('button', { name: /^选择摸牌/ })).toHaveAttribute('aria-pressed', 'true');
  }
  await header.getByRole('link', { name: '返回点数计算器' }).click();
  await trigger.click();
  await dialog.getByRole('button', { name: '计算规则' }).click();
  await expect(dialog.getByLabel('切上满贯')).not.toBeChecked();
});

remoteTest('separate practice page submits, reveals, advances and returns without changing calculator', async ({ page }) => {
  let count = 0;
  let submissions = 0;
  await page.route('**/api/practice/question?*', route => route.fulfill({json: {id: 'question-' + (++count), input, source: {platform: 'majsoul', year: 2024, kyoku: 1}, expiresInSeconds: 1200}}));
  await page.route('**/api/practice/answer', async route => {
    submissions++;
    const body = route.request().postDataJSON();
    expect(body.answer).toMatchObject({kind: 'normal', han: 1, fu: 30, payments: [1000]});
    await route.fulfill({json: {correct: true, revealed: false, checks: [{label: '符数', correct: true}], result}});
  });
  await page.goto('/');
  await page.getByRole('link', {name: '算点练习'}).click();
  await expect(page).toHaveURL(/#\/practice$/);
  await expect(page.getByRole('banner')).toHaveClass('app-header');
  await expect(page.getByRole('heading', {name: '麻雀之数几何', exact: true})).toBeVisible();
  await expect(page.getByText('这手牌，值多少点？', {exact: true})).toHaveCount(0);
  await expect(page.getByText('REAL HANDS · SCORE PRACTICE', {exact: true})).toHaveCount(0);
  await expect(page.getByTestId('practice-hand').getByRole('img')).toHaveCount(13);
  await expect(page.getByRole('region', {name: '额外条件'})).toContainText('无额外特殊条件');
  await expect(page.getByTestId('total-score')).toHaveCount(0);
  await page.getByRole('button', {name: '1番', exact: true}).click();
  await page.getByRole('button', {name: '30符', exact: true}).click();
  await page.getByLabel('放铳者付款', {exact: true}).fill('1000');
  await page.getByRole('button', {name: '提交答案', exact: true}).click();
  await expect(page.getByRole('heading', {name: '回答正确！'})).toBeVisible();
  await expect(page.getByRole('table', {name: '答案对照'})).toContainText('1,000');
  await expect(page.getByLabel('番数', {exact: true})).toHaveCount(0);
  await expect(page.getByTestId('total-score')).toHaveText('1,000点');
  expect(submissions).toBe(1);
  await page.getByRole('button', {name: '继续下一题 →'}).click();
  await expect(page.getByTestId('total-score')).toHaveCount(0);
  await expect(page.getByLabel('番数', {exact: true})).toHaveValue('');
  await expect(page.getByLabel('符数', {exact: true})).toHaveValue('');
  await page.getByRole('link', {name: '返回点数计算器'}).click();
  await expect(page.getByRole('button', {name: '计算点数', exact: true})).toBeVisible();
});

for (const width of [390, 320]) {
  remoteTest(`practice at ${width}px: no overflow and reveal without entering answers`, async ({ page }) => {
    await page.setViewportSize({width, height: 844});
    await page.route('**/api/practice/question?*', route => route.fulfill({json: {id: 'phone', input, source: {platform: 'majsoul', year: 2024, kyoku: 1}, expiresInSeconds: 1200}}));
    await page.route('**/api/practice/answer', route => {
      expect(route.request().postDataJSON().reveal).toBe(true);
      return route.fulfill({json: {correct: null, revealed: true, checks: [], result}});
    });
    await page.goto('/#/practice');
    await expect(page.getByTestId('practice-hand').getByRole('img')).toHaveCount(13);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.getByRole('button', {name: '先看解析'}).click();
    await expect(page.getByRole('heading', {name: '答案解析'})).toBeVisible();
    await expect(page.getByRole('heading', {name: '答案解析'})).toBeInViewport();
    await expect(page.getByLabel('番数', {exact: true})).toHaveCount(0);
    await expect(page.getByRole('table', {name: '答案对照'})).toHaveCount(0);
    await expect(page.getByText('1番 30符 · 引擎计算值，已核对原谱支付')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.screenshot({path: `artifacts/practice-${width}.png`, fullPage: true});
  });
}

const question = { id: 'test-id', input, source: { platform: 'majsoul', year: 2024, kyoku: 1 }, expiresInSeconds: 1200 };

remoteTest('practice requires both picks and keeps the final value of a horizontal drag', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route('**/api/practice/question?*', route => route.fulfill({ json: question }));
  let submissions = 0;
  await page.route('**/api/practice/answer', route => {
    submissions++;
    expect(route.request().postDataJSON().answer).toMatchObject({ kind: 'normal', han: 4, fu: 25, payments: [6400] });
    return route.fulfill({ json: { correct: false, result } });
  });
  await page.goto('/#/practice');
  const han = page.getByRole('combobox', { name: '番数', exact: true });
  const fu = page.getByRole('combobox', { name: '符数', exact: true });
  const submit = page.getByRole('button', { name: '提交答案' });
  await page.getByLabel('放铳者付款', { exact: true }).fill('6400');
  await submit.click();
  await expect(han).toBeFocused();

  const one = page.getByRole('button', { name: '1番', exact: true });
  const four = page.getByRole('button', { name: '4番', exact: true });
  await one.scrollIntoViewIfNeeded();
  const start = (await one.boundingBox())!, end = (await four.boundingBox())!;
  await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2);
  await page.mouse.down();
  await page.mouse.move(end.x + end.width / 2, end.y + end.height / 2, { steps: 8 });
  await page.mouse.up();
  await expect(four).toHaveAttribute('aria-pressed', 'true');
  await expect(one).toHaveAttribute('aria-pressed', 'false');
  await expect(han).toHaveValue('4');
  await submit.click();
  await expect(fu).toBeFocused();
  await page.getByRole('button', { name: '25符', exact: true }).click();
  await expect(fu).toHaveValue('25');
  expect(submissions).toBe(0);
  await submit.click();
  await expect(page.getByRole('table', { name: '答案对照' })).toBeVisible();
  expect(submissions).toBe(1);
});

remoteTest('full lists support uncommon values and keep them when switching to yakuman and back', async ({ page }) => {
  await page.route('**/api/practice/question?*', route => route.fulfill({ json: question }));
  await page.goto('/#/practice');
  const han = page.getByRole('combobox', { name: '番数', exact: true });
  const fu = page.getByRole('combobox', { name: '符数', exact: true });
  await page.getByRole('button', { name: '1番', exact: true }).press('ArrowRight');
  const two = page.getByRole('button', { name: '2番', exact: true });
  await expect(two).toBeFocused();
  await expect(han).toHaveValue('2');
  await han.selectOption('14');
  await expect(two).toHaveAttribute('aria-pressed', 'false');
  await fu.selectOption('120');
  await page.getByRole('radio', { name: '役满', exact: true }).check();
  const multiplier = page.getByRole('combobox', { name: '役满倍数', exact: true });
  await expect(multiplier).toHaveValue('1');
  const twice = page.getByRole('button', { name: '2倍', exact: true });
  await twice.click();
  await expect(twice).toHaveAttribute('aria-pressed', 'true');
  await expect(multiplier).toHaveValue('2');
  await page.getByRole('radio', { name: /普通和牌/ }).check();
  await expect(han).toHaveValue('14');
  await expect(fu).toHaveValue('120');
});

remoteTest.describe('practice touch input', () => {
  remoteTest.use({ hasTouch: true, viewport: { width: 320, height: 740 } });

  remoteTest('a slide previews the value, cancellation restores the pick and release commits it', async ({ page }) => {
    await page.route('**/api/practice/question?*', route => route.fulfill({ json: question }));
    await page.goto('/#/practice');
    const fu = page.getByRole('combobox', { name: '符数', exact: true });
    const first = page.getByRole('button', { name: '20符', exact: true });
    const last = page.getByRole('button', { name: '60符', exact: true });
    await page.getByRole('button', { name: '30符', exact: true }).tap();
    await expect(fu).toHaveValue('30');
    const session = await page.context().newCDPSession(page);
    const from = (await first.boundingBox())!, to = (await last.boundingBox())!;
    const y = from.y + from.height / 2;
    for (const type of ['touchCancel', 'touchEnd'] as const) {
      await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: from.x + from.width / 2, y }] });
      await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: to.x + to.width / 2, y }] });
      await expect(fu).toHaveValue('60');
      await session.send('Input.dispatchTouchEvent', { type, touchPoints: [] });
      await expect(fu).toHaveValue(type === 'touchCancel' ? '30' : '60');
    }
    await expect(last).toHaveAttribute('aria-pressed', 'true');
    await session.detach();
  });
});

remoteTest('wrong answers can be reviewed locally without spending a new question or changing the score', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  let offline = false, submissions = 0;
  await page.route('**/api/practice/question?*', route => offline ? route.abort() : route.fulfill({json: question}));
  await page.route('**/api/practice/answer', route => {
    submissions++;
    return route.fulfill({json: {correct: false, revealed: false, result}});
  });
  await page.goto('/#/practice');
  const fillAnswer = async (fu: string, payment: string) => {
    await page.getByRole('button', {name: '1番', exact: true}).click();
    await page.getByRole('button', {name: `${fu}符`, exact: true}).click();
    await page.getByLabel('放铳者付款', {exact: true}).fill(payment);
    await page.getByRole('button', {name: '提交答案'}).click();
  };
  await fillAnswer('40', '1300');
  await expect(page.getByRole('row', {name: /符数/})).toContainText(/40符.*30符/);
  await expect(page.getByRole('row', {name: /放铳者付款/})).toContainText(/1,300.*1,000/);
  await expect(page.getByRole('heading', {name: /还差一点/})).toBeInViewport();
  await page.getByRole('button', {name: '收藏错题'}).click();
  await expect(page.getByRole('button', {name: '取消收藏'})).toBeVisible();
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('mahjong-point:mistakes:v1') || 'null'));
  expect(saved).toEqual([{ input, source: question.source }]);
  await page.getByRole('button', {name: '重新练习'}).click();
  await expect(page.getByLabel('符数', {exact: true})).toHaveValue('');
  await fillAnswer('30', '1000');
  await expect(page.getByRole('heading', {name: '回答正确！'})).toBeVisible();
  await page.getByRole('button', {name: '返回随机练习'}).click();
  await expect(page.locator('.practice-toolbar')).toContainText('本次答对 0 / 1');
  offline = true;
  await page.reload();
  await expect(page.getByRole('alert')).toContainText('无法连接');
  await page.getByRole('button', {name: '错题本（1）'}).click();
  await page.getByRole('button', {name: '先看解析'}).click();
  await expect(page.getByTestId('total-score')).toHaveText('1,000点');
  await page.getByRole('button', {name: '取消收藏'}).click();
  await expect(page.getByRole('button', {name: '取消收藏'})).toHaveCount(0);
  expect(submissions).toBe(1);
});

remoteTest('source changes require confirmation, recoverable errors retain input, expiration offers a new hand', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  let attempts = 0;
  await page.route('**/api/practice/question?*', route => route.fulfill({json: question}));
  await page.route('**/api/practice/answer', route => route.fulfill(++attempts === 1
    ? {status: 503, json: {error: '服务忙，请重试'}} : {status: 410, json: {error: '题目已过期'}}));
  await page.goto('/#/practice');
  const han = page.getByLabel('番数', {exact: true});
  await page.getByRole('button', {name: '1番', exact: true}).click();
  page.once('dialog', dialog => dialog.dismiss());
  await page.getByLabel('牌谱来源').selectOption('tenhou');
  await expect(page.getByLabel('牌谱来源')).toHaveValue('all');
  await expect(han).toHaveValue('1');
  await page.getByRole('button', {name: '30符', exact: true}).click();
  await page.getByLabel('放铳者付款', {exact: true}).fill('1000');
  const submit = page.getByRole('button', {name: '提交答案'});
  await submit.click();
  const notice = page.getByRole('alert');
  await expect(notice).toContainText('服务忙');
  await expect(notice).toBeInViewport();
  await expect(han).toHaveValue('1');
  await submit.click();
  await expect(notice).toContainText('已过期');
  await expect(notice).toBeInViewport();
  await expect(submit).toHaveCount(0);
  await page.getByRole('button', {name: '重新抽题'}).click();
  await expect(han).toHaveValue('');
  await expect(page.getByRole('heading', {name: '和牌现场'})).toBeFocused();
});

remoteTest('tsumo shows child payment first but submits in server order; failed storage keeps review usable', async ({ page }) => {
  const hand = { ...input, winType: 'tsumo' as const, honba: 1 };
  await page.route('**/api/practice/question?*', route => route.fulfill({json: {...question, input: hand}}));
  await page.route('**/api/practice/answer', route => {
    expect(route.request().postDataJSON().answer.payments).toEqual([800, 400]);
    return route.fulfill({json: { correct: false, result: calculateScore(hand) }});
  });
  await page.goto('/#/practice');
  const fields = page.locator('.practice-payment-fields input');
  await expect(fields.first()).toHaveAccessibleName('每位其他子家付款');
  await page.getByRole('button', {name: '2番', exact: true}).click();
  await page.getByRole('button', {name: '20符', exact: true}).click();
  await fields.first().fill('400');
  await fields.last().fill('800');
  await page.getByRole('button', {name: '提交答案'}).click();
  const row = page.getByRole('row', {name: /每位其他子家付款/});
  await expect(row.getByRole('cell')).toHaveText(['400 ✕', '500']);
  await page.evaluate(() => { Storage.prototype.setItem = () => { throw new Error('restricted'); }; });
  await page.getByRole('button', {name: '收藏错题'}).click();
  await expect(page.getByRole('alert')).toContainText('无法更新错题本');
  await expect(page.getByRole('button', {name: '取消收藏'})).toHaveCount(0);
  await page.getByRole('button', {name: '重新练习'}).click();
  await expect(fields.first()).toHaveValue('');
});

remoteTest('practice copies yakuman without displaying zero han and handles missing clipboard support', async ({ page }) => {
  const kokushi = handExample('119m19p19s1234567z', '1m');
  await page.route('**/api/practice/question?*', route => route.fulfill({json: {...question, input: kokushi}}));
  await page.route('**/api/practice/answer', route => route.fulfill({json: {correct: null, revealed: true, result: calculateScore(kokushi)}}));
  await page.goto('/#/practice');
  await page.getByRole('button', {name: '先看解析'}).click();
  await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', {configurable: true, value: {
    writeText: async (value: string) => { document.body.dataset.copy = value; },
  }}));
  const copy = page.getByRole('button', {name: '复制计算结果'});
  await copy.click();
  await expect(page.getByText('计算结果已复制。')).toBeVisible();
  const text = await page.locator('body').getAttribute('data-copy');
  expect(text).toContain('2倍役满');
  expect(text).not.toMatch(/0番\s*0符/);
  await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', {value: undefined}));
  await copy.click();
  await expect(page.getByText(/无法访问剪贴板/)).toBeVisible();
});

remoteTest('unavailable question service gives a retry path rather than exposing fake questions', async ({ page }) => {
  let unavailable = true;
  await page.route('**/api/practice/question?*', route => unavailable
    ? route.fulfill({status: 503, json: {error: '练习题库不可用'}})
    : route.fulfill({json: {id: 'recovered', input, source: {platform: 'majsoul', year: 2024, kyoku: 1}, expiresInSeconds: 1200}}));
  await page.goto('/#/practice');
  await expect(page.getByRole('alert')).toContainText('练习题库不可用');
  unavailable = false;
  await page.getByRole('button', {name: '重新连接'}).click();
  await expect(page.getByTestId('practice-hand').getByRole('img')).toHaveCount(13);
});

for (const width of [1360, 390, 320]) {
  remoteTest(`practice conditions at ${width}px: prominent situation and special conditions appear before hand`, async ({ page }) => {
    const conditionalInput = structuredClone(input);
    conditionalInput.winType = 'tsumo';
    conditionalInput.seatWind = width === 320 ? 1 : 2;
    conditionalInput.honba = 2;
    conditionalInput.riichiSticks = 3;
    conditionalInput.conditions.riichi = 2;
    conditionalInput.conditions.ippatsu = true;
    await page.setViewportSize({width, height: 1000});
    await page.route('**/api/practice/question?*', route => route.fulfill({json: {id: 'conditions', input: conditionalInput, source: {platform: 'majsoul', year: 2024, kyoku: 2}, expiresInSeconds: 1200}}));
    await page.goto('/#/practice');
    const situation = page.getByRole('region', {name: '本题局况'});
    await expect(situation.getByText('东二局', {exact: true})).toBeVisible();
    await expect(situation.getByText(width === 320 ? '东风' : '南风', {exact: true})).toBeVisible();
    await expect(situation.getByText(width === 320 ? '亲家' : '子家', {exact: true})).toBeVisible();
    await expect(situation.getByText('自摸', {exact: true})).toBeVisible();
    await expect(situation).toContainText('2 本场');
    await expect(situation).toContainText('3,000 点');
    const conditions = page.getByRole('region', {name: '额外条件'});
    await expect(conditions.getByText('两立直', {exact: true})).toBeVisible();
    await expect(conditions.getByText('一发', {exact: true})).toBeVisible();
    const typography = await page.evaluate(() => ({
      values: [...document.querySelectorAll('.practice-situation dd, .practice-condition-list li')].map(element => getComputedStyle(element).fontSize),
      labels: [...document.querySelectorAll('.practice-situation dt, .practice-seat-role, #practice-conditions-title')].map(element => getComputedStyle(element).fontSize),
    }));
    expect(new Set(typography.values)).toEqual(new Set(['14px']));
    expect(new Set(typography.labels)).toEqual(new Set(['12px']));
    const conditionsBounds = await conditions.boundingBox();
    const situationBounds = await situation.boundingBox();
    expect(situationBounds!.height).toBeLessThan(140);
    expect(conditionsBounds!.height).toBeLessThan(50);
    const handBounds = await page.getByTestId('practice-hand').boundingBox();
    expect(conditionsBounds!.y + conditionsBounds!.height).toBeLessThan(handBounds!.y);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.screenshot({path: `artifacts/practice-conditions-${width}.png`, fullPage: true});
  });
}
