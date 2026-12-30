import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowDown, ArrowUp, ChevronRight } from 'lucide-react';
import { useFollowed } from '../account';
import { PlayoffBanner } from './PlayoffsPage';
import { SideScroll } from './SideScroll';
import { usePageLabel } from '../BackLink';
import { buildCup, seasonOutlook, type CupId, type SummaryMap } from '../competitions';
import { useSummaries } from '../data';
import { isFollowedTeam } from '../follow';
import { managerFor } from '../reference';
import { LEAGUES, type LeagueSlug, type LeagueSummary, type Team } from '../types';
import { points, record } from '../ui';
import { allPlayRecords, bandFor, bandLabel, combinedTable, jfflCupAlive, nextSort, REGULAR_SEASON_WEEKS, sortTable, STANDINGS_SORT, superbowlAlive, tableRank, trophyPath, type Band, type SortKey, type TableSort } from './tableBands';

type View = LeagueSlug | 'combined';
const VIEWS: { id: View; label: string }[] = [
  { id: 'combined', label: 'Combined' },
  { id: 'premier', label: 'Premier' },
  { id: 'championship', label: 'Champ.' },
  { id: 'league-one', label: 'League One' },
];
const LEAGUE_NAME: Record<LeagueSlug, string> = { premier: 'Premier', championship: 'Championship', 'league-one': 'League One' };

function Logo({ team }: { team: Team }) {
  const initials = team.name.split(/\s+/).filter(Boolean).slice(0, 2).map(word => word[0]?.toUpperCase()).join('');
  return <span className="v2-logo" aria-hidden="true">{team.logoUrl ? <img src={team.logoUrl} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={event => { event.currentTarget.hidden = true; }} /> : null}<span>{initials}</span></span>;
}

function TeamCell({ slug, team, sub, chip, note }: { slug: LeagueSlug; team: Team; sub: string; chip?: string | null; note?: string | null }) {
  const followed = useFollowed();
  const on = isFollowedTeam(followed, slug, team.id);
  return <Link className={`v2-team${on ? ' mine' : ''}`} to={`/league/${slug}/team/${team.id}`}>
    <span className="v2-team-manager">{managerName(slug, team)}</span>
    <span className="v2-team-club">{sub}</span>
    {note && <span className="v2-team-note">{note}</span>}
    {chip && <span className="v2-chip-row"><span className="v2-chip">{chip}</span></span>}
  </Link>;
}

function SortHead({ id, label, className, sort, onSort }: { id: SortKey; label: string; className?: string; sort: TableSort; onSort: (sort: TableSort) => void }) {
  const active = sort.key === id;
  const Arrow = sort.descending ? ArrowDown : ArrowUp;
  return <th scope="col" className={className} aria-sort={active ? (sort.descending ? 'descending' : 'ascending') : undefined}>
    <button type="button" className="v2-sort" onClick={() => onSort(nextSort(sort, id))}>{label}{active && <Arrow size={11} strokeWidth={3} aria-hidden="true" />}</button>
  </th>;
}

function Head({ sort, onSort }: { sort: TableSort; onSort: (sort: TableSort) => void }) {
  const props = { sort, onSort };
  return <><colgroup><col className="c-rank" /><col className="c-team" /><col className="c-wl" /><col className="c-allplay" /><col className="c-pts" /></colgroup><thead><tr>
    <SortHead id="rank" label="#" className="c-rank" {...props} />
    <SortHead id="team" label="Team" className="c-team" {...props} />
    <SortHead id="record" label="W–L" className="c-num" {...props} />
    <SortHead id="allPlay" label="All-play" className="c-num c-allplay" {...props} />
    <SortHead id="points" label="Pts" className="c-num" {...props} />
  </tr></thead></>;
}

const managerName = (slug: LeagueSlug, team: Team) => managerFor(slug, team.id)?.manager ?? team.name;

