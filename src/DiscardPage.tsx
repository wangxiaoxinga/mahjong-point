import { useEffect, useMemo, useRef, useState } from 'react';
import { parseNotation, tileCode, WIND_NAMES, type Tile } from './tiles';
import { features } from './features';
import DiscardEditor from './DiscardEditor';
import AppHeader from './AppHeader';
import DiscardExercise from './DiscardExercise';
import { Ranking } from './DiscardResults';
import { analyzeDiscards, validateDiscardTiles } from './discardAnalysis';
import {
  drawQuestion, fetchDiscardBank, filterQuestions, getDiscardBank, loadHand, loadSaved, saveHand, saveQuestions, type DiscardQuestion,
} from './discardTraining';
import './discard.css';

type Mode = 'quiz' | 'free' | 'saved';

function FreeAnalysis() {
  const [{ tiles, warning }, setDraft] = useState(loadHand);
  const [text, setText] = useState('');
  const result = useMemo(() => {
    try {
      const visible = text.trim() ? parseNotation(text) : [];
      const problem = validateDiscardTiles(tiles, visible);
      if (problem) return { problem };
      return { options: tiles.length === 14 ? analyzeDiscards(tiles, visible) : null, visible };
    } catch (reason) { return { problem: (reason as Error).message }; }
  }, [tiles, text]);

  function change(next: Tile[]) {
    try { saveHand(next); setDraft({ tiles: next, warning: '' }); }
    catch { setDraft({ tiles: next, warning: '本机无法保存何切草稿，请在离开前记录手牌。' }); }
  }

  return <div className="cut-grid">
    <div className="cut-stack">
      <DiscardEditor tiles={tiles} onChange={change} />
      {warning && <p className="inline-error" role="alert">{warning}</p>}
      <details className="panel cut-visible">
        <summary>补充可见牌 <span>{result.problem ? '请核对' : result.visible?.length ? `已扣除 ${result.visible.length} 张` : '可选'}</span></summary>
        <label>牌河和表宝指示牌
          <input value={text} placeholder="如 1m56p3z" maxLength={400} onChange={event => setText(event.target.value)}
            autoCapitalize="none" spellCheck={false} />
        </label>
        <p>用 MPSZ 记法输入手牌以外的已知牌。只影响本次分析，清空后恢复。</p>
      </details>
      {result.problem && <p role="alert" className="inline-error">{result.problem}</p>}
    </div>
    {result.options
      ? <Ranking key={tiles.map(tileCode).join('') + text} options={result.options} />
      : <section className="panel cut-empty">
          <h2>舍牌排名</h2>
          <p aria-live="polite">{result.problem ? '请先核对录入的牌。' : `再录入 ${14 - tiles.length} 张牌，即可比较每一种切法。`}</p>
          <p>录入 13 张手牌和 1 张摸牌，或载入示例。点击排名中的切牌可以查看每种进张还剩几枚。</p>
        </section>}
  </div>;
}

interface Library {
  saved: DiscardQuestion[];
  toggle?: (question: DiscardQuestion) => void;
  onReload?: () => void;
}

function Quiz({ bank, saved, toggle, onReload }: Library & { bank: DiscardQuestion[] }) {
  const [{ difficulty, pool, question }, setQuiz] = useState(() => ({
    difficulty: 'all', pool: bank, question: drawQuestion(bank),
  }));
  const [stats, setStats] = useState({ best: 0, total: 0 });
  const start = useRef<HTMLDivElement>(null);

  function next(level = difficulty) {
    const choices = level === difficulty ? pool : filterQuestions(bank, level);
    setQuiz({ difficulty: level, pool: choices, question: drawQuestion(choices, question) });
    if (level === difficulty) {
      start.current?.focus({ preventScroll: true });
      window.scrollTo(0, 0);
    }
  }

  return <>
    <div className="cut-toolbar" ref={start} tabIndex={-1}>
      <label>打后向听<select value={difficulty} onChange={e => next(e.target.value)}>
        <option value="all">全部向听</option><option value="0">听牌</option><option value="1">1 向听</option>
        <option value="2">2 向听</option><option value="3">3 向听及以上</option>
      </select></label>
      <span aria-live="polite">本次最优 <b>{stats.best}</b> / {stats.total}</span>
      {pool.length > 1 && <button className="text-button" onClick={() => next()}>换一题 ↻</button>}
    </div>
    {question ? <DiscardExercise key={`${difficulty}-${question.id}`} question={question}
      onNext={pool.length > 1 ? () => next() : undefined} onReload={onReload}
      onAnswer={best => setStats(prev => ({ best: prev.best + Number(best), total: prev.total + 1 }))}
      saved={saved.includes(question)} onSave={toggle && (() => toggle(question))} />
      : <p className="inline-error" role="alert">没有符合条件的牌谱，请更换筛选条件。</p>}
  </>;
}

