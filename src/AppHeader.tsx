import { useState } from 'react';
import Icon from './Icons';
import ToolDialog, { type ToolTab } from './ToolDialog';
import { readDraft } from './storage';
import type { HandInput } from './types';

type Props =
  | { active: 'calculator'; onOpenTools: () => void }
  | { active: 'practice' | 'discard'; input?: HandInput };

export default function AppHeader(props: Props) {
  const { active } = props;
  const [reference, setReference] = useState<HandInput | null>(null);
  const [tab, setTab] = useState<ToolTab>('quick');

  function openTools() {
    if (props.active === 'calculator') return props.onOpenTools();
    // Training uses a temporary copy so changing the table never changes the question or calculator draft.
    setReference(props.input ?? readDraft());
    setTab('quick');
  }

  return <>
    <header className="app-header">
      <h1 className="brand-title">麻雀之数几何</h1>
      <nav className="app-modes" aria-label="算点与训练">
        <a href="#/" aria-label={active === 'calculator' ? undefined : '返回点数计算器'}
          aria-current={active === 'calculator' ? 'page' : undefined}>点数计算</a>
        <a href="#/practice" aria-current={active === 'practice' ? 'page' : undefined}>算点练习</a>
        <a href="#/discard" aria-current={active === 'discard' ? 'page' : undefined}>何切训练</a>
      </nav>
      <button className="score-tools" aria-haspopup="dialog" onClick={openTools}>
        <Icon name="grid" />算点工具
      </button>
    </header>
    {reference && <ToolDialog tab={tab} onTab={setTab} onClose={() => setReference(null)}
      input={reference} onRules={rules => setReference({ ...reference, rules })} />}
  </>;
}
