import { test, expect, type Page } from '@playwright/test';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

test.beforeEach(async ({ page }) => { await page.goto('/'); });

const pinfuHand = '123456m23488p123s';
const pinfuReady = '23456m23488p123s';

function waitChoice(page: Page, tile: string) {
  return page.locator('.analysis-card').getByRole('button', { name: `用${tile}作为和牌`, exact: true });
}

async function importHand(page: Page, notation: string, winningTile: string) {
  await page.getByRole('button', { name: '算点工具', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: '导入', exact: true }).click();
  await page.getByLabel('暗手 / 完整牌型').fill(notation);
  await page.getByLabel('和牌（可选）').fill(winningTile);
  await page.getByRole('button', { name: '导入牌型', exact: true }).click();
}

test('desktop: calculates a valid hand and marks old results stale', async ({ page }) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  await page.setViewportSize({ width: 1440, height: 1000 });
  await importHand(page, pinfuHand, '1m');
  await page.getByRole('button', { name: '计算点数', exact: true }).click();
  await expect(page.getByTestId('total-score')).toHaveText('1,000点');
  await expect(page.getByTestId('total-income')).toHaveText('1,000 点');
  await page.getByRole('button', { name: '自风东', exact: true }).click();
  await expect(page.getByText('输入已变化，以下为上次计算结果。')).toBeVisible();
  await expect(page.getByTestId('total-score')).toHaveText('1,000点');
  await page.getByRole('button', { name: '重新计算点数', exact: true }).click();
  await expect(page.getByTestId('total-score')).toHaveText('1,500点');
  await page.screenshot({ path: 'artifacts/desktop.png', fullPage: true });
  expect(errors).toEqual([]);
});

for (const device of [{ name: 'phone', width: 390, height: 844 }, { name: 'small-phone', width: 320, height: 740 }, { name: 'tablet', width: 820, height: 1180 }]) {
  test(`${device.name}: no horizontal overflow and working calculation`, async ({ page }) => {
    await page.setViewportSize({ width: device.width, height: device.height });
    await page.getByRole('button', { name: '副露', exact: true }).click();
    await page.getByRole('button', { name: '碰', exact: true }).click();
    await page.getByRole('button', { name: '添加白', exact: true }).click();
    await importHand(page, '22234m567p789s', '2m');
    await page.getByRole('button', { name: '计算点数', exact: true }).click();
    await expect(page.getByTestId('total-score')).toHaveText('1,000点');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.screenshot({ path: `artifacts/${device.name}.png`, fullPage: true });
    await page.getByRole('button', { name: '算点工具', exact: true }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    expect(await page.getByRole('dialog').evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
    await page.keyboard.press('Escape'); await expect(page.getByRole('dialog')).not.toBeVisible();
  });
}

test('imports notation with an explicit winning tile and restores history', async ({ page }) => {
  await importHand(page, pinfuHand, '1m');
  await expect(waitChoice(page, '1万')).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: '计算点数', exact: true }).click();
  await expect(page.getByTestId('total-score')).toHaveText('1,000点');
  await page.getByRole('button', { name: '清空牌型', exact: true }).click();
  await expect(page.getByText('输入已变化，以下为上次计算结果。')).toBeVisible();
  await page.getByRole('button', { name: '恢复1番30符历史', exact: true }).click();
  await expect(waitChoice(page, '1万')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByText('输入已变化，以下为上次计算结果。')).not.toBeVisible();
  await expect(page.getByTestId('total-score')).toHaveText('1,000点');
  await page.reload();
  await expect(waitChoice(page, '1万')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('button', { name: '恢复1番30符历史', exact: true })).toBeVisible();
});

