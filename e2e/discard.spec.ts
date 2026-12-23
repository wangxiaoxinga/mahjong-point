import { expect, test, type Page } from '@playwright/test';
import type { DiscardQuestion } from '../src/discardTraining';

const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: true });
const verdict = (page: Page) => page.getByRole('region', { name: '舍牌对比' });
const ranking = (page: Page) => page.getByRole('region', { name: '舍牌排名' });
const row = (page: Page, tile: string) => ranking(page).locator('summary').filter({
  has: page.getByRole('img', { name: tile, exact: true }),
});
const choose = (page: Page, tile: string) => button(page, new RegExp(`^选择(?:手牌第\\d+张|摸牌)${tile}$`)).first();
const drawnTile = (page: Page) => button(page, /^选择摸牌/);
const question = (page: Page) => page.getByRole('region', { name: '这一巡打哪张？' });
const remoteQuestion: DiscardQuestion = {
  id: 'd0001', fieldWind: 1, seatWind: 3, hand: '123456m123p789s1z', draw: '2z',
  dora: '9m', rivers: ['3m4z', '', '', ''], original: '1z', shanten: 0,
};

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => { Math.random = () => 0; });
});

test('何切从计算器进入，确认后才揭示原谱和牌效，重练不重复计分', async ({ page }) => {
  const requests: string[] = [];
  page.on('request', request => { if (request.url().includes('/api/discard/')) requests.push(request.url()); });
  await page.goto('/');
  await page.getByRole('link', { name: '何切训练' }).click();
  await expect(page).toHaveURL(/#\/discard$/);
  await expect(page.getByRole('heading', { name: '四家可见舍牌' })).toBeVisible();
  await expect(page.getByText('按牌面排序，不代表先后')).toBeVisible();
  await expect(page.getByRole('combobox', { name: '来源' })).toHaveCount(0);
  const badge = question(page).getByText(/^本地题库 · 第 \d+ 题$/);
  const firstId = await badge.innerText();
  const confirm = button(page, '确认舍牌');
  const firstTile = button(page, /^选择手牌第1张/);
  await expect(confirm).toBeDisabled();
  await firstTile.click();
  await expect(firstTile).toHaveAttribute('aria-pressed', 'true');
  await expect(confirm).toBeEnabled();
  await expect(verdict(page)).toHaveCount(0);
  await expect(ranking(page)).toHaveCount(0);
  await expect(page.getByText('原谱舍牌', { exact: true })).toHaveCount(0);
  await firstTile.click();
  await expect(confirm).toBeDisabled();
  await firstTile.click();
  await confirm.click();
  await expect(firstTile).toBeDisabled();
  const original = (await verdict(page).locator('dd').last().getByRole('img').getAttribute('alt'))!;
  await expect(row(page, original)).toContainText('原谱');
  const best = ranking(page).locator('summary').first();
  const details = ranking(page).getByRole('group', { name: /的有效进张$/ });
  await expect(details).toBeVisible();
  await best.click();
  await expect(details).toHaveCount(0);
  await best.click();
  await expect(details).toBeVisible();
  const score = await page.getByText(/^本次最优 [01] \/ 1$/).innerText();
  await button(page, '重新练习').click();
  await expect(confirm).toBeDisabled();
  await expect(verdict(page)).toHaveCount(0);
  await choose(page, original).click();
  await confirm.click();
  await expect(verdict(page)).toContainText('与原谱相同');
  await expect(page.getByText(score)).toBeVisible();
  await button(page, '下一题').click();
  await expect(badge).not.toHaveText(firstId);
  await expect(confirm).toBeDisabled();
  await expect(ranking(page)).toHaveCount(0);
  expect(requests).toEqual([]);
});

test('打后向听筛选保留键盘焦点，切换难度重置题面', async ({ page }) => {
  await page.goto('/#/discard');
  const difficulty = page.getByRole('combobox', { name: '打后向听' });
  for (const [value, label] of [['0', '听牌'], ['1', '1 向听']]) {
    await difficulty.focus();
    await difficulty.selectOption(value);
    await expect(difficulty).toBeFocused();
    await expect(verdict(page)).toHaveCount(0);
    await drawnTile(page).click();
    await button(page, '确认舍牌').click();
    await expect(ranking(page).locator('summary').first()).toContainText(label);
  }
});

test('切换到自由分析后可以继续答题，窄双栏下摸牌与手牌分开', async ({ page }) => {
  await page.setViewportSize({ width: 961, height: 760 });
  await page.goto('/#/discard');
  const drawn = drawnTile(page);
  await expect(drawn).toBeVisible();
  const right = await button(page, /^选择手牌第\d+张/).evaluateAll(buttons =>
    Math.max(...buttons.map(el => el.getBoundingClientRect().right)));
  expect(await drawn.evaluate(el => el.getBoundingClientRect().left)).toBeGreaterThan(right + 8);
  await drawn.press('Enter');
  await page.getByRole('link', { name: '自由分析' }).click();
  await button(page, '载入示例').click();
  await expect(row(page, '3索')).toBeVisible();
  await page.getByRole('link', { name: '牌谱练习' }).click();
  await expect(drawn).toHaveAttribute('aria-pressed', 'true');
  await button(page, '确认舍牌').press('Enter');
  await expect(verdict(page)).toBeVisible();
  await expect(ranking(page).getByRole('group', { name: /的有效进张$/ })).toContainText('一般型');
});

test('收藏错题后可刷新重练，取消收藏持久生效', async ({ page }) => {
  await page.goto('/#/discard');
  await drawnTile(page).click();
  await button(page, '确认舍牌').click();
  const options = ranking(page).locator('summary');
  const best = (await options.first().getByRole('img').getAttribute('alt'))!;
  const worst = (await options.last().getByRole('img').getAttribute('alt'))!;
  await button(page, '重新练习').click();
  await choose(page, worst).click();
  await button(page, '确认舍牌').click();
  await button(page, '收藏错题').click();
  await page.getByRole('link', { name: /我的收藏\s*1/ }).click();
  await expect(page).toHaveURL(/#\/discard\/saved$/);
  await page.reload();
  await expect(page.getByRole('combobox', { name: '重练' })).toBeVisible();
  await expect(button(page, '确认舍牌')).toBeDisabled();
  await choose(page, best).click();
  await button(page, '确认舍牌').click();
  await expect(verdict(page)).toContainText('最优');
  await button(page, '取消收藏').click();
  const empty = page.getByRole('heading', { name: '暂无收藏' });
  await expect(empty).toBeVisible();
  await page.reload();
  await expect(empty).toBeVisible();
  await page.getByRole('link', { name: '开始牌谱练习' }).click();
  await expect(page.getByText('本次最优 0 / 0')).toBeVisible();
});

test('自由分析校验手牌，扣除补充可见牌并在修正后恢复排名', async ({ page }) => {
  await page.goto('/#/discard/free');
  await button(page, '文本导入').click();
  const input = page.getByRole('textbox', { name: '手牌文本' });
  await input.fill('77m68p233305889s');
  await button(page, '导入牌型').click();
  await expect(page.getByRole('alert')).toContainText('当前 13 张');
  await expect(input).toHaveValue('77m68p233305889s');
  await input.fill('77m68p2333058899s');
  await button(page, '导入牌型').click();
  await expect(row(page, '3索')).toContainText('3 种 · 9 枚');
  await page.getByText('补充可见牌').click();
  const visible = page.getByRole('textbox', { name: '牌河和表宝指示牌' });
  await visible.fill('666p');
  await expect(row(page, '3索')).toContainText('2 种 · 6 枚');
  await visible.fill('6666p');
  await expect(page.getByRole('alert')).toContainText('不能超过 4 张');
  await expect(ranking(page)).toHaveCount(0);
  await visible.clear();
  await expect(row(page, '3索')).toContainText('3 种 · 9 枚');
});

test('远程题库只请求一次，筛选、并列最优和收藏重练在本地完成', async ({ page }) => {
  await page.addInitScript(() => {
    Object.assign(window, { MAHJONG_CONFIG: { discard: 'remote' } });
    localStorage.setItem('mahjong-point:discard:saved:v1', JSON.stringify(['d0001']));
  });
  const methods: string[] = [];
  await page.route('**/api/discard/questions', route => {
    methods.push(route.request().method());
    return route.fulfill({ json: [remoteQuestion] });
  });
  await page.goto('/#/discard/free');
  await button(page, '载入示例').click();
  await expect(ranking(page)).toBeVisible();
  expect(methods).toEqual([]);
  await page.getByRole('link', { name: '牌谱练习' }).click();
  await expect(question(page)).toContainText('远程题库');
  await expect(question(page)).not.toContainText('雀魂');
  await expect(page.getByRole('link', { name: /我的收藏\s*0/ })).toBeVisible();
  const difficulty = page.getByRole('combobox', { name: '打后向听' });
  await difficulty.selectOption('3');
  await expect(page.getByRole('alert')).toContainText('没有符合条件');
  await difficulty.selectOption('0');
  await expect(button(page, /换一题/)).toHaveCount(0);
  await button(page, '选择摸牌南').click();
  await button(page, '确认舍牌').click();
  await expect(verdict(page)).toContainText('并列最优');
  await expect(verdict(page)).toContainText('与原谱不同');
  await expect(row(page, '东')).toContainText('原谱');
  await expect(row(page, '南')).toContainText('你选');
  await expect(page.getByText('本次最优 1 / 1')).toBeVisible();
  await expect(button(page, '下一题')).toHaveCount(0);
  await button(page, '收藏本题').click();
  await page.getByRole('link', { name: /我的收藏\s*1/ }).click();
  await expect(page.getByRole('combobox', { name: '重练' })).toHaveValue(remoteQuestion.id);
  await expect(button(page, '确认舍牌')).toBeDisabled();
  expect(methods).toEqual(['GET']);
});

test('远程服务出错、空题库和非法题目可重试，等待时仍能自由分析', async ({ page }) => {
  await page.addInitScript(() => { Object.assign(window, { MAHJONG_CONFIG: { discard: 'remote' } }); });
  let attempts = 0;
  await page.route('**/api/discard/questions', route => {
    attempts++;
    if (attempts === 1) return route.fulfill({ status: 503, json: { error: 'unavailable' } });
    if (attempts === 2) return route.fulfill({ json: [] });
    if (attempts === 3) return route.fulfill({ json: [{ ...remoteQuestion, draw: '8z' }] });
    return route.fulfill({ json: [remoteQuestion] });
  });
  await page.goto('/#/discard');
  const retry = button(page, '重新加载题库');
  const warning = page.getByRole('alert');
  await expect(warning).toContainText('HTTP 503');
  await page.getByRole('link', { name: '自由分析' }).click();
  await expect(warning).toHaveCount(0);
  await button(page, '载入示例').click();
  await expect(ranking(page)).toBeVisible();
  await page.getByRole('link', { name: '牌谱练习' }).click();
  await retry.click();
  await expect(warning).toContainText('暂无题目');
  await retry.click();
  await expect(warning).toContainText('第 1 题格式无效');
  await retry.click();
  await expect(question(page)).toContainText('远程题库');
  await expect(warning).toHaveCount(0);
  expect(attempts).toBe(4);
});

test('320px 小屏可作答、切换自由分析、替换摸牌和撤销', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  await page.goto('/#/discard');
  await drawnTile(page).click();
  await expect.poll(overflow).toBeLessThanOrEqual(0);
  await button(page, '确认舍牌').click();
  await expect(verdict(page)).toBeVisible();
  await expect.poll(overflow).toBeLessThanOrEqual(0);
  await page.getByRole('link', { name: '自由分析' }).click();
  await button(page, '载入示例').click();
  await button(page, '替换摸牌9索').click();
  await button(page, '添加1万').click();
  await expect(button(page, '替换摸牌1万')).toBeVisible();
  await button(page, '撤销上一步').click();
  await expect(button(page, '替换摸牌9索')).toBeVisible();
  await expect(ranking(page)).toBeVisible();
  await expect.poll(overflow).toBeLessThanOrEqual(0);
  await page.reload();
  await expect(button(page, '替换摸牌9索')).toBeVisible();
});
