import type { HandInput, Rules, Conditions } from './types';
export const DEFAULT_RULES: Rules = {
  openTanyao: true, redDora: true, kiriage: false, countedYakuman: true,
  doubleYakuman: true, stackYakuman: true, doubleWindPairFu: 4,
};
export const DEFAULT_CONDITIONS: Conditions = { riichi: 0, ippatsu: false, lastTile: false, chankan: false, rinshan: false, heavenly: 0 };
export function createInput(): HandInput {
  return {
    hand: [], winningTile: null, melds: [], fieldWind: 1, seatWind: 2, winType: 'ron',
    doraIndicators: [], uraDoraIndicators: [], honba: 0, riichiSticks: 0,
    conditions: { ...DEFAULT_CONDITIONS }, rules: { ...DEFAULT_RULES },
  };
}