test('mobile home keeps tools beside the title and both training links on a separate row', async ({ page }) => {
  const tools = page.getByRole('button', { name: '算点工具' });
  const modes = page.getByRole('navigation', { name: '算点与训练' });
  for (const width of [320, 390, 430]) {
    await page.setViewportSize({ width, height: 844 });
    await expect(modes.getByText('点数计算')).toHaveAttribute('aria-current', 'page');
    await expect(modes.getByText('何切训练')).toBeVisible();
    const toolbar = await tools.boundingBox();
    const practice = await modes.getByRole('link', { name: '算点练习' }).boundingBox();
    const discard = await modes.getByRole('link', { name: '何切训练' }).boundingBox();
    expect(practice!.y).toBeGreaterThanOrEqual(toolbar!.y + toolbar!.height);
    expect(discard!.y).toBe(practice!.y);
    expect(discard!.width).toBeGreaterThanOrEqual(96);
    expect(practice!.height).toBeGreaterThanOrEqual(40);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  }
  await tools.click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await modes.getByRole('link', { name: '何切训练' }).click();
  await expect(page).toHaveURL(/#\/discard$/);
  await page.getByRole('link', { name: '返回点数计算器' }).click();
  await expect(modes).toBeVisible();
});

test('desktop and mobile palettes fit the first screen without covered buttons', async ({ page }) => {
  for (const [width, height] of [[320, 740], [390, 844], [820, 1180], [1024, 768], [1366, 768], [1440, 900], [1920, 1080]]) {
    await page.setViewportSize({ width, height });
    const covered = await page.locator('.tile-palette button').evaluateAll(buttons => buttons.filter(button => {
      const rect = button.getBoundingClientRect();
      const top = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
      return rect.bottom > innerHeight || !button.contains(top);
    }).map(b => b.getAttribute('aria-label')));
    expect(covered, `viewport ${width}`).toEqual([]);
  }
});

test('manual entry switches to waits after the last tile, including after undo and reload', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator('.winning-slot')).toHaveCount(0);
  await expect(page.getByRole('button', { name: '和牌', exact: true })).toHaveCount(0);
  for (const [suit, numbers] of [['万', '23456'], ['筒', '23488'], ['索', '123']]) {
    for (const n of numbers) await page.getByRole('button', { name: '添加' + n + suit, exact: true }).click();
  }
  const win = waitChoice(page, '1万');
  await expect(page.locator('.tile-palette')).toBeHidden();
  await expect(page.locator('.concealed-tiles')).toBeInViewport({ ratio: 1 });
  await expect(win).toBeInViewport({ ratio: 1 });
  await expect(win).toHaveAttribute('aria-pressed', 'false');
  await page.getByRole('button', { name: '撤销上一步' }).click();
  await expect(page.getByRole('button', { name: '暗手 12 / 13' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.analysis-card')).toBeHidden();
  await page.getByRole('button', { name: '添加3索', exact: true }).click();
  await expect(page.locator('.concealed-tiles img')).toHaveCount(13);
  await expect(win).toBeVisible();
  await page.reload();
  await expect(page.locator('.tile-palette')).toBeHidden();
  await expect(win).toHaveAttribute('aria-pressed', 'false');
  await win.click();
  await expect(win).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('button', { name: '交换和牌' })).toHaveCount(0);
  await expect(page.locator('.winning-slot')).toHaveCount(0);
  await page.getByRole('button', { name: /移除暗手第\d+张3索/ }).click();
  await expect(page.locator('.analysis-card')).toBeHidden();
  await page.getByRole('button', { name: '添加3索', exact: true }).click();
  await expect(win).toHaveAttribute('aria-pressed', 'false');
});

test('missing hand feedback is visible and ura points to the missing dora', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  await page.getByRole('button', { name: '计算点数', exact: true }).click();
  await expect(page.getByRole('alert')).toBeInViewport();
  await page.getByRole('button', { name: '补录暗手' }).click();
  await expect(page.locator('.concealed-tiles')).toBeInViewport();
  await page.getByRole('button', { name: '立直', exact: true }).click();
  const ura = page.getByRole('button', { name: '选择里宝指示牌' });
  await ura.click();
  await expect(page.locator('.palette-status')).toHaveText('请选择表宝指示牌');
  await page.getByRole('button', { name: '添加白' }).click();
  await ura.click();
  await page.getByRole('button', { name: '添加东' }).click();
  await expect(page.getByRole('button', { name: '移除里宝指示牌东' })).toBeVisible();
  for (let i = 0; i < 3; i++) await page.getByRole('button', { name: '撤销上一步' }).click();
  await expect(ura).toBeDisabled();
  await expect(page.getByRole('button', { name: '添加东' })).toBeEnabled();
});

