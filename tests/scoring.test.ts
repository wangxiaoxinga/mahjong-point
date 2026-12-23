import { describe, it, expect } from 'vitest';
import { createInput, DEFAULT_RULES } from '../src/defaults';
import { handExample } from '../src/examples';
import { analyzeHand, calculateScore, expectedHandSize, serializeMeld, validateInput } from '../src/scoring';
import { getDoraValue, parseNotation, toNotation } from '../src/tiles';
import { pointSummary } from '../src/points';

const example = handExample;
const names = (input: ReturnType<typeof createInput>) => calculateScore(input).yaku.map(y => y.name);

describe('standard payments and previous scoring regressions', () => {
  it('scores closed pinfu ron at 1000, never rounds the basic points first', () => {
    expect(calculateScore(example('123456m23488p123s', '1m'))).toMatchObject({ han: 1, fu: 30, basePoints: 240, totalScore: 1000, totalIncome: 1000 });
  });
  it('scores dealer pinfu ron at 1500', () => expect(calculateScore(example('123456m23488p123s', '1m', { seatWind: 1 })).totalScore).toBe(1500));
  it('scores non-dealer pinfu tsumo at 400/700', () => {
    const r = calculateScore(example('123456m23488p123s', '1m', { winType: 'tsumo' }));
    expect(r).toMatchObject({ han: 2, fu: 20, totalScore: 1500 });
    expect(r.payments.map(p => p.amount)).toEqual([700, 400]);
  });
  it('scores dealer pinfu tsumo at 700 all', () => expect(calculateScore(example('123456m23488p123s', '1m', { winType: 'tsumo', seatWind: 1 })).payments[0]).toMatchObject({ amount: 700, count: 3 }));
  it('settles dealer ron once, with honba and deposits', () => {
    const input = example('11m33m55m77m99m11z22z', '2z', { seatWind: 1, honba: 1, riichiSticks: 1 });
    expect(calculateScore(input)).toMatchObject({ totalScore: 12000, totalIncome: 13300, honbaTotal: 300, riichiPoints: 1000 });
  });
  it('pays dealer mangan tsumo at 4000 all', () => {
    const input = example('11m33m55m22p44p66s88s', '8s', { seatWind: 1, winType: 'tsumo' });
    input.conditions.riichi = 2;
    const r = calculateScore(input);
    expect(r).toMatchObject({ han: 5, totalScore: 12000 });
    expect(r.payments[0]).toMatchObject({ amount: 4000, count: 3 });
  });
  it('adds exactly 300 per honba across tsumo payers', () => {
    const r = calculateScore(example('123456m23488p123s', '1m', { winType: 'tsumo', honba: 2, riichiSticks: 3 }));
    expect(r.totalIncome).toBe(1500 + 600 + 3000);
    expect(r.payments.map(p => p.withHonba)).toEqual([900, 600]);
  });
});

