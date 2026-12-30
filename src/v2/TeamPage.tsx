import { Link, useParams } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';
import { useAccount } from '../account';
import { usePageLabel } from '../BackLink';
import type { SummaryMap } from '../competitions';
import { useSummaries } from '../data';
import { isFollowedTeam } from '../follow';
import { matchdayMatches } from '../matchday';
import { managerFor } from '../reference';
import { LEAGUES, type LeagueSlug, type Team } from '../types';
import { points, record } from '../ui';
import { bandFor, bandLabel, jfflCupAlive, REGULAR_SEASON_WEEKS, superbowlAlive, tableRank, trophyPath } from './tableBands';

function ordinal(value: number) {
  const teen = value % 100 >= 11 && value % 100 <= 13;
  const suffix = teen ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[value % 10] ?? 'th';
  return `${value}${suffix}`;
}

export function TeamLogo({ team, size = 34 }: { team: Pick<Team, 'name' | 'logoUrl'>; size?: number }) {
  const initials = team.name.split(/\s+/).filter(Boolean).slice(0, 2).map(word => word[0]?.toUpperCase()).join('');
  return <span className="v2-logo" aria-hidden="true" style={{ width: size, height: size, borderRadius: size / 2, fontSize: Math.round(size * .4) }}>{team.logoUrl ? <img src={team.logoUrl} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={event => { event.currentTarget.hidden = true; }} /> : null}<span>{initials}</span></span>;
}

function FollowButton({ slug, teamId, manager }: { slug: LeagueSlug; teamId: string; manager: string }) {
  const { configured, user, followed, setFollowed } = useAccount();
  if (!configured || !user) return null;
  const on = isFollowedTeam(followed, slug, teamId);
  return <button type="button" className={`v2-follow-button${on ? ' on' : ''}`} aria-pressed={on} onClick={() => { void setFollowed(on ? null : { key: `${slug}:${teamId}`, name: manager }); }}>{on ? '★ Following' : '☆ Follow'}</button>;
}