test('waits distinguish regular and red fives, undo a change and toggle the selected tile off', async ({ page }) => {
  await importHand(page, '34m123456p22789s', '');
  const ordinary = waitChoice(page, '5万');
  const red = waitChoice(page, '赤5万');
  await ordinary.click();
  await expect(ordinary).toHaveAttribute('aria-pressed', 'true');
  await expect(red).toHaveAttribute('aria-pressed', 'false');
  await red.click();
  await expect(red).toHaveAttribute('aria-pressed', 'true');
  await expect(ordinary).toHaveAttribute('aria-pressed', 'false');
  const calculate = page.getByRole('button', { name: /^(重新)?计算点数$/ });
  await calculate.click();
  await expect(page.getByTestId('total-score')).toHaveText('2,000点');
  await page.getByRole('button', { name: '撤销上一步' }).click();
  await expect(ordinary).toHaveAttribute('aria-pressed', 'true');
  await expect(red).toHaveAttribute('aria-pressed', 'false');
  await calculate.click();
  await expect(page.getByTestId('total-score')).toHaveText('1,000点');
  await ordinary.click();
  await expect(ordinary).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('.concealed-tiles img')).toHaveCount(13);
  await expect(page.locator('.tile-palette')).toBeHidden();
});

test('a full hand short of tenpai shows effective tiles without offering a winning tile', async ({ page }) => {
  await importHand(page, '147m258p369s1234z', '');
  const analysis = page.locator('.analysis-card');
  await expect(analysis).toContainText('有效进张');
  await expect(analysis.locator('.effective-tiles img').first()).toBeVisible();
  await expect(page.getByRole('button', { name: /作为和牌$/ })).toHaveCount(0);
  await expect(page.locator('.tile-palette')).toBeHidden();
  await page.getByRole('button', { name: '计算点数', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('根据有效进张调整暗手');
  await page.getByRole('button', { name: '调整牌型' }).click();
  await expect(page.locator('.concealed-tiles')).toBeInViewport();
});

test('an exhausted single wait is disabled until an indicator is removed', async ({ page }) => {
  await importHand(page, '123456m123789p1z', '');
  const east = waitChoice(page, '东');
  await page.getByRole('button', { name: '选择表宝指示牌' }).click();
  for (let i = 0; i < 3; i++) await page.getByRole('button', { name: '添加东', exact: true }).click();
  await page.getByRole('button', { name: '完成', exact: true }).click();
  await expect(east).toBeDisabled();
  await expect(page.locator('.analysis-main')).toContainText('无剩余和牌');
  await page.getByRole('button', { name: '移除表宝指示牌东' }).first().click();
  await east.click();
  await expect(east).toHaveText('已选');
  await east.click();
  await expect(east).toHaveText('1枚');
});

test('invalid imported and legacy wins cannot bypass wait selection', async ({ page }) => {
  await importHand(page, pinfuReady, '1z');
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('alert')).toContainText('不在听牌中');
  await expect(dialog.getByLabel('暗手 / 完整牌型')).toHaveValue(pinfuReady);
  await dialog.getByLabel('和牌（可选）').fill('');
  await dialog.getByRole('button', { name: '导入牌型' }).click();
  await page.evaluate(() => {
    const key = 'mahjong-point:draft:v2';
    const draft = JSON.parse(localStorage.getItem(key)!);
    localStorage.setItem(key, JSON.stringify({ ...draft, winningTile: { suit: 'z', value: 1 } }));
  });
  await page.reload();
  await expect(page.locator('.concealed-tiles img')).toHaveCount(13);
  await expect(page.locator('.analysis-card [aria-pressed="true"]')).toHaveCount(0);
  await page.getByRole('button', { name: '计算点数', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('请在听牌区选择');
  await page.getByRole('button', { name: '前往听牌区' }).click();
  await expect(waitChoice(page, '1万')).toBeFocused();
});

test('keyboard entry moves focus to waits without automatically choosing one', async ({ page }) => {
  await importHand(page, pinfuReady, '');
  await page.getByRole('button', { name: /移除暗手第\d+张3索/ }).click();
  const last = page.getByRole('button', { name: '添加3索', exact: true });
  await last.focus();
  await page.keyboard.press('Enter');
  const wait = waitChoice(page, '1万');
  await expect(wait).toBeFocused();
  await expect(wait).toHaveAttribute('aria-pressed', 'false');
  await page.keyboard.press('Enter');
  await expect(wait).toHaveAttribute('aria-pressed', 'true');
});

test('keyboard navigation skips placeholder and unavailable tiles', async ({ page }) => {
  await expect(page.locator('.concealed-tiles .tile-placeholder:not([tabindex="-1"])')).toHaveCount(0);
  await expect(page.locator('.tile-palette [tabindex="0"]')).toHaveCount(1);
  const first = page.getByRole('button', { name: '添加1万', exact: true });
  await first.focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('button', { name: '添加2筒', exact: true })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('.concealed-tiles img[alt="2筒"]')).toHaveCount(1);
  for (let i = 0; i < 3; i++) await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: '添加3筒', exact: true })).toBeFocused();
  await page.getByRole('button', { name: '添加1筒', exact: true }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('button', { name: '添加3筒', exact: true })).toBeFocused();
});