describe('correct yaku, winning position and fu', () => {
  it('rejects a single-wait hand with no yaku', () => expect(() => calculateScore(example('123456m23488p123s', '8p'))).toThrow('无役'));
  it('allows a guest-wind pair for pinfu', () => expect(names(example('123456m234p123s44z', '1m'))).toContain('平和'));
  it('does not award pinfu for an edge wait', () => expect(() => calculateScore(example('123456m23488p123s', '3s'))).toThrow('无役'));
  it('recognizes menzen tsumo alone', () => {
    const r = calculateScore(example('111m456p789s234s22z', '4s', { winType: 'tsumo' }));
    expect(r).toMatchObject({ han: 1, fu: 40, totalScore: 1500 });
    expect(r.yaku.map(y => y.name)).toEqual(['门前清自摸和']);
  });
  it('recognizes a called white dragon', () => {
    const r = calculateScore(example('22234m567p789s', '2m', { melds: [{ type: 'pon', tiles: parseNotation('555z') }] }));
    expect(r.yaku.map(y => y.name)).toContain('役牌 白');
    expect(r).toMatchObject({ han: 1, fu: 30, totalScore: 1000 });
  });
  it.each([2, 3, 4])('recognizes round wind %s', wind => {
    const input = example(`22234m567p789s`, '2m', { fieldWind: wind, seatWind: wind === 2 ? 3 : 2, melds: [{ type: 'pon', tiles: parseNotation(`${String(wind).repeat(3)}z`) }] });
    expect(names(input)).toContain(`场风 ${['', '东', '南', '西', '北'][wind]}`);
  });
  it('does not combine seven pairs with two identical sequence pairs', () => {
    const r = calculateScore(example('112233m556677p11s', '1s'));
    expect(r).toMatchObject({ han: 3, fu: 40, totalScore: 5200 });
    expect(r.yaku.map(y => y.name)).toEqual(['二杯口']);
  });
  it('does not count shanpon ron as four concealed triplets', () => {
    const r = calculateScore(example('111555m22288p333s', '5m'));
    expect(r.yakumanCount).toBe(0);
    expect(r.yaku.map(y => y.name)).toEqual(expect.arrayContaining(['对对和', '三暗刻']));
  });
  it('removes the ron-completed triplet from sanankou', () => {
    const input = example('111m222p333s456m88p', '3s'); input.conditions.riichi = 1;
    expect(names(input)).not.toContain('三暗刻');
  });
  it('calculates concealed triplet fu and a ryanmen wait', () => expect(calculateScore(example('111m222p333s456m88p', '6m'))).toMatchObject({ han: 2, fu: 50, totalScore: 3200 }));
  it('reduces open ittsu to 1 han', () => expect(calculateScore(example('456789m234p55s', '5s', { melds: [{ type: 'chi', tiles: parseNotation('123m') }] }))).toMatchObject({ han: 1, fu: 30, totalScore: 1000 }));
  it('does not infer ittsu merely from tile presence', () => {
    const input = example('123345567789m55p', '5p'); input.conditions.riichi = 1;
    expect(names(input)).not.toContain('一气通贯');
  });
  it('rejects four identical tiles being used as two pairs', () => {
    const input = example('1111m33m55p77p99s22z', '2z'); input.conditions.riichi = 1;
    expect(() => calculateScore(input)).toThrow('合法和牌型');
  });
  it('keeps chiitoitsu at 25 fu', () => expect(calculateScore(example('11m33m55m22p44p66s88s', '8s'))).toMatchObject({ han: 2, fu: 25, totalScore: 1600 }));
  it('preserves menzen ron fu with an ankan', () => {
    const input = example('22234m567p789s', '2m', { melds: [{ type: 'ankan', tiles: parseNotation('5555z') }] });
    expect(calculateScore(input)).toMatchObject({ han: 1, fu: 70, totalScore: 2300 });
    expect(expectedHandSize(input.melds)).toBe(10);
  });
  it('counts a kan for toitoi', () => {
    const input = example('111m222p333s44z', '4z', { melds: [{ type: 'kan', tiles: parseNotation('7777z') }] });
    expect(names(input)).toContain('对对和');
  });
});

