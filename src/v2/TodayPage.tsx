import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';
import { useAccount, useFollowed } from '../account';
import { PlayoffBanner } from './PlayoffsPage';
import { usePageLabel } from '../BackLink';
import { buildCup, type CupId, type SummaryMap } from '../competitions';
import { useLive, useRosters, useSummaries } from '../data';
import { isFollowedTeam } from '../follow';
import { matchEvents, playLabel } from '../matchdayExtras';
import { matchChance, matchdayMatches, playerBoard, type MatchdayMatch, type MatchdaySide } from '../matchday';
import { projectedWinChance } from '../projections';
import { managerFor } from '../reference';
import { LEAGUES, type LeagueSlug, type LeagueSummary, type LiveEvent, type LiveGame, type RosteredPlayer } from '../types';
import { points, record } from '../ui';
import { REGULAR_SEASON_WEEKS } from './tableBands';

type Filter = 'all' | LeagueSlug;
const round = (value: number | null) => value == null ? null : Math.round(value);
const SHORT: Record<LeagueSlug, string> = { premier: 'Premier', championship: 'Champ.', 'league-one': 'League One' };
const ROUNDS = ['Quarterfinals', 'Semifinals', 'Final'];

const playDay = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'short' });
const playTime = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit', hour12: true });
const shortName = (name: string) => { const [first, ...rest] = name.split(' '); return rest.length && first.length > 2 && !first.includes('.') ? `${first[0]}. ${rest.join(' ')}` : name; };

export function stageLabel(week: number) {
  if (week <= REGULAR_SEASON_WEEKS) return 'Regular season';
  return `Playoffs · ${ROUNDS[week - REGULAR_SEASON_WEEKS - 1] ?? 'Final'}`;
}

function useBoard() {
  const summaries = useSummaries();
  const board: SummaryMap = {};
  for (const meta of LEAGUES) if (summaries[meta.slug].data) board[meta.slug] = summaries[meta.slug].data!;
  return board;
}

function teamName(board: SummaryMap, slug: LeagueSlug, teamId: string) {
  return board[slug]?.teams.find(team => team.id === teamId)?.name ?? '';
}

function toPlay(players: RosteredPlayer[] | null | undefined, side: MatchdaySide, games: Record<string, LiveGame>, now: number, week: number) {
  if (!players) return null;
  const starters = players.filter(player => player.teamId === side.teamId && player.group === 'starter');
  const board = playerBoard(starters, games, now, week);
  return board.playing.length + board.yet.reduce((sum, group) => sum + group.players.length, 0);
}

function HeroSide({ board, side, align }: { board: SummaryMap; side: MatchdaySide | null; align: 'left' | 'right' }) {
  if (!side) return <div className={`hero-side ${align}`}><span className="hero-name">Bye</span></div>;
  return <div className={`hero-side ${align}`}>
    <Link className="hero-name" to={`/league/${side.slug}/team/${side.teamId}`}>{side.manager}</Link>
    <span className="hero-club">{teamName(board, side.slug, side.teamId)}</span>
  </div>;
}

function HeroPlays({ events }: { events: (LiveEvent & { side: 'left' | 'right' })[] }) {
  if (!events.length) return null;
  return <section className="hero-plays" aria-label="Big plays">
    <span className="v2-kicker">Big plays</span>
    <ol>{events.slice(0, 2).map(event => {
      const change = event.points != null && event.points !== 0 ? `${event.points > 0 ? '+' : '−'}${points(Math.abs(event.points))}` : '';
      const who = <span className="play-who"><span className="play-name">{shortName(event.name)}</span><span className="play-what">{playLabel(event)}</span></span>;
      const pts = <span className="play-pts">{change}</span>;
      return <li key={`${event.side}-${event.playerId}-${event.play ?? event.t}`}>
        <span className="play-half">{event.side === 'left' && <>{who}{pts}</>}</span>
        <time className="play-when"><span>{playDay.format(event.t * 1000)}</span><span>{playTime.format(event.t * 1000).replace(/\s?[AP]M$/, '')}</span></time>
        <span className="play-half right">{event.side === 'right' && <>{pts}{who}</>}</span>
      </li>;
    })}</ol>
  </section>;
}