test('repeat scores and backup imports do not crowd out older history', async ({ page }) => {
  await importHand(page, pinfuHand, '1m');
  const calculate = page.getByRole('button', { name: /计算点数$/ });
  await calculate.click();
  await calculate.click();
  const entries = page.locator('.history-entry');
  await expect(entries).toHaveCount(1);
  for (let i = 0; i < 3; i++) {
    await page.getByRole('button', { name: '增加本场' }).click();
    await calculate.click();
  }
  await expect(entries).toHaveCount(3);
  await page.getByRole('button', { name: '查看全部 4 条' }).click();
  await expect(entries).toHaveCount(4);
  const downloaded = page.waitForEvent('download');
  await page.getByRole('button', { name: '导出', exact: true }).click();
  await page.getByLabel('导入历史备份').setInputFiles((await (await downloaded).path())!);
  await expect(page.getByText(/已新增 0 条记录/)).toBeVisible();
  await expect(entries).toHaveCount(4);
  await entries.last().click();
  await expect(page.locator('.score-hero')).toBeInViewport();
  await expect(page.getByLabel('本场数')).toHaveValue('0');
});

test('keeps double riichi exclusive and enables ura only after riichi', async ({ page }) => {
  await importHand(page, pinfuHand, '1m');
  const ura = page.getByRole('button', { name: '选择里宝指示牌', exact: true });
  await expect(ura).toBeDisabled();
  await page.getByRole('button', { name: '两立直', exact: true }).click();
  await expect(ura).toBeEnabled();
  await page.getByRole('button', { name: '计算点数', exact: true }).click();
  await expect(page.getByTestId('total-score')).toHaveText('3,900点');
  const yaku = page.locator('.yaku-list');
  await expect(yaku.getByText('两立直', { exact: true })).toBeVisible();
  await expect(yaku.getByText('立直', { exact: true })).not.toBeVisible();
});

test('robbed kan voids the kan, so ippatsu stays selectable', async ({ page }) => {
  await page.getByRole('button', { name: '算点工具', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: '导入', exact: true }).click();
  await page.getByLabel('暗手 / 完整牌型').fill('123456m23488p123s');
  await page.getByLabel('和牌（可选）').fill('1m');
  await page.getByRole('button', { name: '导入牌型', exact: true }).click();
  await page.getByRole('button', { name: '立直', exact: true }).click();
  await page.getByRole('checkbox', { name: '抢杠', exact: true }).check();
  const ippatsu = page.getByRole('checkbox', { name: '一发', exact: true });
  await expect(ippatsu).toBeEnabled();
  await ippatsu.check();
  await page.getByRole('button', { name: '计算点数', exact: true }).click();
  await expect(page.getByTestId('total-score')).toHaveText('7,700点');
  const yaku = page.locator('.yaku-list');
  await expect(yaku.getByText('一发', { exact: true })).toBeVisible();
  await expect(yaku.getByText('抢杠', { exact: true })).toBeVisible();
});