describe('dora, red tiles and yakuman', () => {
  it.each([['4z', '1z'], ['7z', '5z'], ['9m', '1m'], ['5z', '6z']])('cycles indicator %s to %s', (indicator, dora) => expect(getDoraValue(parseNotation(indicator)[0])).toEqual(parseNotation(dora)[0]));
  it('counts all three dora in a called pon', () => {
    const input = example('22234m567p789s', '2m', { melds: [{ type: 'pon', tiles: parseNotation('555z') }], doraIndicators: parseNotation('7z') });
    expect(calculateScore(input).doraHan).toBe(3);
  });
  it('counts all four dora in an ankan', () => {
    const input = example('22234m567p789s', '2m', { melds: [{ type: 'ankan', tiles: parseNotation('5555z') }], doraIndicators: parseNotation('7z') });
    expect(calculateScore(input)).toMatchObject({ doraHan: 4, han: 5, totalScore: 8000 });
  });
  it('counts a red five distinctly from ordinary dora', () => {
    const input = example('123406m23488p123s', '1m');
    expect(calculateScore(input).doraHan).toBe(1);
    expect(names(input)).toContain('赤宝牌');
  });
  it('never permits a dora-only hand', () => {
    const input = example('123456m23488p123s', '8p', { doraIndicators: parseNotation('7p') });
    expect(() => calculateScore(input)).toThrow('无役');
  });
  it('counts ura only with riichi', () => {
    const input = example('123456m23488p123s', '1m', { doraIndicators: parseNotation('9p'), uraDoraIndicators: parseNotation('7p') });
    expect(() => calculateScore(input)).toThrow('没有立直');
    input.conditions.riichi = 1; expect(calculateScore(input).doraHan).toBe(2);
  });
  it('correctly stacks three actual yakuman', () => {
    const input = example('111555666777z22z', '7z', { winType: 'tsumo' }); input.rules.doubleYakuman = false;
    expect(calculateScore(input)).toMatchObject({ yakumanCount: 3, totalScore: 96000 });
  });
  it('offers double kokushi as a configurable rule', () => {
    const input = example('119m19p19s1234567z', '1m');
    expect(calculateScore(input).yakumanCount).toBe(2);
    input.rules.doubleYakuman = false; expect(calculateScore(input).yakumanCount).toBe(1);
  });
  it('can turn off yakuman stacking', () => {
    const input = example('111555666777z22z', '7z', { winType: 'tsumo' }); input.rules.stackYakuman = false;
    expect(calculateScore(input).totalScore).toBe(32000);
  });
  it('recognizes small and big four winds', () => {
    expect(names(example('111222z44z555m', '5m', { melds: [{ type: 'pon', tiles: parseNotation('333z') }] }))).toContain('小四喜');
    expect(names(example('111222333z55m', '5m', { melds: [{ type: 'pon', tiles: parseNotation('444z') }] }))).toContain('大四喜');
  });
});

