declare module '@kobalab/majiang-core' {
  interface Shoupai { clone(): Shoupai; zimo(tile: string): Shoupai; toString(): string; menqian: boolean }
  interface HuleResult {
    hupai?: { name: string; fanshu: number | string }[];
    fu?: number; fanshu?: number; damanguan?: number; defen: number; fenpei?: number[];
  }
  const Majiang: {
    Shoupai: { fromString(text: string): Shoupai };
    rule(options?: Record<string, unknown>): Record<string, unknown>;
    Util: {
      hule(hand: Shoupai, winningTile: string | null, params: unknown): HuleResult | undefined;
      hule_param(options?: Record<string, unknown>): unknown;
      hule_mianzi(hand: Shoupai, winningTile: string | null): string[][];
      xiangting(hand: Shoupai): number;
      xiangting_yiban(hand: Shoupai): number;
      xiangting_qidui(hand: Shoupai): number;
      xiangting_guoshi(hand: Shoupai): number;
      tingpai(hand: Shoupai): string[] | null;
    };
  };
  export default Majiang;
}
