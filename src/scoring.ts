import Majiang from '@kobalab/majiang-core';
import type { HandInput, HandAnalysis, ScoreResult, Payment, YakuResult } from './types';
import type { Tile, Meld } from './tiles';
import { countTiles, tileKey, tileCode, tileToString, sortTiles, validTile, tilesEqual } from './tiles';

export const ENGINE_VERSION = '@kobalab/majiang-core 1.4.1';
export const expectedHandSize = (melds: Meld[]) => 13 - 3 * melds.length;
export const isClosed = (input: HandInput) => input.melds.every(meld => meld.type === 'ankan');
export function knownTiles(input: HandInput): Tile[] {
  return [...input.hand, ...(input.winningTile ? [input.winningTile] : []), ...input.melds.flatMap(m => m.tiles),
    ...input.doraIndicators, ...input.uraDoraIndicators];
}

export function validateInput(input: HandInput, complete = true): string[] {
  const errors: string[] = [];
  const { conditions: c, rules } = input;
  if (![1, 2, 3, 4].includes(input.fieldWind) || ![1, 2, 3, 4].includes(input.seatWind)) errors.push('场风和自风必须是东、南、西、北。');
  if (!['ron', 'tsumo'].includes(input.winType)) errors.push('和牌方式无效。');
  if (![0, 1, 2].includes(c.riichi) || ![0, 1, 2].includes(c.heavenly)) errors.push('特殊条件无效。');
  if (input.melds.length > 4) errors.push('最多声明四组面子。');
  for (const meld of input.melds) {
    if (!['chi', 'pon', 'kan', 'ankan'].includes(meld.type) || !meld.tiles.every(validTile)) { errors.push('存在无效面子。'); continue; }
    const size = meld.type === 'chi' || meld.type === 'pon' ? 3 : 4;
    if (meld.tiles.length !== size) { errors.push('吃碰必须三张，明杠和暗杠必须四张。'); continue; }
    const sorted = sortTiles(meld.tiles);
    if (meld.type === 'chi') {
      if (sorted[0].suit === 'z' || sorted.some(t => t.suit !== sorted[0].suit) || sorted[1].value !== sorted[0].value + 1 || sorted[2].value !== sorted[0].value + 2) errors.push('吃牌必须是同一花色的连续三张数牌。');
    } else if (!sorted.every(t => tilesEqual(t, sorted[0]))) errors.push('碰和杠必须由同种牌组成。');
  }
  const tiles = knownTiles(input);
  if (!tiles.every(validTile)) errors.push('存在无效牌面。');
  for (const [key, count] of countTiles(tiles)) {
    if (count > 4) {
      const tile = tiles.find(t => tileKey(t) === key)!;
      errors.push(`${tileToString({ ...tile, red: false })}共${count}张，手牌、副露和指示牌合计不能超过4张。`);
    }
  }
  for (const suit of ['m', 'p', 's']) {
    const redCount = tiles.filter(t => t.suit === suit && t.red).length;
    const normalCount = tiles.filter(t => t.suit === suit && t.value === 5 && !t.red).length;
    if (!rules.redDora && redCount) errors.push('当前规则关闭了赤牌，请替换赤五或开启赤牌。');
    if (rules.redDora && (redCount > 1 || normalCount > 3)) errors.push(`${{ m: '万', p: '筒', s: '索' }[suit as 'm' | 'p' | 's']}子五的配置是1张赤五和3张普通五。`);
  }
  if (input.hand.length > expectedHandSize(input.melds)) errors.push(`当前暗手应为${expectedHandSize(input.melds)}张，和牌另外输入。`);
  if (complete && input.hand.length !== expectedHandSize(input.melds)) errors.push(`请补齐${expectedHandSize(input.melds)}张暗手，当前${input.hand.length}张。`);
  if (complete && !input.winningTile) errors.push('请选择一张独立的和牌。');
  if (input.doraIndicators.length > 5 || input.uraDoraIndicators.length > 5) errors.push('表宝牌和里宝牌指示牌分别最多五张。');
  if (input.uraDoraIndicators.length > input.doraIndicators.length) errors.push('里宝牌指示牌数量不能超过表宝牌。');
  if (!c.riichi && input.uraDoraIndicators.length) errors.push('没有立直时不能计里宝牌。');
  if (!isClosed(input) && c.riichi) errors.push('吃、碰或明杠后不能立直；暗杠保留门清。');
  if (c.ippatsu && !c.riichi) errors.push('一发需要在立直后和了。');
  // 实测天凤20/20、雀魂21/21：立直后开杠摸岭上，服务器只付岭上不开一发；抢杠则杠未成立，一发保留
  if (c.ippatsu && c.rinshan) errors.push('杠（含自家暗杠）会打断一发，一发不能与岭上开花同时成立。');
  if (c.chankan && input.winType !== 'ron') errors.push('抢杠只能荣和。');
  if (c.rinshan && (input.winType !== 'tsumo' || !input.melds.some(m => m.type === 'kan' || m.type === 'ankan'))) errors.push('岭上开花需要声明杠，并选择自摸。');
  if (c.lastTile && (c.rinshan || c.chankan)) errors.push('海底／河底不能与岭上开花或抢杠同时成立。');
  if (c.heavenly && (input.winType !== 'tsumo' || input.melds.length || c.riichi || c.ippatsu || c.lastTile || c.rinshan || c.chankan)) errors.push('天和／地和要求第一巡门清自摸，不能叠加这些特殊条件。');
  if (c.heavenly === 1 && input.seatWind !== 1 || c.heavenly === 2 && input.seatWind === 1) errors.push('天和只适用于亲家，地和只适用于子家。');
  if (![input.honba, input.riichiSticks].every(n => Number.isInteger(n) && n >= 0 && n <= 999)) errors.push('本场和供托须为0–999之间的整数。');
  if (![2, 4].includes(rules.doubleWindPairFu) || Object.entries(rules).some(([k, v]) => k !== 'doubleWindPairFu' && typeof v !== 'boolean')) errors.push('规则配置无效。');
  return [...new Set(errors)];
}

