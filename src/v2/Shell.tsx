import { Link, NavLink, useLocation } from 'react-router-dom';
import { MessageSquarePlus, Moon, Sun } from 'lucide-react';
import type { CSSProperties, ReactNode } from 'react';
import { AccountButton } from '../account';

type Tab = 'today' | 'tables' | 'jai' | 'history';

/** Which of the four tabs a page belongs to, or null when it is outside them. */
export function tabFor(pathname: string): Tab | null {
  if (pathname === '/feedback') return null;
  if (pathname.startsWith('/archive/ask')) return 'jai';
  if (pathname.startsWith('/archive') || pathname === '/history' || pathname.startsWith('/history/')) return 'history';
  if (/^\/(tables|playoffs|league|cups|summary|weekly|players)(\/|$)/.test(pathname)) return 'tables';
  return 'today';
}

const TABS: { id: Tab; to: string; label: string; icon: ReactNode }[] = [
  { id: 'today', to: '/', label: 'Today', icon: <path d="M3 12h4l3-8 4 16 3-8h4" /> },
  { id: 'tables', to: '/tables', label: 'Tables', icon: <><path d="M4 6h16M4 12h16M4 18h16" /><path d="M9 6v12" /></> },
  { id: 'jai', to: '/archive/ask', label: 'JAI', icon: <><path d="M4 5h16v11H9l-5 4z" /><path d="M9.5 9a2.5 2.5 0 1 1 3.2 2.4c-.5.2-.7.6-.7 1.1" /><path d="M12 14.5v.01" /></> },
  { id: 'history', to: '/archive', label: 'History', icon: <><path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0z" /><path d="M7 6H4a3 3 0 0 0 3 4M17 6h3a3 3 0 0 1-3 4" /></> },
];

function TabLinks({ className }: { className: string }) {
  const { pathname } = useLocation();
  const active = tabFor(pathname);
  return <>{TABS.map(tab => <NavLink key={tab.id} to={tab.to} end className={() => `${className}${active === tab.id ? ' active' : ''}`} aria-current={active === tab.id ? 'page' : undefined}>
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{tab.icon}</svg>
    <span>{tab.label}</span>
  </NavLink>)}</>;
}

export function TopBar({ dark, onTheme }: { dark: boolean; onTheme: () => void }) {
  const { pathname, search } = useLocation();
  return <header className="v2-top"><div className="v2-top-inner">
    <Link to="/" className="v2-brand" aria-label="JFFL home">JFFL</Link>
    <nav className="v2-top-nav" aria-label="Main"><TabLinks className="v2-top-link" /></nav>
    <div className="v2-top-tools">
      <Link to="/feedback" state={{ from: `${pathname}${search}` }} className="v2-icon-button" aria-label="Send feedback" title="Send feedback"><MessageSquarePlus size={19} /></Link>
      <button type="button" className="v2-icon-button" aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'} aria-pressed={dark} onClick={onTheme}>{dark ? <Sun size={19} /> : <Moon size={19} />}</button>
      <AccountButton />
    </div>
  </div></header>;
}

export function TabBar() {
  const { pathname } = useLocation();
  const active = tabFor(pathname);
  const position = TABS.findIndex(tab => tab.id === active);
  return <nav className="v2-tabs" aria-label="Main">
    {position >= 0 && <span className="v2-tabs-selected" style={{ '--position': position } as CSSProperties} aria-hidden="true" />}
    <TabLinks className="v2-tab" />
  </nav>;
}
