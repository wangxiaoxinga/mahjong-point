import { createInput } from './defaults';
import { parseNotation, exactTileEqual } from './tiles';
import type { HandInput } from './types';

export function handExample(text: string, win: string, overrides: Partial<HandInput> = {}): HandInput {
  const full = parseNotation(text), winningTile = parseNotation(win)[0];
  const index = full.findIndex(t => exactTileEqual(t, winningTile));
  if (index < 0) throw new Error('例题的和牌必须包含在牌型中。');
  full.splice(index, 1);
  return { ...createInput(), hand: full, winningTile, ...overrides };
}
export const EXAMPLES = [
  { name: '平和荣和', description: '两面等待 · 1番30符', make: () => handExample('123456m23488p123s', '1m') },
  { name: '赤牌断幺', description: '立直自摸 · 赤宝牌', make: () => {
    const input = handExample('234m340p45666s678m', '6s', { winType: 'tsumo' });
    input.conditions.riichi = 1; return input;
  } },
  { name: '役牌副露', description: '碰白 · 单骑等待', make: () => handExample('22234m567p789s', '2m', { melds: [{ type: 'pon', tiles: parseNotation('555z') }] }) },
  { name: '国士无双', description: '十三面等待 · 双倍役满', make: () => handExample('119m19p19s1234567z', '1m') },
];