export function serializeMeld(meld: Meld): string {
  const sorted = sortTiles(meld.tiles);
  const digits = sorted.map(t => t.red ? '0' : String(t.value)).join('');
  const raw = sorted[0].suit + digits + (meld.type === 'ankan' ? '' : '-');
  // Shoupai accepts normalized called groups. Chis always originate from the left.
  return raw;
}
function toEngineHand(input: HandInput) {
  const concealed = sortTiles(input.hand).map(tileCode).join('');
  const melds = input.melds.map(serializeMeld);
  return Majiang.Shoupai.fromString([concealed, ...melds].join(','));
}

const YAKU_NAMES: Record<string, string> = {
  '門前清自摸和': '门前清自摸和', 'ダブル立直': '两立直', '一発': '一发',
  '海底摸月': '海底捞月', '河底撈魚': '河底捞鱼', '嶺上開花': '岭上开花', '槍槓': '抢杠',
  '一盃口': '一杯口', '三色同順': '三色同顺', '一気通貫': '一气通贯', '混全帯幺九': '混全带幺九',
  '七対子': '七对子', '対々和': '对对和', '三槓子': '三杠子', '混老頭': '混老头',
  '純全帯幺九': '纯全带幺九', '二盃口': '二杯口', '国士無双': '国士无双',
  '国士無双十三面': '国士无双十三面', '四暗刻単騎': '四暗刻单骑', '緑一色': '绿一色',
  '清老頭': '清老头', '四槓子': '四杠子', '九蓮宝燈': '九莲宝灯', '純正九蓮宝燈': '纯正九莲宝灯',
  'ドラ': '宝牌', '赤ドラ': '赤宝牌', '裏ドラ': '里宝牌',
};
function translateYaku(name: string) {
  return YAKU_NAMES[name] ?? name.replace('場風', '场风').replace('自風', '自风').replace('翻牌', '役牌').replace('東', '东').replace('發', '发');
}