function HeroCard({ match, board, players, games, events, now }: {
  match: MatchdayMatch; board: SummaryMap; players: Partial<Record<LeagueSlug, RosteredPlayer[] | null>>;
  games: Record<string, LiveGame>; events: (slug: LeagueSlug) => LiveEvent[]; now: number;
}) {
  const left = match.left;
  const right = match.right;
  const total = (side: MatchdaySide | null) => side ? (side.score == null ? (side.offset || null) : side.score + side.offset) : null;
  const projected = (side: MatchdaySide | null) => side && side.projected != null ? side.projected + side.offset : null;
  const open = match.status !== 'final' && right != null;
  const chance = open ? matchChance(match, players, games, now) : null;
  // Until the rosters load the bar is empty, so a rough number never shows first and the card keeps its height.
  const chanceLoading = open && !chance && [left.slug, right.slug].some(slug => players[slug] === undefined);
  const leftTotal = total(left);
  const rightTotal = total(right);
  const leftPlay = toPlay(players[left.slug], left, games, now, match.week);
  const rightPlay = right ? toPlay(players[right.slug], right, games, now, match.week) : null;
  const kind = match.kind === 'league' ? `Your match · ${LEAGUES.find(item => item.slug === left.slug)?.name ?? ''}` : match.label;
  const plays = matchEvents([
    { key: left, side: 'left', events: events(left.slug) },
    ...(right ? [{ key: right, side: 'right' as const, events: events(right.slug) }] : []),
  ]);
  const leading = leftTotal != null && rightTotal != null ? leftTotal > rightTotal ? 'left' : rightTotal > leftTotal ? 'right' : null : null;
  return <article className="v2-hero">
    <Link className="hero-link" to={match.kind === 'league' ? `/matchday/${left.slug}/${left.teamId}` : match.href} aria-label={`${kind}: ${left.manager} ${points(leftTotal)}, ${right?.manager ?? 'Bye'} ${points(rightTotal)}`} />
    <div className="hero-head">
      <span className="v2-kicker">{kind}</span>
      {match.status === 'live' ? <span className="v2-live"><span aria-hidden="true" />Live</span> : <span className="v2-kicker">{match.status === 'final' ? 'Final' : 'Upcoming'}</span>}
    </div>
    <div className="hero-score">
      <HeroSide board={board} side={left} align="left" />
      <div className="hero-numbers">
        <span className={leading === 'right' ? 'trail' : ''}>{points(leftTotal)}</span>
        <span className={leading === 'left' ? 'trail' : ''}>{points(rightTotal)}</span>
      </div>
      <HeroSide board={board} side={right} align="right" />
    </div>
    {chance && <div className="hero-chance">
      <div className="hero-chance-text"><span>{chance.left}% to win</span><span className="v2-muted">{chance.right}%</span></div>
      <div className="v2-bar" role="img" aria-label={`Win chance ${chance.left} to ${chance.right}`}><span className="lead" style={{ width: `${chance.left}%` }} /><span style={{ width: `${chance.right}%` }} /></div>
    </div>}
    {chanceLoading && <div className="hero-chance" aria-hidden="true">
      <div className="hero-chance-text"><span>—</span><span className="v2-muted">—</span></div>
      <div className="v2-bar" />
    </div>}
    {match.status !== 'final' && <div className="hero-left">
      <div><strong>{leftPlay == null ? '—' : `${leftPlay} to play`}</strong><span>{points(round(projected(left)))} projected</span></div>
      {right && <div className="right"><strong>{rightPlay == null ? '—' : `${rightPlay} to play`}</strong><span>{points(round(projected(right)))} projected</span></div>}
    </div>}
    <HeroPlays events={plays} />
  </article>;
}

function FollowCard() {
  const { configured, ready, user, signIn } = useAccount();
  if (!configured) return null;
  return <div className="v2-card v2-follow">
    <strong>Your match goes here</strong>
    {user ? <span className="v2-muted">Pick your manager from the account menu.</span> : <button type="button" className="v2-button" disabled={!ready} onClick={() => { void signIn(); }}>Sign in to follow your team</button>}
  </div>;
}

