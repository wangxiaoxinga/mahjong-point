import type { Tile, Meld } from './tiles';
export type { Tile, Meld } from './tiles';
export type WinType = 'ron' | 'tsumo';
export interface Rules { openTanyao: boolean; redDora: boolean; kiriage: boolean; countedYakuman: boolean; doubleYakuman: boolean; stackYakuman: boolean; doubleWindPairFu: 2 | 4 }
export interface Conditions { riichi: 0 | 1 | 2; ippatsu: boolean; lastTile: boolean; chankan: boolean; rinshan: boolean; heavenly: 0 | 1 | 2 }
export interface HandInput {
  hand: Tile[]; winningTile: Tile | null; melds: Meld[];
  fieldWind: number; seatWind: number; winType: WinType;
  doraIndicators: Tile[]; uraDoraIndicators: Tile[];
  honba: number; riichiSticks: number; conditions: Conditions; rules: Rules;
}
export interface YakuResult { name: string; han: number; isYakuman: boolean; yakumanCount: number; isDora: boolean }
export interface Payment { label: string; amount: number; count: number; withHonba: number }
export interface ScoreResult {
  han: number; fu: number; basePoints: number; yakumanCount: number; limitType: string;
  totalScore: number; totalIncome: number; honbaTotal: number; riichiPoints: number;
  payments: Payment[]; yaku: YakuResult[]; doraHan: number; shapeCount: number; shapes: string[][];
}
export interface EffectiveTile { tile: Tile; remaining: number }
export interface HandAnalysis { shanten: number; standard: number; sevenPairs: number | null; orphans: number | null; effective: EffectiveTile[]; remaining: number }
export interface HistoryEntry { id: string; timestamp: number; input: HandInput; result: ScoreResult }