test('declared ankan leaves ten pre-win hand slots and preserves menzen', async ({ page }) => {
  await page.getByRole('button', { name: '副露', exact: true }).click();
  await page.getByRole('button', { name: '暗杠', exact: true }).click();
  await page.getByRole('button', { name: '添加白', exact: true }).click();
  await expect(page.getByText('门前清', { exact: true }).first()).toBeVisible();
  await importHand(page, '22234m567p789s', '2m');
  await page.getByRole('button', { name: '计算点数', exact: true }).click();
  await expect(page.getByTestId('total-score')).toHaveText('2,300点');
  await expect(page.locator('.score-class')).toHaveText('1 番 / 70 符');
});

test('converts a complete hand meld without discarding unrelated tiles', async ({ page }) => {
  await importHand(page, '123406m23488p123s', '1m');
  await page.getByRole('button', { name: '副露', exact: true }).click();
  await page.getByRole('button', { name: '添加4万', exact: true }).click();
  await expect(page.getByRole('button', { name: '移除第1组吃', exact: true })).toBeVisible();
  await expect(page.locator('.meld-tiles').getByRole('img', { name: '赤5万' })).toHaveCount(1);
  expect(await page.locator('.concealed-tiles .mahjong-tile').count()).toBe(10);
  await expect(waitChoice(page, '1万')).toHaveAttribute('aria-pressed', 'true');
});

test('marking a pon in a completed hand changes four concealed triplets to toitoi', async ({ page }) => {
  await importHand(page, '111m222p333777s44z', '3s');
  await page.getByRole('button', { name: '自摸', exact: true }).click();
  const calculate = page.getByRole('button', { name: '计算点数' });
  const yaku = page.locator('.yaku-list');
  await calculate.click();
  await expect(yaku.getByText('四暗刻', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: '副露', exact: true }).click();
  await page.getByRole('button', { name: '碰', exact: true }).click();
  await expect(page.getByRole('button', { name: /将暗手第\d+张3索标记为碰/ }).first()).toBeDisabled();
  await page.getByRole('button', { name: '将暗手第1张1万标记为碰' }).click();
  await expect(page.getByRole('button', { name: '暗手 10 / 10' })).toBeVisible();
  await expect(waitChoice(page, '3索')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('button', { name: '立直', exact: true })).toBeDisabled();
  await calculate.click();
  await expect(yaku).toContainText('对对和');
  await expect(yaku).toContainText('三暗刻');
  await expect(yaku).not.toContainText('四暗刻');
  await expect(page.getByTestId('total-score')).toHaveText('8,000点');

  await page.getByRole('button', { name: '撤销上一步' }).click();
  await calculate.click();
  await expect(yaku.getByText('四暗刻', { exact: true })).toBeVisible();
});

test('marks a kan from a partially entered triplet and retains the open or closed status', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  const five = page.getByRole('button', { name: '添加5筒', exact: true });
  for (let i = 0; i < 3; i++) await five.click();
  await page.getByRole('button', { name: '添加东', exact: true }).click();
  await page.getByRole('button', { name: '副露', exact: true }).click();
  await page.getByRole('button', { name: '明杠', exact: true }).click();
  await page.getByRole('button', { name: '将暗手第2张5筒标记为明杠' }).click();
  await expect(page.getByText('已副露', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: '暗手 1 / 10' })).toBeVisible();
  await expect(page.locator('.meld-tiles img')).toHaveCount(4);
  await expect(page.locator('.meld-tiles').getByRole('img', { name: '赤5筒' })).toHaveCount(1);
  await expect(page.locator('.concealed-tiles').getByRole('img', { name: '东' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  await page.getByRole('button', { name: '撤销上一步' }).click();
  await page.getByRole('button', { name: '暗杠', exact: true }).click();
  await page.getByRole('button', { name: '将暗手第2张5筒标记为暗杠' }).click();
  await page.reload();
  await expect(page.getByText('门前清', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: '移除第1组暗杠' })).toBeVisible();
  await expect(page.getByRole('button', { name: '立直', exact: true })).toBeEnabled();
});

