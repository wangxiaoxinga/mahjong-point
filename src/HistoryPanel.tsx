import { useRef, useState } from 'react';
import { MELD_NAMES } from './HandWorkspace';
import Icon from './Icons';
import MahjongTile from './MahjongTile';
import { calculateScore } from './scoring';
import { createHistoryId, isStoredInput } from './storage';
import type { HistoryEntry } from './types';

interface Props {
  history: HistoryEntry[];
  onHistory: (entries: HistoryEntry[]) => void;
  onRestore: (entry: HistoryEntry) => void;
  onNotice: (message: string) => void;
}

export default function HistoryPanel({ history, onHistory, onRestore, onNotice }: Props) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [error, setError] = useState('');
  const [importing, setImporting] = useState(false);
  const latest = useRef(history);
  latest.current = history;

  function exportHistory() {
    const url = URL.createObjectURL(new Blob([JSON.stringify({ version: 2, exportedAt: new Date().toISOString(), entries: history }, null, 2)], { type: 'application/json' }));
    const link = document.createElement('a'); link.href = url; link.download = `mahjong-history-${new Date().toISOString().slice(0, 10)}.json`; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000); onNotice('历史备份已导出。');
  }

  async function importHistory(file: File) {
    setError(''); setImporting(true);
    try {
      if (file.size > 2 * 1024 * 1024) throw new Error('备份文件不能超过 2 MB。');
      const payload: unknown = JSON.parse(await file.text());
      if (!payload || typeof payload !== 'object' || !('version' in payload) || payload.version !== 2 || !('entries' in payload) || !Array.isArray(payload.entries) || payload.entries.length > 40) throw new Error('请选择本应用导出的 v2 历史备份，最多 40 条记录。');
      const entries: HistoryEntry[] = payload.entries.map((row: unknown, i: number) => {
        if (!row || typeof row !== 'object' || !('input' in row) || !isStoredInput(row.input) || !('timestamp' in row) || typeof row.timestamp !== 'number' || !Number.isFinite(row.timestamp) || row.timestamp < 0) throw new Error(`第 ${i + 1} 条记录格式无效。`);
        return { id: createHistoryId(), timestamp: row.timestamp, input: row.input, result: calculateScore(row.input) };
      });
      // A backup receives fresh IDs on import. Match the original time and hand so importing twice stays idempotent.
      const key = (entry: HistoryEntry) => JSON.stringify([entry.timestamp, entry.input]);
      const seen = new Set(latest.current.map(key));
      const unique = entries.filter(entry => {
        const id = key(entry);
        if (seen.has(id)) return false;
        seen.add(id);
        return true;
      });
      const merged = [...latest.current, ...unique].sort((a, b) => b.timestamp - a.timestamp).slice(0, 40);
      const added = merged.filter(entry => unique.includes(entry)).length;
      if (added) onHistory(merged);
      onNotice(`已新增 ${added} 条记录，跳过重复或较早的 ${entries.length - added} 条。`);
    } catch (reason) {
      setError(reason instanceof SyntaxError ? '无法读取 JSON，请选择导出的历史备份。' : (reason as Error).message);
    } finally { setImporting(false); }
  }

  function clearHistory() {
    if (!window.confirm(`确定清空全部 ${history.length} 条本地记录？清空后无法撤销，当前牌型和结果会保留。`)) return;
    onHistory([]); setExpanded(false); setError(''); onNotice('历史记录已清空。');
  }

  return <section className="panel history-panel">
    <div className="section-heading">
      <div className="heading-title"><Icon name="history" /><h2>最近计算 <span className="count-badge">{history.length}</span></h2></div>
      <div className="history-tools">
        <button disabled={importing} onClick={() => fileRef.current?.click()}>{importing ? '导入中…' : '导入'}</button>
        <button disabled={!history.length} onClick={exportHistory}>导出</button>
      </div>
    </div>
    <input type="file" accept="application/json,.json" ref={fileRef} hidden aria-label="导入历史备份"
      onChange={e => { const file = e.target.files?.[0]; if (file) void importHistory(file); e.target.value = ''; }} />
    {error && <div role="alert" className="inline-error">{error}</div>}
    {history.length ? <div className="history-list">{(expanded ? history : history.slice(0, 3)).map(entry =>
      <button className="history-entry" key={entry.id} onClick={() => onRestore(entry)}
        aria-label={`恢复${entry.result.limitType || `${entry.result.han}番${entry.result.fu}符`}历史`}>
        <div className="history-top">
          <strong>{entry.result.limitType || `${entry.result.han}番${entry.result.fu}符`}</strong>
          <span>{entry.result.totalScore.toLocaleString()} <small>点</small></span>
        </div>
        <div className="history-meta">
          <span>{entry.input.seatWind === 1 ? '亲家' : '子家'} · {entry.input.winType === 'ron' ? '荣和' : '自摸'}</span>
          <time>{new Date(entry.timestamp).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false })}</time>
        </div>
        <div className="history-tiles">{entry.input.hand.map((tile, i) => <MahjongTile small tile={tile} key={i} />)}
          <span className="history-win">＋</span>{entry.input.winningTile && <MahjongTile small tile={entry.input.winningTile} />}
        </div>
        {entry.input.melds.length > 0 && <div className="history-tiles history-melds">{entry.input.melds.map((meld, index) =>
          <span className="history-meld" key={index}><small>{MELD_NAMES[meld.type]}</small>{meld.tiles.map((tile, i) => <MahjongTile small tile={tile} key={i} />)}</span>
        )}</div>}
      </button>)}</div> : <div className="history-empty">算点后自动保留最近 40 条记录</div>}
    {history.length > 0 && <div className="history-footer">
      {history.length > 3 ? <button aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>{expanded ? '收起记录' : `查看全部 ${history.length} 条`}</button> : <span>保存在此浏览器</span>}
      <button className="clear-history" disabled={importing} onClick={clearHistory}>清空记录</button>
    </div>}
  </section>;
}