function LeagueTable({ data, board }: { data: LeagueSummary; board: SummaryMap }) {
  const followed = useFollowed();
  const [sort, setSort] = useState(STANDINGS_SORT);
  const playoffs = data.week > REGULAR_SEASON_WEEKS;
  const sb = superbowlAlive(data);
  const cup = jfflCupAlive(board);
  const standings = data.teams.slice().sort((a, b) => (tableRank(a) ?? 99) - (tableRank(b) ?? 99));
  // Against this league only. The Combined table counts all 30 teams.
  const records = allPlayRecords(board, [data.slug]);
  const teams = sortTable(standings.map(team => ({ team, manager: managerName(data.slug, team), points: team.pointsFor, allPlay: records.get(`${data.slug}:${team.id}`) })), sort);
  // The up, stay and down headings only make sense while the teams are in standings order.
  const banded = sort.key === 'rank' || sort.key === 'record';
  let last: Band | null = null;
  return <div className="v2-card"><SideScroll className="v2-table-wrap" label={`${data.leagueName} table`}><table className="v2-table">
    <caption className="sr-only">{data.leagueName} table</caption>
    <Head sort={sort} onSort={setSort} />
    <tbody>{teams.flatMap(({ team, allPlay }) => {
      const rank = tableRank(team);
      const band = bandFor(data.slug, rank);
      const rows = [];
      if (banded && band !== last) {
        rows.push(<tr key={`band-${band}`} className={`v2-band ${band}`}><td colSpan={5}><span className="v2-band-label">{band === 'up' ? '↑ ' : band === 'down' ? '↓ ' : ''}{bandLabel(data.slug, band)}{!playoffs && <span className="v2-band-note"> if the season ended today</span>}</span></td></tr>);
        last = band;
      }
      const chip = trophyPath(data.slug, band, sb.has(team.id), cup.has(`${data.slug}:${team.id}`));
      const outlook = playoffs ? null : seasonOutlook(data.slug, team, data.teams);
      const mine = isFollowedTeam(followed, data.slug, team.id);
      rows.push(<tr key={team.id} className={`${band}${mine ? ' mine' : ''}`}>
        <td className="c-rank">{rank ?? '—'}</td>
        <td className="c-team"><div className="v2-team-line"><Logo team={team} /><TeamCell slug={data.slug} team={team} sub={team.name} chip={chip} note={outlook && outlook.label !== '—' ? [outlook.label, outlook.detail].filter(Boolean).join(' · ') : null} /></div></td>
        <td className="c-num strong">{record(team)}</td>
        <td className="c-num c-allplay">{allPlay ? record(allPlay) : '—'}</td>
        <td className="c-num">{points(team.pointsFor == null ? null : Math.round(team.pointsFor))}</td>
      </tr>);
      return rows;
    })}</tbody>
  </table></SideScroll></div>;
}

function CombinedTable({ board }: { board: SummaryMap }) {
  const followed = useFollowed();
  const [sort, setSort] = useState(STANDINGS_SORT);
  const records = allPlayRecords(board);
  const rows = sortTable(combinedTable(board).map(({ slug, team }, index) => ({ slug, team, rank: index + 1, manager: managerName(slug, team), points: team.pointsFor, allPlay: records.get(`${slug}:${team.id}`) })), sort);
  return <div className="v2-card"><SideScroll className="v2-table-wrap" label="All 30 teams as one league"><table className="v2-table">
    <caption className="sr-only">All 30 teams as one league</caption>
    <Head sort={sort} onSort={setSort} />
    <tbody>{rows.map(({ slug, team, rank, allPlay }) => <tr key={`${slug}-${team.id}`} className={isFollowedTeam(followed, slug, team.id) ? 'mine' : undefined}>
      <td className="c-rank">{rank}</td>
      <td className="c-team"><div className="v2-team-line"><Logo team={team} /><TeamCell slug={slug} team={team} sub={`${LEAGUE_NAME[slug]} · ${team.name}`} /></div></td>
      <td className="c-num strong">{record(team)}</td>
      <td className="c-num c-allplay">{allPlay ? record(allPlay) : '—'}</td>
      <td className="c-num">{points(team.pointsFor == null ? null : Math.round(team.pointsFor))}</td>
    </tr>)}</tbody>
  </table></SideScroll></div>;
}

