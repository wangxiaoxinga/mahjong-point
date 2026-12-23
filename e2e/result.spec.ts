import { expect, test, type Page } from '@playwright/test';

async function inputHand(page: Page, tiles: string, win = '') {
  await page.goto('/');
  await page.getByRole('button', { name: '文本导入' }).click();
  await page.getByLabel('暗手 / 完整牌型').fill(tiles);
  await page.getByLabel('和牌（可选）').fill(win);
  await page.getByRole('button', { name: '导入牌型' }).click();
}

test('selecting a wait shows per-player tsumo amounts, sticks and the editable result', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await inputHand(page, '23456m23488p123s');
  const wait = page.getByRole('button', { name: '用1万作为和牌' });
  await wait.click();
  await expect(wait).toHaveAttribute('aria-pressed', 'true');
  for (const name of ['自摸', '立直', '增加本场', '增加供托', '计算点数']) {
    await page.getByRole('button', { name, exact: true }).click();
  }
  await expect(page.locator('.payment-row dt')).toHaveText(['子家各付（2人）', '亲家付']);
  await expect(page.locator('.score-number')).toHaveText(['800点', '1,400点']);
  await expect(page.getByTestId('total-score')).toHaveText('2,700点');
  await expect(page.getByTestId('total-income')).toHaveText('4,000 点');
  await page.getByRole('button', { name: '修改牌型' }).click();
  await expect(page.locator('.concealed-tiles')).toBeInViewport();
  await page.getByRole('button', { name: '用4万作为和牌' }).click();
  await expect(wait).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByRole('button', { name: '复制计算结果' })).toBeDisabled();
  await page.getByRole('button', { name: '撤销上一步' }).click();
  await expect(page.getByRole('button', { name: '复制计算结果' })).toBeEnabled();
  await page.getByRole('button', { name: '下一手' }).click();
  await expect(page.locator('.result-card')).toHaveCount(0);
  await expect(page.locator('.concealed-tiles img')).toHaveCount(0);
  await expect(page.getByLabel('本场数')).toHaveValue('1');
  await expect(page.getByLabel('供托数')).toHaveValue('1');
});

test('large yakuman payments and expanded details fit the smallest supported screen', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  await inputHand(page, '119m19p19s1234567z', '1m');
  await page.getByRole('button', { name: '自摸', exact: true }).click();
  await page.getByLabel('本场数').fill('999');
  await page.getByLabel('供托数').fill('999');
  await page.getByRole('button', { name: '计算点数' }).click();
  await page.locator('.calculation-details summary').click();
  await expect(page.locator('.score-class')).toHaveText('2倍役满');
  await expect(page.locator('.score-number')).toHaveText(['115,900点', '131,900点']);
  await expect(page.getByTestId('total-income')).toHaveText('1,362,700 点');
  await expect(page.locator('.shape-list')).toContainText('11万 · 和');
  await expect(page.locator('.shape-list')).toContainText('白');
  expect(await page.locator('.result-card, .payment-row, .score-number, .shape-row').evaluateAll(
    items => items.every(element => element.scrollWidth <= element.clientWidth),
  )).toBe(true);
});