export function TeamPage2() {
  const { slug = '', teamId = '' } = useParams();
  const meta = LEAGUES.find(item => item.slug === slug);
  const manager = meta ? managerFor(meta.slug, teamId) : undefined;
  usePageLabel(manager?.manager ?? null);
  const summaries = useSummaries();
  if (!meta) return <p className="v2-empty">That league doesn’t exist.</p>;
  const state = summaries[meta.slug];
  const data = state.data;
  if (!data) return <p className="v2-empty">{state.error ? 'League data is temporarily unavailable.' : 'Loading…'}</p>;
  const team = data.teams.find(item => item.id === teamId);
  if (!team) return <p className="v2-empty">That team isn’t in {meta.name}.</p>;
  const board: SummaryMap = {};
  for (const league of LEAGUES) if (summaries[league.slug].data) board[league.slug] = summaries[league.slug].data!;
  const name = manager?.manager ?? team.name;
  const rank = tableRank(team);
  const band = bandFor(meta.slug, rank);
  const chip = trophyPath(meta.slug, band, superbowlAlive(data).has(team.id), jfflCupAlive(board).has(`${meta.slug}:${team.id}`));
  const matches = matchdayMatches(board, meta.slug, team.id);
  const results = (data.weeklyMatchups ?? []).filter(game => game.week < data.week && game.status === 'final' && (game.homeTeamId === team.id || game.awayTeamId === team.id))
    .map(game => {
      const home = game.homeTeamId === team.id;
      const mine = home ? game.homeScore : game.awayScore;
      const theirs = home ? game.awayScore : game.homeScore;
      const opponentId = home ? game.awayTeamId : game.homeTeamId;
      const opponent = opponentId ? data.teams.find(item => item.id === opponentId) : undefined;
      const result = mine == null || theirs == null ? '' : mine > theirs ? 'W' : mine < theirs ? 'L' : 'T';
      return { week: game.week, mine, theirs, opponentId, opponent, result };
    })
    .sort((a, b) => b.week - a.week);
  const best = Math.max(1, ...results.map(row => row.mine ?? 0));
  const chart = results.slice().sort((a, b) => a.week - b.week).filter(row => row.week <= REGULAR_SEASON_WEEKS || row.mine != null);
  return <div className="v2-page v2-team">
    <header className="v2-team-head">
      <TeamLogo team={team} size={64} />
      <div className="grow">
        <h1>{name}</h1>
        <span className="v2-muted">{team.name} · <Link className={`v2-league-name ${meta.slug}`} to={`/tables/${meta.slug}`}>{meta.name}</Link></span>
      </div>
      <FollowButton slug={meta.slug} teamId={team.id} manager={name} />
    </header>
    <div className="v2-stats">
      <div><strong>{rank ? ordinal(rank) : '—'}</strong><span>{meta.name}</span></div>
      <div><strong>{record(team)}</strong><span>Record</span></div>
      <div><strong>{points(team.pointsFor == null ? null : Math.round(team.pointsFor))}</strong><span>Points</span></div>
    </div>
    <div className="v2-team-path">
      <span className={`v2-band-pill ${band}`}>{band === 'up' ? '↑ ' : band === 'down' ? '↓ ' : ''}{bandLabel(meta.slug, band)}</span>
      {chip && <span className="v2-chip">{chip}</span>}
    </div>
    {matches.length > 0 && <section className="v2-stack tight" aria-label="This week">
      <h2 className="v2-h2">This week</h2>
      <div className="v2-week-tiles">{matches.map(match => {
        const right = match.right;
        const opponent = right ? board[right.slug]?.teams.find(item => item.id === right.teamId) : undefined;
        const total = (score: number | null, offset: number) => score == null ? (offset || null) : score + offset;
        const mine = total(match.left.score, match.left.offset);
        const theirs = right ? total(right.score, right.offset) : null;
        return <Link key={match.id} className="v2-card v2-week-tile" to={`/matchday/${meta.slug}/${team.id}`}>
          <span className="tile-head"><span className="v2-kicker">{match.label.replace(" · ", " ")}</span>{match.status === 'live' ? <span className="v2-live"><span aria-hidden="true" />Live</span> : <span className="v2-kicker">{match.status === 'final' ? 'Final' : 'Upcoming'}</span>}</span>
          <span className="v2-opp">{opponent && <TeamLogo team={opponent} size={24} />}vs {right?.manager ?? 'Bye'}</span>
          <span className="tile-score"><span className={mine != null && theirs != null && mine < theirs ? 'trail' : ''}>{points(mine)}</span>–<span className={mine != null && theirs != null && theirs < mine ? 'trail' : ''}>{points(theirs)}</span></span>
        </Link>;
      })}</div>
    </section>}
    {results.length > 0 && <section className="v2-stack tight" aria-label="Season">
      <h2 className="v2-h2">Season</h2>
      <div className="v2-card v2-weeks" role="img" aria-label={`Weekly scores: ${chart.map(row => `week ${row.week} ${points(row.mine)}`).join(', ')}`}>
        {chart.map(row => <span key={row.week} className={`wk ${row.result}`}><span className="v">{points(row.mine == null ? null : Math.round(row.mine))}</span><span className="bar" style={{ height: `${Math.max(4, ((row.mine ?? 0) / best) * 100)}%` }} /><span className="n">{row.week}</span></span>)}
      </div>
      <div className="v2-card v2-list">{results.map(row => <Link key={row.week} className="v2-leader v2-result" to={`/matchday/${meta.slug}/${team.id}?week=${row.week}`}>
        <span className="v2-wk">Wk {row.week}</span>
        <span className={`v2-wl ${row.result}`}>{row.result}</span>
        <span className="grow v2-opp">{row.opponent && <TeamLogo team={row.opponent} size={24} />}<span className="v2-opp-name">{row.opponentId ? managerFor(meta.slug, row.opponentId)?.manager ?? row.opponent?.name : 'Bye'}</span></span>
        <span className="v2-score-pair"><b>{points(row.mine == null ? null : Math.round(row.mine))}</b><span className="v2-muted"> – {points(row.theirs == null ? null : Math.round(row.theirs))}</span></span>
        <ChevronRight size={16} aria-hidden="true" />
      </Link>)}</div>
    </section>}
    <div className="v2-card v2-list">
      <Link className="v2-leader" to={`/league/${meta.slug}/team/${team.id}/roster`}><span className="grow v2-strong">Roster</span><ChevronRight size={18} aria-hidden="true" /></Link>
      <Link className="v2-leader" to={`/archive/managers/${encodeURIComponent(name)}`}><span className="grow v2-strong">{name}’s history</span><ChevronRight size={18} aria-hidden="true" /></Link>
      <Link className="v2-leader" to={`/cups/jffl/highlight/${encodeURIComponent(name)}`}><span className="grow v2-strong">JFFL Cup path</span><ChevronRight size={18} aria-hidden="true" /></Link>
    </div>
  </div>;
}