test('chooses which sequence to complete from two tiles and preserves the selected red five', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  for (const name of ['添加4万', '添加赤5万', '添加东', '副露']) {
    await page.getByRole('button', { name, exact: true }).click();
  }
  const selected = page.getByRole('button', { name: '将暗手第2张赤5万标记为吃' });
  const options = page.getByRole('group', { name: '选择顺子' });
  await selected.click();
  await expect(options.getByRole('button', { name: '456万' })).toBeVisible();
  await options.getByRole('button', { name: '取消' }).click();
  await expect(page.locator('.meld-chip')).toHaveCount(0);
  await selected.click();
  await options.getByRole('button', { name: '345万' }).click();
  await expect(page.locator('.meld-tiles img')).toHaveCount(3);
  for (const name of ['3万', '4万', '赤5万']) {
    await expect(page.locator('.meld-tiles').getByRole('img', { name, exact: true })).toBeVisible();
  }
  await expect(page.getByRole('button', { name: '暗手 1 / 10' })).toBeVisible();
  await expect(page.locator('.concealed-tiles').getByRole('img', { name: '东' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.getByRole('button', { name: '撤销上一步' }).click();
  await expect(page.getByRole('button', { name: '暗手 3 / 13' })).toBeVisible();
});

test('upgrades a pon in place, scores the kan and restores both versions from history', async ({ page }) => {
  for (const name of ['添加白', '添加白', '副露', '碰', '将暗手第1张白标记为碰']) {
    await page.getByRole('button', { name, exact: true }).click();
  }
  await importHand(page, '22234m567p789s', '2m');
  const calculate = page.getByRole('button', { name: /^(重新)?计算点数$/ });
  const upgrade = page.getByRole('button', { name: '将第1组碰加杠' });
  await calculate.click();
  await expect(page.getByTestId('total-score')).toHaveText('1,000点');
  await page.getByRole('button', { name: '选择表宝指示牌' }).click();
  await page.getByRole('button', { name: '添加白', exact: true }).click();
  await expect(upgrade).toBeDisabled();
  await page.getByRole('button', { name: '撤销上一步' }).click();
  await upgrade.click();
  await expect(page.getByRole('button', { name: '暗手 10 / 10' })).toBeVisible();
  await expect(page.getByRole('button', { name: '移除第1组明杠' })).toBeVisible();
  await calculate.click();
  await expect(page.getByTestId('total-score')).toHaveText('1,300点');
  await page.reload();
  const pon = page.getByRole('button', { name: '恢复1番30符历史' });
  const kan = page.getByRole('button', { name: '恢复1番40符历史' });
  await expect(pon.locator('.history-meld img')).toHaveCount(3);
  await expect(kan.locator('.history-meld img')).toHaveCount(4);
  await pon.click();
  await expect(upgrade).toBeEnabled();
  await expect(page.getByTestId('total-score')).toHaveText('1,000点');
  await kan.click();
  await expect(page.locator('.meld-tiles img')).toHaveCount(4);
  await expect(page.getByTestId('total-score')).toHaveText('1,300点');
});

test('prevents a single wait from being scored as pinfu', async ({ page }) => {
  await importHand(page, pinfuHand, '1m');
  await page.getByRole('button', { name: /移除暗手第\d+张8筒/ }).first().click();
  await page.getByRole('button', { name: '添加1万', exact: true }).click();
  await waitChoice(page, '8筒').click();
  await page.getByRole('button', { name: '计算点数', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('无役');
});

test('calculates and round-trips history on a non-secure HTTP page', async ({ page }) => {
  const url = 'http://mahjong-point.test/';
  await page.route(url, route => route.fulfill({ path: resolve('dist/index.html'), contentType: 'text/html; charset=utf-8' }));
  await page.goto(url);
  expect(await page.evaluate(() => ({ secure: isSecureContext, randomUUID: typeof crypto.randomUUID })))
    .toEqual({ secure: false, randomUUID: 'undefined' });

  await importHand(page, pinfuHand, '1m');
  await page.getByRole('button', { name: '计算点数', exact: true }).click();
  await expect(page.getByTestId('total-score')).toHaveText('1,000点');
  await expect(page.getByRole('alert')).toHaveCount(0);
  const historyEntry = page.getByRole('button', { name: '恢复1番30符历史', exact: true });
  await expect(historyEntry).toBeVisible();
  const downloaded = page.waitForEvent('download');
  await page.getByRole('button', { name: '导出', exact: true }).click();
  const download = await downloaded, path = await download.path();
  expect(download.suggestedFilename()).toMatch(/^mahjong-history/);
  page.once('dialog', dialog => dialog.dismiss());
  await page.getByRole('button', { name: '清空记录', exact: true }).click();
  await expect(historyEntry).toBeVisible();
  page.once('dialog', dialog => dialog.accept());
  await page.getByRole('button', { name: '清空记录', exact: true }).click();
  await expect(historyEntry).toHaveCount(0);
  await page.locator('input[type=file]').setInputFiles(path!);
  await expect(historyEntry).toBeVisible();
});

test('shows rules, quick score and accurate generated point tables', async ({ page }) => {
  await page.getByRole('button', { name: '算点工具', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: '快速算点', exact: true }).click();
  await expect(page.locator('.quick-result strong')).toHaveText('1,000 点');
  await page.getByRole('dialog').getByRole('button', { name: '点数早见表', exact: true }).click();
  await expect(page.locator('.score-table tbody tr').nth(2)).toContainText('1,000');
  await page.getByRole('dialog').getByRole('button', { name: '计算规则', exact: true }).click();
  await page.getByLabel('切上满贯', { exact: false }).check();
  await page.keyboard.press('Escape');
  await importHand(page, '119m19p19s1234567z', '1m');
  await page.getByRole('button', { name: '计算点数', exact: true }).click();
  await expect(page.getByTestId('total-score')).toHaveText('64,000点');
});

test('portable production HTML runs directly without a server', async ({ page }) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  await page.goto(pathToFileURL(resolve('dist/index.html')).href);
  for (const name of ['副露', '碰', '添加白']) {
    await page.getByRole('button', { name, exact: true }).click();
  }
  await importHand(page, '22234m567p789s', '2m');
  const calculate = page.getByRole('button', { name: /^(重新)?计算点数$/ });
  await calculate.click();
  await expect(page.getByTestId('total-score')).toHaveText('1,000点');
  await page.getByRole('button', { name: '将第1组碰加杠' }).click();
  await calculate.click();
  await expect(page.getByTestId('total-score')).toHaveText('1,300点');
  expect(errors).toEqual([]);
});

test('quick score shows the fu reference and keeps the chosen han and fu across rule changes', async ({ page }) => {
  await page.getByRole('button', { name: '算点工具', exact: true }).click();
  const dialog = page.getByRole('dialog');
  const reference = dialog.getByRole('region', { name: '符数计算速查' });
  await expect(reference).toBeVisible();
  await expect(reference.getByRole('table').getByRole('cell')).toHaveText(['2', '4', '8', '16', '4', '8', '16', '32']);
  await expect(reference).toContainText('七对子');
  await expect(reference).toContainText('平和自摸');
  await expect(reference).toContainText(/连风雀头\s*\+4/);
  await expect(reference).toContainText('20 + 10 + 4 + 2 = 36 → 40 符');
  await dialog.getByRole('button', { name: '自摸', exact: true }).click();
  await expect(reference).toContainText('20 + 2 + 4 + 2 = 28 → 30 符');
  await dialog.getByRole('button', { name: '荣和', exact: true }).click();
  const han = dialog.getByRole('combobox', { name: '番数' });
  const fu = dialog.getByRole('combobox', { name: '符数' });
  await han.selectOption('2');
  await fu.selectOption('40');
  await dialog.getByRole('button', { name: '计算规则' }).click();
  await dialog.getByLabel('连风雀头符数').selectOption('2');
  await dialog.getByRole('button', { name: '快速算点' }).click();
  await expect(reference).toContainText(/连风雀头\s*\+2/);
  await expect(han).toHaveValue('2');
  await expect(fu).toHaveValue('40');
  await expect(dialog.locator('.quick-result strong')).toHaveText('2,600 点');
});

test('fu reference and its table fit the smallest phone without horizontal scrolling', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  await page.getByRole('button', { name: '算点工具', exact: true }).click();
  const dialog = page.getByRole('dialog');
  const reference = dialog.getByRole('region', { name: '符数计算速查' });
  const table = reference.getByRole('table');
  await expect(table).toBeVisible();
  for (const section of [dialog, reference, table]) {
    expect(await section.evaluate(el => el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().right <= innerWidth)).toBe(true);
  }
  await reference.getByText('示例', { exact: true }).scrollIntoViewIfNeeded();
  await expect(dialog.getByRole('button', { name: '关闭工具' })).toBeInViewport();
});