function SavedQuiz({ saved, toggle, onReload }: Library) {
  const [selected, setSelected] = useState(saved[0]);
  const question = saved.includes(selected) ? selected : saved[0];
  if (!question) return <section className="panel cut-empty">
    <h2>暂无收藏</h2>
    <p>练习后可以收藏想再做一遍的题目。收藏保存在当前浏览器。</p>
    <a className="text-button" href="#/discard">开始牌谱练习 →</a>
  </section>;
  return <>
    <div className="cut-toolbar">
      <label>重练<select value={question.id} onChange={event => setSelected(saved.find(q => q.id === event.target.value)!)}>
        {saved.map((q, i) => <option key={q.id} value={q.id}>第 {i + 1} 题 · {WIND_NAMES[q.fieldWind - 1]}场 · {WIND_NAMES[q.seatWind - 1]}家</option>)}
      </select></label>
      <span>不计入本次成绩</span>
    </div>
    <DiscardExercise key={question.id} question={question} saved onReload={onReload}
      onNext={saved.length > 1 ? () => { setSelected(saved[(saved.indexOf(question) + 1) % saved.length]); window.scrollTo(0, 0); } : undefined}
      onAnswer={() => {}} onSave={toggle && (() => toggle(question))} />
  </>;
}

function openLibrary(bank: DiscardQuestion[]) {
  return { bank, ...loadSaved(bank, features.discard) };
}

export default function DiscardPage({ mode }: { mode: Mode }) {
  const [data, setLibrary] = useState<ReturnType<typeof openLibrary> | null>(null);
  const [loadError, setLoadError] = useState('');
  const [error, setError] = useState('');
  useEffect(() => { window.scrollTo(0, 0); }, [mode]);

  const loading = mode !== 'free' && !data && !loadError;
  useEffect(() => {
    if (!loading) return;
    if (features.discard === 'local') {
      try {
        const questions = getDiscardBank();
        if (!questions.length) throw new Error('本地何切题库为空，请检查文件后重新构建。');
        setLibrary(openLibrary(questions));
      } catch (reason) {
        setLoadError((reason as Error).message);
      }
      return;
    }
    const controller = new AbortController();
    const { signal } = controller;
    // Let a cancelled mount finish before sending the request (including React Strict Mode).
    const request = window.setTimeout(async () => {
      try {
        const questions = await fetchDiscardBank(signal);
        if (signal.aborted) return;
        if (questions.length) setLibrary(openLibrary(questions));
        else setLoadError('远程题库暂无题目，请稍后重试。');
      } catch (reason) {
        if (!signal.aborted) setLoadError((reason as Error).message);
      }
    }, 0);
    const timeout = window.setTimeout(() => {
      controller.abort();
      setLoadError('加载远程题库超时，请检查网络后重试。');
    }, 15000);
    return () => {
      window.clearTimeout(request);
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [loading]);

  const { saved = [], missing = [], warning = '' } = data ?? {};
  function toggle(question: DiscardQuestion) {
    if (!data) return;
    const next = saved.includes(question) ? saved.filter(item => item !== question) : [question, ...saved];
    try {
      saveQuestions(next, missing, features.discard);
      setLibrary({ ...data, saved: next });
      setError('');
    } catch { setError('无法更新收藏，请检查浏览器存储权限或剩余空间。'); }
  }
  const library = { saved, toggle: warning ? undefined : toggle,
    onReload: features.discard === 'remote' ? () => setLibrary(null) : undefined };

  return <div className="app-shell cut-shell">
    <AppHeader active="discard" />
    <main>
      <nav className="cut-tabs" aria-label="何切模式">
        <a href="#/discard" aria-current={mode === 'quiz' ? 'page' : undefined}>牌谱练习</a>
        <a href="#/discard/free" aria-current={mode === 'free' ? 'page' : undefined}>自由分析</a>
        <a href="#/discard/saved" aria-current={mode === 'saved' ? 'page' : undefined}>我的收藏 {data && <span>{saved.length}</span>}</a>
      </nav>
      {loading && <p className="panel cut-empty" role="status">正在加载题库…</p>}
      {mode !== 'free' && loadError && <div className="panel cut-empty cut-retry">
        <p role="alert">{loadError}</p>
        <button className="text-button" onClick={() => setLoadError('')}>重新加载题库</button>
      </div>}
      {mode !== 'free' && (warning || error) && <p className="inline-error" role="alert">{warning || error}</p>}
      {mode === 'saved' && missing.length > 0 && <p className="inline-error" role="status">有 {missing.length} 道收藏不在当前题库中，已保留题号。</p>}
      {data && <div hidden={mode !== 'quiz'}><Quiz {...library} bank={data.bank} /></div>}
      {data && mode === 'saved' && <SavedQuiz {...library} />}
      <div className="cut-free" hidden={mode !== 'free'}><FreeAnalysis /></div>
      <section className="cut-method" aria-label="牌效规则">
        <p>先比较向听数，再比较有效进张的未见枚数。两项相同算并列，赤五与普通五共用进张枚数。</p>
        <p>{mode === 'free' ? '未见枚数扣除全部 14 张牌和补充的可见牌。' : '已扣除手牌、摸牌、四家可见舍牌和表宝指示牌。原谱舍牌仅供对照。'}只评估当前牌效，不判断役种、打点、振听或安全度。</p>
      </section>
    </main>
  </div>;
}