function MatchRow({ data, matchup, followedOn, players, games, now }: { data: LeagueSummary; matchup: LeagueSummary['matchups'][number]; followedOn: boolean; players: Partial<Record<LeagueSlug, RosteredPlayer[] | null>>; games: Record<string, LiveGame>; now: number }) {
  const name = (id: string | null) => id ? managerFor(data.slug, id)?.manager ?? 'Team' : 'Bye';
  const rank = (id: string | null) => data.teams.find(team => team.id === id)?.rank ?? null;
  const status = data.weeklyMatchups?.find(item => item.week === data.week && item.homeTeamId === matchup.homeTeamId && item.awayTeamId === matchup.awayTeamId)?.status;
  const rowSide = (teamId: string | null, projected: number | null) => teamId ? { slug: data.slug, teamId, projected, offset: 0 } : null;
  const homeSide = rowSide(matchup.homeTeamId, matchup.homeProjected);
  const live = status === 'final' || !homeSide ? null : matchChance({ week: data.week, left: homeSide, right: rowSide(matchup.awayTeamId, matchup.awayProjected) }, players, games, now);
  // Rosters are large, so this page only loads the followed team's. Other leagues' bars come from the projections.
  const chance = status === 'final' ? null : live ? { home: live.left, away: live.right } : projectedWinChance(matchup.homeProjected, matchup.awayProjected);
  const home = matchup.homeScore;
  const away = matchup.awayScore;
  const lead = home != null && away != null ? home > away ? 'home' : away > home ? 'away' : null : null;
  return <Link className={`v2-match${followedOn ? ' mine' : ''}`} to={`/league/${data.slug}/match/${matchup.id}`}>
    <span className="m-name"><small>{rank(matchup.homeTeamId) ?? ''}</small>{name(matchup.homeTeamId)}</span>
    <span className={`m-score${lead === 'away' ? ' trail' : ''}`}>{points(home)}</span>
    <span className={`m-score right${lead === 'home' ? ' trail' : ''}`}>{points(away)}</span>
    <span className="m-name right">{name(matchup.awayTeamId)}<small>{rank(matchup.awayTeamId) ?? ''}</small></span>
    {chance && <span className="m-bar v2-bar thin" role="img" aria-label={`Win chance ${chance.home} to ${chance.away}`}><span className={chance.home >= chance.away ? 'lead' : ''} style={{ width: `${chance.home}%` }} /><span className={chance.away > chance.home ? 'lead' : ''} style={{ width: `${chance.away}%` }} /></span>}
  </Link>;
}

function CupRows({ board }: { board: SummaryMap }) {
  const followed = useFollowed();
  const week = Math.max(0, ...Object.values(board).map(data => data?.week ?? 0));
  const rows = (['jffl', 'premier', 'championship', 'league-one'] as CupId[]).flatMap(id => {
    const cup = buildCup(id, board);
    return cup.rounds.filter(round => round.weeks.includes(week)).map(round => ({ cup, round, leg: round.weeks.length > 1 ? `, leg ${round.weeks.indexOf(week) + 1}` : '' }));
  }).filter(item => item.round.matches.some(match => match.status !== 'bye'));
  return <>{rows.map(({ cup, round, leg }) => <section key={`${cup.id}-${round.name}`} className="v2-card v2-group" aria-label={cup.name}>
    <div className="v2-group-head"><span className="v2-kicker accent">{cup.name} · {round.name}{leg}</span></div>
    {round.matches.filter(match => match.status !== 'bye').map(match => {
      const mine = [match.a.participant, match.b.participant].some(person => person && isFollowedTeam(followed, person.slug, person.teamId));
      const lead = match.a.total != null && match.b.total != null ? match.a.total > match.b.total ? 'a' : match.b.total > match.a.total ? 'b' : null : null;
      return <Link key={match.id} className={`v2-match${mine ? ' mine' : ''}`} to={`/cups/${cup.id}/match/${match.id}`}>
        <span className="m-name">{match.a.participant?.manager ?? 'TBD'}</span>
        <span className={`m-score${lead === 'b' ? ' trail' : ''}`}>{points(match.a.total)}</span>
        <span className={`m-score right${lead === 'a' ? ' trail' : ''}`}>{points(match.b.total)}</span>
        <span className="m-name right">{match.b.participant?.manager ?? 'TBD'}</span>
      </Link>;
    })}
  </section>)}</>;
}

