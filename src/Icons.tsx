import type { CSSProperties } from 'react';
type Name = 'spark' | 'grid' | 'history' | 'settings' | 'copy' | 'arrow' | 'undo' | 'trash' | 'check' | 'info' | 'book' | 'close';
const paths: Record<Name, string> = {
  spark: 'M12 3l2.3 6.7L21 12l-6.7 2.3L12 21l-2.3-6.7L3 12l6.7-2.3L12 3Z',
  grid: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z',
  history: 'M3 11a9 9 0 1 1 2.6 7M3 4v7h7M12 7v5l3 2',
  settings: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8ZM9 3h6l1 3 3 1 2 5-2 5-3 1-1 3H9l-1-3-3-1-2-5 2-5 3-1 1-3Z',
  copy: 'M9 9h11v12H9zM15 9V3H3v12h6',
  arrow: 'M5 12h14m-5-5 5 5-5 5',
  undo: 'M3 10h10a7 7 0 0 1 0 14M3 10l5-5M3 10l5 5',
  trash: 'M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7M14 10v7',
  check: 'M5 12l4 4L19 6',
  info: 'M12 11v6M12 7h.01M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z',
  book: 'M12 5c-3-2-7-2-10 0v15c3-2 7-2 10 0 3-2 7-2 10 0V5c-3-2-7-2-10 0Zm0 0v15',
  close: 'M6 6l12 12M18 6 6 18',
};
export default function Icon({ name, style }: { name: Name; style?: CSSProperties }) {
  return <svg aria-hidden="true" style={style} width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d={paths[name]} /></svg>;
}
