import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ChevronRight, Search } from 'lucide-react';
import { usePageLabel } from '../BackLink';
import { MANAGERS, TIMELINE } from '../reference';

const SECTIONS = [
  { to: '/archive/titles', title: 'Titles', detail: 'Every champion since 2002' },
  { to: '/archive/records', title: 'Record book', detail: 'Highs, lows and streaks' },
  { to: '/archive/rivals', title: 'Rivals', detail: 'Any two managers, head to head' },
  { to: '/archive/managers', title: 'Managers', detail: 'Careers and trophy cases' },
  { to: '/archive/draft', title: 'Draft', detail: 'Where titles get picked' },
  { to: '/archive/weeks', title: 'Every week', detail: 'This week in past seasons' },
  { to: '/archive/overview', title: 'By the numbers', detail: '25 seasons of scoring' },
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
      {SECTIONS.map(item => <Link key={item.to} className="v2-card v2-tile" to={item.to}><strong>{item.title}</strong><span className="v2-muted">{item.detail}</span></Link>)}
    </div>
    <Link className="v2-card v2-cta" to="/archive/ask"><span className="grow"><strong>Ask JAI</strong><span className="v2-muted">Any question about 25 seasons of JFFL</span></span><ChevronRight size={20} aria-hidden="true" /></Link>
    <Link className="v2-card v2-cta" to="/history"><span className="grow"><strong>This season’s trophies</strong><span className="v2-muted">Superbowl, cups and the trophy races</span></span><ChevronRight size={20} aria-hidden="true" /></Link>
    <section className="v2-stack tight" aria-label="25 seasons">
      <h2 className="v2-h2">25 seasons</h2>
      <ol className="v2-timeline">{TIMELINE.map(item => <li key={item.year}><span className="year">{item.year}</span><span><strong>{item.title}</strong><span className="v2-muted">{item.detail}</span></span></li>)}</ol>
    </section>
  </div>;
}