export function TodayPage() {
  usePageLabel('Today');
  const summaries = useSummaries();
  const followed = useFollowed();
  const board = useBoard();
  const loaded = Object.values(board).filter((data): data is LeagueSummary => !!data);
  const week = Math.max(0, ...loaded.map(data => data.week));
  const [filter, setFilter] = useState<Filter>('all');
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const timer = window.setInterval(() => setNow(Date.now()), 30_000); return () => window.clearInterval(timer); }, []);
  const [slug, teamId] = followed ? followed.key.split(':') as [LeagueSlug, string] : [null, null];
  const matches = slug && teamId ? matchdayMatches(board, slug, teamId) : [];
  const watch = [...new Set(matches.flatMap(match => [match.left.slug, match.right?.slug].filter((item): item is LeagueSlug => !!item)))];
  const rosters = useRosters(watch);
  const live = useLive(watch);
  const players = Object.fromEntries(watch.map(item => [item, rosters[item]?.data?.players ?? (rosters[item]?.error ? null : undefined)])) as Partial<Record<LeagueSlug, RosteredPlayer[] | null>>;
  const games = Object.assign({}, ...watch.map(item => live[item]?.data?.games ?? {})) as Record<string, LiveGame>;
  const events = (item: LeagueSlug) => { const rows = live[item]?.data?.events; return Array.isArray(rows) ? rows.filter(row => row && Array.isArray(row.parts) && typeof row.t === 'number') : []; };
  const shown = LEAGUES.filter(meta => filter === 'all' || meta.slug === filter);
  return <div className="v2-page v2-today">
    <div className="v2-title">
      <h1>{week ? `Week ${week}` : 'This week'}</h1>
      <span className="v2-muted">{week ? stageLabel(week) : 'Loading the leagues…'}</span>
    </div>
    <div className="v2-today-grid">
      <div className="v2-stack">
        {followed ? matches.map(match => <HeroCard key={match.id} match={match} board={board} players={players} games={games} events={events} now={now} />) : <FollowCard />}
        <PlayoffBanner data={slug ? board[slug] : board.premier} teamId={teamId} plain />
        <div className="v2-stack tight">
          <h2 className="v2-h2">Every match</h2>
          <div className="v2-segmented" role="group" aria-label="League">
            {(['all', ...LEAGUES.map(meta => meta.slug)] as Filter[]).map(item => <button key={item} type="button" aria-pressed={filter === item} onClick={() => setFilter(item)}>{item === 'all' ? 'All' : SHORT[item]}</button>)}
          </div>
        </div>
        {shown.map(meta => {
          const data = summaries[meta.slug].data;
          return <section key={meta.slug} className="v2-card v2-group" aria-label={meta.name}>
            <div className="v2-group-head"><span className={`v2-kicker league ${meta.slug}`}><span className="dot" aria-hidden="true" />{meta.name}</span>{data && <Link className="v2-link" to={`/tables/${meta.slug}`}>Table</Link>}</div>
            {data ? data.matchups.map(matchup => <MatchRow key={matchup.id} data={data} matchup={matchup} followedOn={isFollowedTeam(followed, meta.slug, matchup.homeTeamId) || isFollowedTeam(followed, meta.slug, matchup.awayTeamId)} players={players} games={games} now={now} />) : <p className="v2-empty">{summaries[meta.slug].error ? 'Scores are temporarily unavailable.' : 'Loading…'}</p>}
          </section>;
        })}
        {filter === 'all' && <CupRows board={board} />}
      </div>
      <aside className="v2-stack">
        <div className="v2-stack tight">
          <div className="v2-row-head"><h2 className="v2-h2">Top of the tables</h2><Link className="v2-link" to="/tables">All tables</Link></div>
          <div className="v2-card v2-list">
            {LEAGUES.map(meta => {
              const data = summaries[meta.slug].data;
              const top = data?.teams.find(team => team.rank === 1);
              return <Link key={meta.slug} className="v2-leader" to={`/tables/${meta.slug}`}>
                <span className={`stripe ${meta.slug}`} aria-hidden="true" />
                <span className="grow"><span className={`v2-league-name ${meta.slug}`}>{meta.name}</span><span className="v2-strong">{top ? managerFor(meta.slug, top.id)?.manager ?? top.name : '—'} {top && <span className="v2-muted">· {top.name}</span>}</span></span>
                <span className="v2-num">{top ? record(top) : ''}</span>
              </Link>;
            })}
          </div>
        </div>
        <Link className="v2-card v2-cta" to="/archive/ask">
          <span className="grow"><strong>Ask JAI</strong><span className="v2-muted">Any question about 25 seasons of JFFL</span></span>
          <ChevronRight size={20} aria-hidden="true" />
        </Link>
        <Link className="v2-card v2-cta" to="/weekly">
          <span className="grow"><strong>Weekly roundup</strong><span className="v2-muted">High scores, close calls and the wall of shame</span></span>
          <ChevronRight size={20} aria-hidden="true" />
        </Link>
      </aside>
    </div>
  </div>;
}