function CupList({ board }: { board: SummaryMap }) {
  const week = Math.max(0, ...Object.values(board).map(data => data?.week ?? 0));
  return <div className="v2-card v2-list">{(['jffl', 'premier', 'championship', 'league-one'] as CupId[]).map(id => {
    const cup = buildCup(id, board);
    const round = cup.rounds.find(item => item.weeks.includes(week)) ?? cup.rounds.find(item => item.matches.some(match => match.status === 'waiting' || match.status === 'live')) ?? cup.rounds.at(-1);
    const line = cup.champion ? `Won by ${cup.champion.manager}` : round ? `${round.name} · ${round.weeks.length > 1 ? `weeks ${round.weeks.join('–')}` : `week ${round.weeks[0]}`}` : '';
    return <Link key={id} className="v2-leader" to={`/cups/${id}`}>
      <span className={`stripe ${id}`} aria-hidden="true" />
      <span className="grow"><span className="v2-strong">{cup.name}</span><span className="v2-muted">{line}</span></span>
      <ChevronRight size={18} aria-hidden="true" />
    </Link>;
  })}</div>;
}

export function TablesPage() {
  const { view: param } = useParams();
  const navigate = useNavigate();
  const view: View = VIEWS.some(item => item.id === param) ? param as View : 'premier';
  usePageLabel('Tables');
  const summaries = useSummaries();
  const board: SummaryMap = {};
  for (const meta of LEAGUES) if (summaries[meta.slug].data) board[meta.slug] = summaries[meta.slug].data!;
  const loaded = Object.values(board).filter((data): data is LeagueSummary => !!data);
  const done = Math.min(REGULAR_SEASON_WEEKS, Math.max(0, ...loaded.map(data => data.completedWeeks ?? data.week - 1)));
  const data = view === 'combined' ? null : board[view];
  return <div className="v2-page v2-tables">
    <div className="v2-title"><h1>Tables</h1><span className="v2-muted">{done ? `After week ${done}` : ''}</span></div>
    <div className="v2-tables-grid">
      <div className="v2-stack">
        <PlayoffBanner data={view === 'combined' ? board.premier : board[view]} />
        <div className="v2-segmented" role="group" aria-label="Table">
          {VIEWS.map(item => <button key={item.id} type="button" aria-pressed={view === item.id} onClick={() => navigate(`/tables/${item.id}`, { replace: true })}>{item.label}</button>)}
        </div>
        {view === 'combined' ? (loaded.length ? <CombinedTable board={board} /> : <p className="v2-empty">Loading…</p>) : data ? <LeagueTable key={data.slug} data={data} board={board} /> : <p className="v2-empty">{summaries[view].error ? 'This table is temporarily unavailable.' : 'Loading…'}</p>}
      </div>
      <aside className="v2-stack">
        <h2 className="v2-h2">Cups</h2>
        {loaded.length > 0 && <CupList board={board} />}
        <div className="v2-card v2-list">
          <Link className="v2-leader" to="/weekly"><span className="grow v2-strong">Weekly roundup</span><ChevronRight size={18} aria-hidden="true" /></Link>
          <Link className="v2-leader" to="/players"><span className="grow v2-strong">Players</span><ChevronRight size={18} aria-hidden="true" /></Link>
          <Link className="v2-leader" to="/history"><span className="grow v2-strong">This season’s trophies</span><ChevronRight size={18} aria-hidden="true" /></Link>
        </div>
      </aside>
    </div>
  </div>;
}
