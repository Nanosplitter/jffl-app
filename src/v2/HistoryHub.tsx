import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { BarChart3, CalendarDays, ChevronRight, FileText, LayoutGrid, MessageSquareText, Search, Swords, Trophy, Users, type LucideIcon } from 'lucide-react';
import { usePageLabel } from '../BackLink';
import { MANAGERS, TIMELINE } from '../reference';

const SECTIONS: { to: string; title: string; icon: LucideIcon }[] = [
  { to: '/archive/titles', title: 'Titles', icon: Trophy },
  { to: '/archive/records', title: 'Record book', icon: FileText },
  { to: '/archive/rivals', title: 'Rivals', icon: Swords },
  { to: '/archive/managers', title: 'Managers', icon: Users },
  { to: '/archive/draft', title: 'Draft', icon: LayoutGrid },
  { to: '/archive/weeks', title: 'Every week', icon: CalendarDays },
  { to: '/archive/overview', title: 'By the numbers', icon: BarChart3 },
  { to: '/history', title: 'This season’s trophies', icon: Trophy },
];

const NAMES = [...new Set(MANAGERS.map(item => item.manager))].sort((a, b) => a.localeCompare(b));

export function HistoryHub() {
  usePageLabel('History');
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const name = NAMES.find(item => item.toLowerCase() === query.trim().toLowerCase()) ?? NAMES.find(item => item.toLowerCase().startsWith(query.trim().toLowerCase()));
    if (query.trim() && name) navigate(`/archive/managers/${encodeURIComponent(name)}`);
  };
  return <div className="v2-page v2-history">
    <div className="v2-title"><h1>History</h1></div>
    <form className="v2-search" role="search" onSubmit={submit}>
      <Search size={18} aria-hidden="true" />
      <label className="sr-only" htmlFor="history-search">Find a manager</label>
      <input id="history-search" list="history-managers" placeholder="Find a manager" value={query} onChange={event => setQuery(event.target.value)} autoComplete="off" />
      <datalist id="history-managers">{NAMES.map(name => <option key={name} value={name} />)}</datalist>
    </form>
    <div className="v2-tiles">
      {SECTIONS.map(item => <Link key={item.to} className="v2-card v2-tile" to={item.to}><item.icon size={22} aria-hidden="true" /><strong>{item.title}</strong></Link>)}
    </div>
    <Link className="v2-card v2-cta v2-feature" to="/archive/ask"><MessageSquareText size={20} aria-hidden="true" /><strong className="grow">Ask JAI</strong><ChevronRight size={20} aria-hidden="true" /></Link>
    <section className="v2-stack tight" aria-label="25 seasons">
      <h2 className="v2-h2">25 seasons</h2>
      <ol className="v2-card v2-timeline">{TIMELINE.map(item => <li key={item.year}><span className="year">{item.year}</span><span><strong>{item.title}</strong><span className="v2-muted">{item.detail}</span></span></li>)}</ol>
    </section>
  </div>;
}