describe('validation and analysis', () => {
  it('rejects more than four physical copies across hand, melds and indicators', () => {
    const input = example('111m234p567s22p', '2p', { melds: [{ type: 'pon', tiles: parseNotation('111m') }] });
    expect(() => calculateScore(input)).toThrow('不能超过4张');
  });
  it('permits only one red five per suit', () => {
    const input = createInput(); input.hand = parseNotation('00m');
    expect(validateInput(input, false).join()).toContain('1张赤五');
  });
  it('checks normal-five inventory when reds are enabled', () => {
    const input = createInput(); input.hand = parseNotation('5555m');
    expect(validateInput(input, false).join()).toContain('3张普通五');
    input.rules.redDora = false; expect(validateInput(input, false)).toEqual([]);
  });
  it('rejects riichi with an open hand', () => {
    const input = example('22234m567p789s', '2m', { melds: [{ type: 'pon', tiles: parseNotation('555z') }] }); input.conditions.riichi = 1;
    expect(() => calculateScore(input)).toThrow('不能立直');
  });
  it('rejects impossible special-condition combinations', () => {
    const input = example('123456m23488p123s', '1m'); input.conditions.chankan = true; input.winType = 'tsumo';
    expect(() => calculateScore(input)).toThrow('抢杠只能');
  });
  it('never pays ippatsu together with rinshan, as tenhou and majsoul both cancel it on your own kan', () => {
    const make = (ippatsu: boolean) => {
      const input = example('123m456p123s88p', '3s', { winType: 'tsumo', melds: [{ type: 'ankan', tiles: parseNotation('5555z') }] });
      input.conditions.riichi = 1; input.conditions.rinshan = true; input.conditions.ippatsu = ippatsu;
      return input;
    };
    expect(() => calculateScore(make(true))).toThrow('一发不能与岭上开花');
    expect(calculateScore(make(false))).toMatchObject({ han: 4, fu: 60 });
  });
  it('keeps ippatsu alive with chankan because the robbed kan did not complete', () => {
    const input = example('123456m23488p123s', '1m');
    input.conditions.riichi = 1; input.conditions.ippatsu = true; input.conditions.chankan = true;
    expect(names(input)).toEqual(expect.arrayContaining(['一发', '抢杠']));
    expect(calculateScore(input)).toMatchObject({ han: 4, fu: 30, totalScore: 7700 });
  });
  it('rejects haitei and houtei stacked with rinshan or chankan', () => {
    const tsumo = example('123m456p123s88p', '3s', { winType: 'tsumo', melds: [{ type: 'ankan', tiles: parseNotation('5555z') }] });
    tsumo.conditions.rinshan = true; tsumo.conditions.lastTile = true;
    expect(() => calculateScore(tsumo)).toThrow('海底／河底不能与岭上开花或抢杠同时成立');
    const ron = example('123456m23488p123s', '1m');
    ron.conditions.chankan = true; ron.conditions.lastTile = true;
    expect(() => calculateScore(ron)).toThrow('海底／河底不能与岭上开花或抢杠同时成立');
  });
  it('prices the double-yakuman switch both ways, tenhou off and majsoul on', () => {
    const input = example('111222333m444p55s', '5s');
    expect(calculateScore(input)).toMatchObject({ yakumanCount: 2, totalScore: 64000 });
    input.rules.doubleYakuman = false;
    expect(calculateScore(input)).toMatchObject({ yakumanCount: 1, totalScore: 32000 });
  });
  it('checks declared meld structure', () => {
    const input = createInput(); input.melds = [{ type: 'chi', tiles: parseNotation('124m') }];
    expect(validateInput(input, false).join()).toContain('连续三张');
  });
  it('analyzes a 13-tile hand independently from the selected win tile', () => {
    const input = example('123456m23488p123s', '1m');
    const r = analyzeHand(input)!; expect(r.shanten).toBe(0);
    expect(r.effective.map(e => toNotation([e.tile]))).toContain('1m');
  });
  it('deducts all known physical tiles from theoretical remaining counts', () => {
    const input = example('123456m23488p123s', '1m', { doraIndicators: parseNotation('1m') });
    expect(analyzeHand(input)!.effective.find(e => e.tile.suit === 'm' && e.tile.value === 1)?.remaining).toBe(2);
  });
  it('does not analyze incomplete pre-win hands', () => expect(analyzeHand(createInput())).toBeNull());
  it('retains red five in serialized called groups', () => expect(serializeMeld({ type: 'pon', tiles: parseNotation('055m') })).toBe('m055-'));
  it('parses notation strictly and round-trips red tiles', () => {
    expect(toNotation(parseNotation('340p'))).toBe('340p');
    expect(() => parseNotation('123m garbage')).toThrow(); expect(() => parseNotation('0z')).toThrow();
  });
});

describe('point table settings', () => {
  it.each([
    [1, 30, 1000], [1, 40, 1300], [2, 30, 2000], [2, 25, 1600], [3, 40, 5200],
    [4, 30, 7700], [3, 60, 7700], [5, 30, 8000], [6, 30, 12000], [8, 30, 16000], [11, 30, 24000], [13, 30, 32000],
  ])('%s han %s fu child ron is %s', (han, fu, total) => expect(pointSummary(han, fu, false, 'ron', DEFAULT_RULES).total).toBe(total));
  it('applies kiriage only when enabled', () => expect(pointSummary(4, 30, false, 'ron', { ...DEFAULT_RULES, kiriage: true }).total).toBe(8000));
  it('caps counted yakuman at sanbaiman when disabled', () => expect(pointSummary(13, 30, false, 'ron', { ...DEFAULT_RULES, countedYakuman: false }).total).toBe(24000));
  it('does not show impossible point-table cells', () => { expect(() => pointSummary(1, 20, false, 'tsumo', DEFAULT_RULES)).toThrow(); expect(() => pointSummary(2, 25, false, 'tsumo', DEFAULT_RULES)).toThrow(); });
});
