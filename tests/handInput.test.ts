import { describe, expect, it } from 'vitest';
import { createInput } from '../src/defaults';
import { addMeld, canUpgradePon, isWinningWait, upgradePon, waitChoices } from '../src/handInput';
import { analyzeHand, expectedHandSize, isClosed, validateInput } from '../src/scoring';
import { parseNotation, tileCode, toNotation } from '../src/tiles';

describe('choosing a win from a ready hand', () => {
  const hand = parseNotation('34m123456p22789s');
  const ready = { ...createInput(), hand };
  const choices = (input: typeof ready) => waitChoices(input, analyzeHand(input))
    .map(({ tile, remaining }) => [tileCode(tile), remaining]);

  it('distinguishes fives by stock and keeps a selected last copy available to deselect', () => {
    const onlyRed = { ...ready, doraIndicators: parseNotation('555m') };
    expect(choices(ready)).toEqual([['m2', 4], ['m5', 3], ['m0', 1]]);
    expect(choices(onlyRed)).toEqual([['m2', 4], ['m0', 1]]);
    const selected = { ...onlyRed, winningTile: parseNotation('0m')[0] };
    expect(isWinningWait(selected)).toBe(true);
    expect(choices(selected)).toEqual([['m2', 4], ['m0', 0]]);
    expect(isWinningWait({ ...onlyRed, winningTile: parseNotation('5m')[0] })).toBe(false);
    expect(choices({ ...ready, doraIndicators: parseNotation('0m') })).toEqual([['m2', 4], ['m5', 3]]);
  });

  it('keeps the four ordinary copies together when red dora is disabled', () => {
    const input = { ...ready, rules: { ...ready.rules, redDora: false } };
    expect(choices(input)).toEqual([['m2', 4], ['m5', 4]]);
    expect(isWinningWait({ ...input, winningTile: parseNotation('0m')[0] })).toBe(false);
  });

  it('rejects a mismatched win, an incomplete hand and effective tiles before tenpai', () => {
    const winningTile = parseNotation('1z')[0];
    expect(isWinningWait({ ...ready, winningTile })).toBe(false);
    expect(isWinningWait({ ...ready, hand: hand.slice(1), winningTile })).toBe(false);
    const notReady = { ...ready, hand: parseNotation('147m258p369s1234z') };
    const analysis = analyzeHand(notReady)!;
    expect(analysis.effective.length).toBeGreaterThan(0);
    expect(waitChoices(notReady, analysis)).toEqual([]);
    expect(isWinningWait({ ...notReady, winningTile: analysis.effective[0].tile })).toBe(false);
  });
});

describe('recording melds from either tile source', () => {
  it('uses a concealed pair for a pon and keeps the other tiles and winning tile', () => {
    const input = createInput();
    input.hand = parseNotation('5z1m5z');
    input.winningTile = parseNotation('4s')[0];
    input.conditions.riichi = 1;
    input.conditions.ippatsu = true;
    input.doraIndicators = parseNotation('3p');
    input.uraDoraIndicators = parseNotation('6p');
    const next = addMeld(input, 'pon', input.hand[2], 2);
    expect(toNotation(next.hand)).toBe('1m');
    expect(toNotation(next.melds[0].tiles)).toBe('555z');
    expect(next.winningTile).toEqual(input.winningTile);
    expect(next.conditions).toMatchObject({ riichi: 0, ippatsu: false });
    expect(next.uraDoraIndicators).toEqual([]);
    expect(input.hand).toHaveLength(3);
  });

  it('uses the selected red five and can fill a sequence on either side', () => {
    const input = { ...createInput(), hand: parseNotation('504m') };
    const left = addMeld(input, 'chi', input.hand[1], 1, 3);
    const right = addMeld(input, 'chi', input.hand[1], 1, 4);
    expect(toNotation(left.melds[0].tiles)).toBe('340m');
    expect(toNotation(right.melds[0].tiles)).toBe('406m');
    expect(toNotation(left.hand)).toBe('5m');
    expect(toNotation(right.hand)).toBe('5m');
  });

  it('fills a missing middle with the remaining red five, including when the other fives are indicators', () => {
    const input = { ...createInput(), hand: parseNotation('46p'), doraIndicators: parseNotation('555p') };
    const next = addMeld(input, 'chi', input.hand[1], 1, 4);
    expect(toNotation(next.melds[0].tiles)).toBe('406p');
    expect(validateInput(next, false)).toEqual([]);
  });

  it('can enter a separate sequence from the palette or use a held pair when stock requires it', () => {
    const input = { ...createInput(), hand: parseNotation('34m66z') };
    const chi = addMeld(input, 'chi', input.hand[0]);
    expect(chi.hand).toEqual(input.hand);
    const pon = addMeld(chi, 'pon', input.hand[2]);
    expect(toNotation(pon.hand)).toBe('34m');
    expect(pon.melds).toHaveLength(2);
  });

  it('does not discard an unrelated tile from a full hand or take a reserved winning tile', () => {
    const input = { ...createInput(), hand: parseNotation('123456789m11p55z'), winningTile: parseNotation('5z')[0] };
    expect(() => addMeld(input, 'pon', input.hand[12], 12)).toThrow();
    expect(input.hand).toHaveLength(13);
    expect(input.melds).toEqual([]);
    expect(input.winningTile).toEqual(parseNotation('5z')[0]);
  });
});

describe('adding a tile to a pon', () => {
  it('moves the actual fourth tile from the hand and keeps the same number of melds and slots', () => {
    const input = createInput();
    input.hand = parseNotation('0p1s');
    input.melds = [{ type: 'pon', tiles: parseNotation('555p') }];
    const next = upgradePon(input, 0);
    expect(toNotation(next.hand)).toBe('1s');
    expect(next.melds).toEqual([{ type: 'kan', tiles: [...input.melds[0].tiles, input.hand[0]] }]);
    expect(expectedHandSize(next.melds)).toBe(10);
    expect(isClosed(next)).toBe(false);
    expect(input.melds[0].type).toBe('pon');
  });

  it('can upgrade at the four-meld limit, choosing the remaining five under either red rule', () => {
    for (const redDora of [true, false]) {
      const input = createInput();
      input.rules.redDora = redDora;
      input.melds = ['555p', '111z', '222z', '333z'].map(notation => ({ type: 'pon', tiles: parseNotation(notation) }));
      const next = upgradePon(input, 0);
      expect(next.melds).toHaveLength(4);
      expect(next.melds[0].tiles.filter(t => t.red)).toHaveLength(redDora ? 1 : 0);
      expect(next.melds.slice(1)).toEqual(input.melds.slice(1));
      expect(validateInput(next, false)).toEqual([]);
      expect(() => addMeld(next, 'pon', parseNotation('4z')[0])).toThrow('最多四组');
    }
  });

  it('blocks the upgrade if a winning tile, indicator, or another meld uses the fourth copy', () => {
    const input = createInput();
    input.melds = [{ type: 'pon', tiles: parseNotation('555m') }];
    const fourth = parseNotation('0m')[0];
    const blocked = [
      { ...input, winningTile: fourth },
      { ...input, doraIndicators: [fourth] },
      { ...input, melds: [...input.melds, { type: 'chi' as const, tiles: parseNotation('406m') }] },
    ];
    for (const state of blocked) {
      expect(canUpgradePon(state, state.melds[0])).toBe(false);
      expect(() => upgradePon(state, 0)).toThrow('第四张');
    }
  });
});
