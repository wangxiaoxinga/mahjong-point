import { useId, useMemo, useRef, useState } from 'react';
import MahjongTile from './MahjongTile';
import Icon from './Icons';
import { features } from './features';
import { WIND_NAMES, exactTileEqual, tileToString, type Tile } from './tiles';
import { getDiscardBank, openQuestion, type DiscardQuestion } from './discardTraining';
import { Ranking, Verdict } from './DiscardResults';

function Rivers({ question, rivers }: { question: DiscardQuestion; rivers: Tile[][] }) {
  const title = useId();
  return <section className="panel cut-rivers" aria-labelledby={title}>
    <div className="section-heading"><h2 id={title}>四家可见舍牌</h2><span className="subtle">按牌面排序，不代表先后</span></div>
    <div className="cut-seats">
      {rivers.map((river, i) => <div className={question.seatWind === i + 1 ? 'cut-self' : ''} key={i}>
        <strong>{WIND_NAMES[i]}家{question.seatWind === i + 1 && ' · 你'}</strong>
        <div className="cut-river-tiles">
          {river.length ? river.map((tile, j) => <MahjongTile key={j} tile={tile} small />) : <span className="subtle">暂无可见舍牌</span>}
        </div>
      </div>)}
    </div>
  </section>;
}

interface Props {
  question: DiscardQuestion;
  onNext?: () => void;
  onAnswer: (best: boolean) => void;
  saved: boolean;
  onSave?: () => void;
  onReload?: () => void;
}

export default function DiscardExercise({ question, onNext, onAnswer, saved, onSave, onReload }: Props) {
  const heading = useId();
  const [selected, setSelected] = useState<number | null>(null);
  const [judged, setJudged] = useState(false);
  const [attempted, setAttempted] = useState(false);
  const feedback = useRef<HTMLDivElement>(null);
  const hand = useRef<HTMLDivElement>(null);
  const position = useMemo(() => {
    try { return openQuestion(question); }
    catch { return null; }
  }, [question]);
  if (!position) return <div className="inline-error" role="alert">
    这道题与牌效分析不一致，请检查题库。
    {onReload && <button className="text-button" onClick={onReload}>重新加载题库</button>}
  </div>;
  const { tiles, options, originalCut, rivers, dora } = position;
  const own = selected === null ? null : options.find(option => exactTileEqual(option.discard, tiles[selected]));
  const revealed = judged && own;
  const riverPanel = <Rivers question={question} rivers={rivers} />;

  function confirm() {
    if (!own || judged) return;
    if (!attempted) onAnswer(own.rank === 1);
    setAttempted(true);
    setJudged(true);
    requestAnimationFrame(() => {
      feedback.current?.focus({ preventScroll: true });
      feedback.current?.scrollIntoView({ block: 'nearest' });
    });
  }

  function retry() {
    setJudged(false);
    setSelected(null);
    requestAnimationFrame(() => hand.current?.querySelector('button')?.focus());
  }

  function face(tile: Tile, index: number) {
    const title = index === 13 ? '摸牌' : `手牌第${index + 1}张`;
    return <button key={index} className="cut-tile" aria-label={`选择${title}${tileToString(tile)}`}
      aria-pressed={selected === index} disabled={judged}
      onClick={() => setSelected(selected === index ? null : index)}>
      <MahjongTile tile={tile} />
    </button>;
  }

  return <div className="cut-grid">
    <div className="cut-stack">
      <section className="panel cut-question" aria-labelledby={heading}>
        <div className="section-heading">
          <h2 id={heading}>这一巡打哪张？</h2>
          <span className="subtle">{features.discard === 'local' ? `本地题库 · 第 ${getDiscardBank().indexOf(question) + 1} 题` : '远程题库'}</span>
        </div>
        <div className="cut-stage">
          <div className="cut-context">
            <div><small>场风</small><strong>{WIND_NAMES[question.fieldWind - 1]}</strong></div>
            <div><small>自风</small><strong>{WIND_NAMES[question.seatWind - 1]}</strong></div>
            <div className="cut-dora"><small>宝牌<wbr />指示牌</small><MahjongTile tile={dora} small /></div>
          </div>
          <div className="cut-hand" ref={hand}>
            <div><h3>手牌</h3><div className="cut-concealed">{tiles.slice(0, 13).map(face)}</div></div>
            <div><h3>摸牌</h3>{face(tiles[13], 13)}</div>
          </div>
          {revealed ? <div className="cut-post-actions">
            {onSave && <button className="text-button" onClick={onSave}>{saved ? '取消收藏' : own.rank === 1 ? '收藏本题' : '收藏错题'}</button>}
            <button className="text-button" onClick={retry}>重新练习</button>
            {onNext && <button className="primary-button" onClick={onNext}>下一题 <Icon name="arrow" /></button>}
          </div> : <div className="cut-commit">
            <span aria-live="polite">{own ? <>已选 <b>{tileToString(own.discard)}</b></> : '点选要打出的牌'}</span>
            <button className="primary-button" disabled={!own} onClick={confirm}>确认舍牌 <Icon name="arrow" /></button>
          </div>}
        </div>
      </section>
      {revealed && <div ref={feedback} className="cut-feedback" tabIndex={-1}>
        <Verdict options={options} own={own} original={originalCut} />
      </div>}
      {revealed && <div className="cut-rivers-after">{riverPanel}</div>}
    </div>
    {revealed ? <Ranking options={options} own={own} original={originalCut} /> : riverPanel}
  </div>;
}