export function calculateScore(input: HandInput): ScoreResult {
  const errors = validateInput(input);
  if (errors.length) throw new Error(errors[0]);
  const c = input.conditions;
  const hand = toEngineHand(input);
  const winningCode = tileCode(input.winningTile!);
  const ron = input.winType === 'ron' ? winningCode + '-' : null;
  if (!ron) hand.zimo(winningCode);
  const shapes = Majiang.Util.hule_mianzi(hand, ron);
  if (!shapes.length) throw new Error('这副牌尚未组成合法和牌型。可查看听牌分析，检查和牌或副露。');
  const params = Majiang.Util.hule_param({
    rule: Majiang.rule({
      'クイタンあり': input.rules.openTanyao, '連風牌は2符': input.rules.doubleWindPairFu === 2,
      '切り上げ満貫あり': input.rules.kiriage, '数え役満あり': input.rules.countedYakuman,
      'ダブル役満あり': input.rules.doubleYakuman, '役満の複合あり': input.rules.stackYakuman,
      // Caller provenance is not entered in this calculator: never infer liability.
      '役満パオあり': false,
    }),
    zhuangfeng: input.fieldWind - 1, menfeng: input.seatWind - 1,
    lizhi: c.riichi, yifa: c.ippatsu, haidi: c.lastTile ? input.winType === 'tsumo' ? 1 : 2 : 0,
    qianggang: c.chankan, lingshang: c.rinshan, tianhu: c.heavenly,
    baopai: input.doraIndicators.map(tileCode), fubaopai: c.riichi ? input.uraDoraIndicators.map(tileCode) : null,
    changbang: input.honba, lizhibang: input.riichiSticks,
  });
  const result = Majiang.Util.hule(hand, ron, params);
  if (!result?.hupai?.length || !result.defen || !result.fenpei) throw new Error('无役：宝牌、赤宝牌和里宝牌不能单独作为和牌役。');
  const yaku: YakuResult[] = result.hupai.map(y => ({
    name: translateYaku(y.name), han: typeof y.fanshu === 'number' ? y.fanshu : 0,
    isYakuman: typeof y.fanshu === 'string', yakumanCount: typeof y.fanshu === 'string' ? y.fanshu.length : 0,
    isDora: ['ドラ', '赤ドラ', '裏ドラ'].includes(y.name),
  }));
  const han = result.fanshu ?? 0, fu = result.fu ?? 0, yakumanCount = result.damanguan ?? 0;
  const rawBase = fu * 2 ** (han + 2);
  const basePoints = yakumanCount ? 8000 * yakumanCount : han >= 13 && input.rules.countedYakuman ? 8000
    : han >= 11 ? 6000 : han >= 8 ? 4000 : han >= 6 ? 3000
    : input.rules.kiriage && rawBase === 1920 ? 2000 : Math.min(rawBase, 2000);
  const limitType = yakumanCount ? yakumanCount === 1 ? '役满' : `${yakumanCount}倍役满`
    : han >= 13 && input.rules.countedYakuman ? '累计役满' : han >= 11 ? '三倍满'
    : han >= 8 ? '倍满' : han >= 6 ? '跳满' : basePoints === 2000 ? '满贯' : '';
  const payments: Payment[] = [];
  const winner = input.seatWind - 1;
  const honbaEach = input.winType === 'ron' ? input.honba * 300 : input.honba * 100;
  if (input.winType === 'ron') {
    const loser = (winner + 3) % 4;
    const withHonba = -result.fenpei[loser];
    payments.push({ label: '放铳者', amount: withHonba - honbaEach, withHonba, count: 1 });
  } else if (winner === 0) {
    const withHonba = -result.fenpei[1];
    payments.push({ label: '每位子家', amount: withHonba - honbaEach, withHonba, count: 3 });
  } else {
    const child = [1, 2, 3].find(seat => seat !== winner)!;
    for (const [seat, label, count] of [[0, '亲家', 1], [child, '每位其他子家', 2]] as const) {
      const withHonba = -result.fenpei[seat];
      payments.push({ label, amount: withHonba - honbaEach, withHonba, count });
    }
  }
  return {
    han, fu, basePoints, yakumanCount, limitType, totalScore: result.defen,
    totalIncome: result.fenpei[winner], honbaTotal: input.honba * 300, riichiPoints: input.riichiSticks * 1000,
    payments, yaku, doraHan: yaku.filter(y => y.isDora).reduce((sum, y) => sum + y.han, 0),
    shapeCount: shapes.length, shapes,
  };
}

/** Analyze only the concealed pre-win hand, never the separately entered winning tile. */
export function analyzeHand(input: HandInput): HandAnalysis | null {
  if (input.hand.length !== expectedHandSize(input.melds) || validateInput(input, false).length) return null;
  const hand = toEngineHand(input);
  const counts = countTiles(knownTiles(input));
  const effective = (Majiang.Util.tingpai(hand) ?? []).map(code => {
    const tile: Tile = { suit: code[0] as Tile['suit'], value: Number(code[1]) };
    return { tile, remaining: Math.max(0, 4 - (counts.get(tileKey(tile)) ?? 0)) };
  });
  const sevenPairs = Majiang.Util.xiangting_qidui(hand), orphans = Majiang.Util.xiangting_guoshi(hand);
  return {
    shanten: Majiang.Util.xiangting(hand), standard: Majiang.Util.xiangting_yiban(hand),
    sevenPairs: Number.isFinite(sevenPairs) ? sevenPairs : null, orphans: Number.isFinite(orphans) ? orphans : null,
    effective, remaining: effective.reduce((sum, entry) => sum + entry.remaining, 0),
  };
}
