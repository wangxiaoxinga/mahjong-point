import { Fragment } from 'react';
import type { DiscardOption } from './discardAnalysis';
import { evaluateChoice } from './discardTraining';
import { tileCode, tileToString, tilesEqual } from './tiles';
import MahjongTile from './MahjongTile';

export const shantenText = (n: number) => n === 0 ? '听牌' : `${n} 向听`;

interface RankingProps {
  options: DiscardOption[];
  own?: DiscardOption;
  original?: DiscardOption;
}

export function Ranking({ options, own, original }: RankingProps) {
  return <section className="panel cut-ranking" aria-label="舍牌排名">
    <div className="section-heading">
      <h2>舍牌排名</h2><span className="subtle">展开查看进张</span>
    </div>
    <div className="cut-rank-line cut-rank-header" aria-hidden="true">
      <span>名次</span><span>切牌</span><span>向听</span><span>有效进张</span>
    </div>
    {options.map(option => {
      const { discard, rank, analysis } = option;
      const code = tileCode(discard);
      const title = `切${tileToString(discard)}`;
      const isBest = rank === 1;
      return <details key={code} className={isBest ? 'cut-best' : ''} open={option === options[0]}>
        <summary className="cut-rank-line" aria-label={`第 ${rank} 名，${title}，${shantenText(analysis.shanten)}，有效进张 ${analysis.effective.length} 种 ${analysis.remaining} 枚${option === own ? '，你的选择' : ''}${option === original ? '，原谱舍牌' : ''}`}>
          <span className="cut-place">{rank}</span>
          <span className="cut-label"><MahjongTile small tile={discard} />
            <span>{option === own && <span>你选</span>}{option === original && <span>原谱</span>}</span>
          </span>
          <span>{shantenText(analysis.shanten)}</span>
          <span className="cut-count">{analysis.effective.length} 种 · <b>{analysis.remaining}</b> 枚</span>
        </summary>
        <div className="cut-breakdown" role="group" aria-label={title + '的有效进张'}>
          <div className="cut-shapes">
            {([['一般型', analysis.standard], ['七对子', analysis.sevenPairs], ['国士', analysis.orphans]] as const).map(([name, n]) =>
              n !== null && <span className={n === analysis.shanten ? 'closest' : ''} key={name}>{name} {shantenText(n)}</span>)}
          </div>
          {analysis.effective.length > 0 ? <div className="cut-draws">
            {analysis.effective.map(({ tile, remaining }) =>
              <span key={tileCode(tile)}><MahjongTile tile={tile} small />{remaining}枚</span>)}
          </div> : <p>有效进张已全部可见。</p>}
        </div>
      </details>;
    })}
  </section>;
}

function Difference({ own, best }: { own: DiscardOption; best: DiscardOption }) {
  const mine = own.analysis, top = best.analysis;
  if (mine.shanten !== top.shanten) {
    return <p>改切{tileToString(best.discard)}后{top.shanten === 0 ? '可以听牌' : `是 ${top.shanten} 向听`}，比切{tileToString(own.discard)}少 {mine.shanten - top.shanten} 向听。</p>;
  }
  if (own.rank === 1) return null;
  const extra = top.effective.filter(entry => !mine.effective.some(t => tilesEqual(t.tile, entry.tile)));
  const missed = mine.effective.filter(entry => !top.effective.some(t => tilesEqual(t.tile, entry.tile)));
  return <p>改切{tileToString(best.discard)}可多进{extra.map(t => tileToString(t.tile)).join('、')}
    {missed.length > 0 && <>，少进{missed.map(t => tileToString(t.tile)).join('、')}</>}，合计多 {top.remaining - mine.remaining} 枚。</p>;
}

export function Verdict({ options, own, original }: Required<RankingProps>) {
  const { label, winners } = evaluateChoice(options, own);
  const lines = [
    { name: '你的选择', cuts: [own] },
    { name: '牌效推荐', cuts: winners },
    { name: '原谱舍牌', cuts: [original] },
  ];
  return <section className="panel cut-verdict" aria-label="舍牌对比">
    <div className="section-heading">
      <h2>{label}</h2><span className="subtle">{own === original ? '与原谱相同' : '与原谱不同'}</span>
    </div>
    <dl>{lines.map(({ name, cuts }) => {
      const { analysis } = cuts[0];
      return <Fragment key={name}>
        <dt>{name}</dt><dd>
          <span className="cut-choices">{cuts.map(cut => <MahjongTile key={tileCode(cut.discard)} small tile={cut.discard} />)}</span>
          <span>{shantenText(analysis.shanten)}</span>
          <span>{cuts.every(item => item.analysis.effective.length === analysis.effective.length) && <>{analysis.effective.length} 种 · </>}
            <b>{analysis.remaining}</b> 枚</span>
        </dd>
      </Fragment>;
    })}</dl>
    <Difference own={own} best={winners[0]} />
  </section>;
}
