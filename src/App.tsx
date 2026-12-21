import { lazy, Suspense, useEffect, useState } from 'react';
import { Link, NavLink, Navigate, Route, Routes, useLocation, useNavigate, useParams } from 'react-router-dom';
import { Activity, ArrowRight, ArrowUpRight, ChevronLeft, ChevronRight, ExternalLink, Search, Shield, Sun, Moon } from 'lucide-react';
import { AccountButton, FollowedNote, FollowPrompt, useFollowed } from './account';
import { pageContext, setAnalyticsTheme, startAnalytics, trackPage } from './analytics';
import { localPreview, useLive, useRosters, useSummaries } from './data';
import { isFollowedName, isFollowedTeam } from './follow';
import { LEAGUES, type LeagueSlug, type LeagueSummary, type LiveGame, type Matchup, type RosteredPlayer, type Team } from './types';
import { kickoffLabel } from './kickoff';
import { useRefreshNudge } from './nudge';
import { Fresh, OutlookCell, PointsBack, points, record, weeklyAverage } from './ui';
import { CupHubPage, CupMatchPage, CupPage, LeagueMatchPage, LeagueStandingsCard, SeasonPage, WeeklyPage, HistoryPage } from './CompetitionPages';
const ArchivePage = lazy(() => import('./HistoryExplorer').then(module => ({ default: module.ArchivePage })));
const RecordsPage = lazy(() => import('./HistoryExplorer').then(module => ({ default: module.RecordsPage })));
const TitlesPage = lazy(() => import('./HistoryExplorer').then(module => ({ default: module.TitlesPage })));
const RivalsPage = lazy(() => import('./HistoryExplorer').then(module => ({ default: module.RivalsPage })));
const ManagersPage = lazy(() => import('./HistoryExplorer').then(module => ({ default: module.ManagersPage })));
const ManagerArchivePage = lazy(() => import('./HistoryExplorer').then(module => ({ default: module.ManagerArchivePage })));
const AskPage = lazy(() => import('./AskHistory').then(module => ({ default: module.AskPage })));
const AskSharePage = lazy(() => import('./AskHistory').then(module => ({ default: module.AskSharePage })));
const AskSavedSharePage = lazy(() => import('./AskHistory').then(module => ({ default: module.AskSavedSharePage })));
const DraftPage = lazy(() => import('./HistoryExplorer').then(module => ({ default: module.DraftPage })));
const WeekHistoryPage = lazy(() => import('./HistoryExplorer').then(module => ({ default: module.WeekHistoryPage })));
const MatchdayPage = lazy(() => import('./MatchdayPage').then(module => ({ default: module.MatchdayPage })));
import { leagueInk, managerFor } from './reference';
import { RankMark, cupSeed } from './RankMark';
import { cupMatchChance } from './cupOdds';
import { buildCup, currentCupMatchesForTeam, playoffOutlook, scoringGaps, seasonOutlook, type CupId, type SummaryMap } from './competitions';
import { projectedWinChance } from './projections';
import { scoringLabel } from './scoring';
import { TeamIdentity } from './TeamIdentity';
import { finalsNote, finishedSeriesGames } from './finalsRematch';
import { useFinishedSeriesGames } from './useSeriesGames';
import { pointShare, TeamMatchSheet } from './TeamMatchSheet';
import { OpponentLabel, PlayerIdentity, PlayerLink, injuryLabel, injuryName } from './PlayerIdentity';
import { ScoreButton } from './ScoreButton';
import { DEFAULT_AVAILABLE_SORT, availableRows, comparePlayers, lineupSwaps, nextSort, rosterUpgrades, type LineupSwap, sortAvailable, type AvailableColumn, type ColumnSort, type PlayerSort, type Upgrade } from './freeAgents';
import { byeWeek } from './byeWeeks';
import { canStillSwing, closestListed, closestOpen, compareByLineup, pointsStillToPlay, slotLabel, slotsLabel } from './lineups';
import { BackTrail, SiteBack, usePageLabel } from './BackLink';
import { TabBar, TopBar } from './v2/Shell';
import { TodayPage } from './v2/TodayPage';
import { PlayoffsPage } from './v2/PlayoffsPage';
import { TablesPage } from './v2/TablesPage';
import { HistoryHub } from './v2/HistoryHub';
import { TeamLogo, TeamPage2 } from './v2/TeamPage';
import { RosterList } from './v2/RosterList';

const leagueMeta = (slug: string) => LEAGUES.find(league => league.slug === slug);
const teamLink = (slug: string, id: string) => `/league/${slug}/team/${id}`;

function LeagueMark({ slug, size = '' }: { slug: string; size?: string }) {
  const meta = leagueMeta(slug);
  return <span className={`league-mark ${slug} ${size}`} aria-hidden="true">{String(meta?.tier ?? '').padStart(2, '0')}</span>;
}

function Waiting({ error = false }: { error?: boolean }) {
  return <div className="waiting" role="status"><Activity size={24} /><strong>{error ? 'League data is temporarily unavailable' : 'Loading league data…'}</strong><span>{error ? 'The next scheduled update will try again.' : 'Getting the latest shared snapshot.'}</span></div>;
}

function Standings({ data, compact = false }: { data: LeagueSummary; compact?: boolean }) {
  const followed = useFollowed();
  const scoring = scoringGaps(data, data.teams);
  return <div className="table-scroll" tabIndex={0} role="region" aria-label={`${data.leagueName} standings`}><table className={`standings ${compact ? 'compact' : ''}`}><caption className="sr-only">{data.leagueName} standings</caption><thead><tr><th scope="col">#</th><th scope="col">Team</th><th scope="col">W–L</th>{!compact && <th className="outlook race-start" scope="col" title="Promotion, safety, and demotion with the games still left">Outlook</th>}{!compact && <th className="outlook" scope="col" title="Playoff spot with the games still left">Playoff</th>}<th scope="col">Points</th>{!compact && <th scope="col" title="Points back of the most-points leader">Pts back</th>}{!compact && <th scope="col">P. Against</th>}</tr></thead><tbody>{data.teams.map(team => {
    const on = isFollowedTeam(followed, data.slug, team.id);
    const gap = scoring.get(team.id);
    return <tr key={team.id} className={on ? 'followed' : undefined}><td className={team.rank === 1 ? 'rank first' : 'rank'}>{team.rank ?? '—'}</td><td><Link to={teamLink(data.slug, team.id)}><TeamIdentity className={leagueInk(data.slug)} team={team} /><FollowedNote on={on} /></Link></td><td className="numeric">{record(team)}</td>{!compact && <OutlookCell outlook={seasonOutlook(data.slug, team, data.teams)} className="race-start" />}{!compact && <OutlookCell outlook={playoffOutlook(team, data.teams)} />}<td className="numeric">{points(team.pointsFor)}</td>{!compact && <PointsBack back={gap?.back ?? null} role={gap?.role ?? 'unknown'} />}{!compact && <td className="numeric muted">{points(team.pointsAgainst)}</td>}</tr>;
  })}</tbody></table></div>;
}

function starterList(players: RosteredPlayer[], teamId: string) {
  return players.filter(player => player.teamId === teamId && player.group === 'starter').sort(compareByLineup);
}

function Lineup({ slug, teamId, players, week, scoring }: { slug: string; teamId: string | null; players: RosteredPlayer[]; week: number; scoring?: LeagueSummary['scoring'] }) {
  const followed = useFollowed();
  if (!teamId) return null;
  const starters = starterList(players, teamId);
  const on = isFollowedTeam(followed, slug, teamId);
  return <div><p className={`lineup-heading ${leagueInk(slug)} ${on ? 'followed-name' : ''}`}>{managerFor(slug, teamId)?.manager ?? 'Team'}<FollowedNote on={on} /></p>{starters.length ? <ul className="lineup">{starters.map(player => {
    const onBye = player.weekPoints == null && byeWeek(player.proTeam) === week;
    const yet = !onBye && player.weekPoints == null && player.projectedPoints != null;
    const when = onBye ? 'Bye' : yet ? kickoffLabel(player.kickoff) ?? 'Yet to play' : null;
    const explain = !yet && !onBye && (player.weekPoints != null || player.scoreLines != null || Object.keys(player.weekStats).length > 0);
    return <li key={player.id} className={yet || onBye ? 'yet-to-play' : ''}><PlayerLink player={player} injury={player.injuryStatus} /><span className="lineup-points"><ScoreButton player={player} value={points(player.weekPoints)} explain={explain} scoring={scoring} /><small>{onBye ? 'Bye' : when ? `${when} · proj ${points(player.projectedPoints)}` : player.projectedPoints != null ? `Proj ${points(player.projectedPoints)}` : ''}</small></span></li>;
  })}</ul> : <p className="empty-inline">No starters in this snapshot.</p>}</div>;
}

function MatchupCard({ matchup, data, compact = false, board = false, expanded = false, onToggle, lineup, className = '', to }: {
  matchup: Matchup; data: LeagueSummary; compact?: boolean; board?: boolean; expanded?: boolean; onToggle?: () => void;
  lineup?: { players: RosteredPlayer[] | null; loading: boolean; error: boolean }; className?: string; to?: string;
}) {
  const followed = useFollowed();
  const played = useFinishedSeriesGames();
  const home = data.teams.find(team => team.id === matchup.homeTeamId);
  const away = data.teams.find(team => team.id === matchup.awayTeamId);
  const status = data.weeklyMatchups?.find(item => item.week === data.week && item.homeTeamId === matchup.homeTeamId && item.awayTeamId === matchup.awayTeamId)?.status;
  const decided = status === 'final';
  const chance = decided ? null : projectedWinChance(matchup.homeProjected, matchup.awayProjected);
  const sides: [Team | undefined, string | null, number | null, number | null, number | null, number | null][] = [
    [away, matchup.awayTeamId, matchup.awayScore, matchup.awayProjected, matchup.homeScore, chance?.away ?? null],
    [home, matchup.homeTeamId, matchup.homeScore, matchup.homeProjected, matchup.awayScore, chance?.home ?? null],
  ];
  const sideName = (team: Team | undefined, teamId: string | null) => team ? (managerFor(data.slug, team.id)?.manager ?? team.name) : teamId ? 'Team' : 'Bye';
  const panelId = `lineup-${data.slug}-${matchup.id}`;
  const sideRow = (team: Team | undefined, score: number | null, projected: number | null, opponent: number | null, pct: number | null, index: number) => {
    const result = decided && score != null && opponent != null ? score > opponent ? 'Won' : score < opponent ? 'Lost' : 'Tie' : null;
    const manager = team ? managerFor(data.slug, team.id)?.manager ?? team.name : 'Bye';
    const on = team ? isFollowedTeam(followed, data.slug, team.id) : false;
    return <div className={`matchup-side ${index === 1 ? 'home' : 'away'}`} key={index}>
      {board && team?.logoUrl && <img className="matchup-logo" src={team.logoUrl} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={event => { event.currentTarget.hidden = true; }} />}
      <div className="matchup-team">{team ? (to ? <span className="matchup-name">{board ? <><span className={`board-manager ${leagueInk(data.slug)} ${on ? 'followed-name' : ''}`}><RankMark value={team.rank} />{manager}<FollowedNote on={on} /></span><small className="matchup-club">{team.name}</small></> : <><TeamIdentity className={leagueInk(data.slug)} team={team} mark={team.rank} /><FollowedNote on={on} /></>}</span> : <Link to={teamLink(data.slug, team.id)}>{board ? <><span className={`board-manager ${leagueInk(data.slug)} ${on ? 'followed-name' : ''}`}><RankMark value={team.rank} />{manager}<FollowedNote on={on} /></span><small className="matchup-club">{team.name}</small></> : <><TeamIdentity className={leagueInk(data.slug)} team={team} mark={team.rank} /><FollowedNote on={on} /></>}</Link>) : <span>Bye</span>}<strong className="score">{team ? points(score) : '—'}</strong>{team && !board && <small>{record(team)}</small>}{team && !decided && projected != null && <small className="proj-line">{board ? 'Proj' : 'Projected'} {points(projected)}{pct != null ? ` · ${pct}%` : ''}</small>}{team && result && <small className="proj-line">{result}</small>}</div>
    </div>;
  };
  const face = <>
    <div className="matchup-face">
      {sideRow(sides[0][0], sides[0][2], sides[0][3], sides[0][4], sides[0][5], 0)}
      {sideRow(sides[1][0], sides[1][2], sides[1][3], sides[1][4], sides[1][5], 1)}
    </div>
    {chance && <div className="win-bar" role="img" aria-label={`From ESPN projected totals. ${sideName(away, matchup.awayTeamId)} ${chance.away} percent. ${sideName(home, matchup.homeTeamId)} ${chance.home} percent.`}><span className={chance.away > chance.home ? 'favored' : ''} style={{ width: `${chance.away}%` }} /><span className={chance.home > chance.away ? 'favored' : ''} style={{ width: `${chance.home}%` }} /></div>}
  </>;
  const mine = isFollowedTeam(followed, data.slug, matchup.homeTeamId) || isFollowedTeam(followed, data.slug, matchup.awayTeamId);
  const history = finalsNote(sideName(sides[0][0], sides[0][1]), sideName(sides[1][0], sides[1][1]), 'latest', played);
  return <article className={`matchup ${compact ? 'compact' : ''} ${expanded ? 'open' : ''} ${mine ? 'followed' : ''} ${className}`}>
    {to ? <Link className="matchup-link" to={to}>{face}</Link> : face}
    {history && <Link className="finals-note" to={history.href}>{history.text}</Link>}
    {onToggle && <button className="matchup-toggle" aria-expanded={expanded} aria-controls={panelId} onClick={onToggle}>{expanded ? 'Hide starters' : 'Show starters'}<span className="sr-only"> for {sideName(away, matchup.awayTeamId)} versus {sideName(home, matchup.homeTeamId)}</span></button>}
    {expanded && <div id={panelId} className="matchup-lineup">{!lineup || (lineup.loading && !lineup.players) ? <p className="empty-inline">Loading starters…</p> : lineup.error && !lineup.players ? <p className="empty-inline">Starters are temporarily unavailable.</p> : <div className="lineup-sides"><Lineup slug={data.slug} teamId={matchup.awayTeamId} players={lineup.players ?? []} week={data.week} scoring={data.scoring} /><Lineup slug={data.slug} teamId={matchup.homeTeamId} players={lineup.players ?? []} week={data.week} scoring={data.scoring} /></div>}</div>}
  </article>;
}

function managerName(slug: LeagueSlug, id: string | null) {
  return managerFor(slug, id ?? '')?.manager ?? 'Team';
}

function standing(loaded: LeagueSummary[], slug: LeagueSlug, id: string | null) {
  if (!id) return null;
  return loaded.find(item => item.slug === slug)?.teams.find(team => team.id === id)?.rank ?? null;
}

function PulseMatch({ to, slug, leftId, leftScore, leftRank, rightId, rightScore, rightRank, margin, emphasize }: { to: string; slug: LeagueSlug; leftId: string | null; leftScore: number | null; leftRank?: number | null; rightId: string | null; rightScore: number | null; rightRank?: number | null; margin?: number; emphasize?: 'left' | 'margin' }) {
  const followed = useFollowed();
  const leftOn = isFollowedTeam(followed, slug, leftId);
  const rightOn = isFollowedTeam(followed, slug, rightId);
  return <li className={leftOn || rightOn ? 'followed' : undefined}><Link className="pulse-match" to={to}><span className={`pulse-match-name ${leagueInk(slug)} ${leftOn ? 'followed-name' : ''}`}><RankMark value={leftRank} />{managerName(slug, leftId)}<FollowedNote on={leftOn} /></span><span className={`pulse-match-score${emphasize === 'left' ? ' pulse-key' : ''}`}>{points(leftScore)}</span><span className="pulse-match-dot" aria-hidden="true">·</span><span className={`pulse-match-name ${leagueInk(slug)} ${rightOn ? 'followed-name' : ''}`}><RankMark value={rightRank} />{managerName(slug, rightId)}<FollowedNote on={rightOn} /></span><span className="pulse-match-score">{points(rightScore)}</span>{margin != null && <span className="pulse-match-gap" aria-label={`margin ${points(margin)}`}><span className="pulse-plusminus" aria-hidden="true">±</span><span className={emphasize === 'margin' ? 'pulse-key' : ''}>{points(margin)}</span></span>}</Link></li>;
}

function WeekPulse({ loaded }: { loaded: LeagueSummary[] }) {
  const followed = useFollowed();
  const week = Math.max(0, ...loaded.map(data => data.week));
  const matchups = loaded.flatMap(data => (data.weeklyMatchups ?? []).filter(item => item.week === week).map(item => ({ ...item, slug: data.slug })));
  const scores = matchups.flatMap(matchup => [
    matchup.homeTeamId != null && matchup.homeScore != null ? { slug: matchup.slug, id: matchup.homeTeamId, score: matchup.homeScore, matchId: matchup.id } : null,
    matchup.awayTeamId != null && matchup.awayScore != null ? { slug: matchup.slug, id: matchup.awayTeamId, score: matchup.awayScore, matchId: matchup.id } : null,
  ].filter((row): row is { slug: LeagueSlug; id: string; score: number; matchId: string } => row !== null)).sort((a, b) => b.score - a.score);
  const margins = matchups.filter(matchup => matchup.homeScore != null && matchup.awayScore != null).map(matchup => ({
    ...matchup, margin: Math.abs(matchup.homeScore! - matchup.awayScore!), open: true,
  }));
  if (!scores.some(row => row.score > 0)) return null;
  const high = scores[0];
  const top = scores.slice(0, 3).flatMap(row => {
    const matchup = matchups.find(item => item.slug === row.slug && (item.homeTeamId === row.id || item.awayTeamId === row.id));
    if (!matchup) return [];
    const leading = matchup.homeTeamId === row.id;
    return [{ row, to: `/league/${matchup.slug}/match/${matchup.id}`, opponentId: leading ? matchup.awayTeamId : matchup.homeTeamId, opponentScore: leading ? matchup.awayScore : matchup.homeScore }];
  });
  const close = closestOpen(margins);
  const closeRows = closestListed(margins);
  const club = scores.filter(row => row.score >= 100);
  const closeTo = close ? `/league/${close.slug}/match/${close.id}` : '/weekly';
  const highTo = top[0]?.to ?? '/weekly';
  return <nav className="week-pulse" aria-label="This week">
    <div className="pulse-cell">
      <Link className={`pulse-head${high && isFollowedTeam(followed, high.slug, high.id) ? ' followed' : ''}`} to={highTo}><p className="eyebrow">HIGH SCORER</p><strong className={`${leagueInk(high?.slug)} ${high && isFollowedTeam(followed, high.slug, high.id) ? 'followed-name' : ''}`}>{high ? managerName(high.slug, high.id) : '—'}<FollowedNote on={!!high && isFollowedTeam(followed, high.slug, high.id)} /></strong></Link>
      {top.length ? <ul className="pulse-rows">{top.map(({ row, to, opponentId, opponentScore }) => <PulseMatch key={`${row.slug}-${row.id}`} to={to} slug={row.slug} leftId={row.id} leftScore={row.score} leftRank={standing(loaded, row.slug, row.id)} rightId={opponentId} rightScore={opponentScore} rightRank={standing(loaded, row.slug, opponentId)} emphasize="left" />)}</ul> : <span>Awaiting scores</span>}
    </div>
    <div className="pulse-cell">
      <Link className="pulse-head" to={closeTo}><p className="eyebrow">CLOSEST MARGIN</p><strong>{close ? `${points(close.margin)} ${close.margin === 1 ? 'pt' : 'pts'}` : '—'}</strong></Link>
      {closeRows.length ? <ul className="pulse-rows pulse-margins">{closeRows.map(matchup => <PulseMatch key={`${matchup.slug}-${matchup.id}`} to={`/league/${matchup.slug}/match/${matchup.id}`} slug={matchup.slug} leftId={matchup.homeTeamId} leftScore={matchup.homeScore} leftRank={standing(loaded, matchup.slug, matchup.homeTeamId)} rightId={matchup.awayTeamId} rightScore={matchup.awayScore} rightRank={standing(loaded, matchup.slug, matchup.awayTeamId)} margin={matchup.margin} emphasize="margin" />)}</ul> : <span>Awaiting scores</span>}
    </div>
    <div className="pulse-cell">
      <Link className="pulse-head" to="/weekly"><p className="eyebrow">100+ CLUB</p><strong>{loaded.length ? club.length : '—'}</strong>{club.length ? <ul className="pulse-club">{club.map(row => { const on = isFollowedTeam(followed, row.slug, row.id); return <li key={`${row.slug}-${row.id}`} className={on ? 'followed' : undefined}><span className={`${leagueInk(row.slug)} ${on ? 'followed-name' : ''}`}>{managerName(row.slug, row.id)}<FollowedNote on={on} /></span><span className="pulse-club-score pulse-key">{points(row.score)}</span></li>; })}</ul> : <span>{scores.length ? 'None yet' : 'Awaiting scores'}</span>}</Link>
    </div>
  </nav>;
}

function CupStrip({ data, players, games }: { data: SummaryMap; players: Partial<Record<LeagueSlug, RosteredPlayer[] | null>>; games: Record<string, LiveGame> }) {
  const followed = useFollowed();
  const cups = (['jffl', 'premier', 'championship', 'league-one'] as CupId[]).map(id => {
    const cup = buildCup(id, data);
    const round = cup.rounds.find(item => item.matches.some(match => ['live', 'tied', 'unavailable'].includes(match.status))) ?? cup.rounds.find(item => item.matches.some(match => match.status === 'waiting')) ?? cup.rounds.at(-1)!;
    const live = round.matches.filter(match => match.status === 'live' && match.a.total != null && match.b.total != null).map(match => {
      const sideLeft = (slug: LeagueSlug | undefined, teamId: string | undefined) => slug && teamId ? pointsStillToPlay(players[slug], teamId, games) : 0;
      const homeLeft = sideLeft(match.a.participant?.slug, match.a.participant?.teamId);
      const awayLeft = sideLeft(match.b.participant?.slug, match.b.participant?.teamId);
      return { match, margin: Math.abs(match.a.total! - match.b.total!), open: canStillSwing(match.a.total!, match.b.total!, homeLeft, awayLeft) };
    });
    const focus = closestOpen(live)?.match;
    const championOn = !!cup.champion && (isFollowedName(followed, cup.champion.manager) || isFollowedTeam(followed, cup.champion.slug, cup.champion.teamId));
    const quiet = focus ? null : cup.champion ? <><span className={`${leagueInk(cup.champion.slug)} ${championOn ? 'followed-name' : ''}`}>{cup.champion.manager}<FollowedNote on={championOn} /></span> · Champion</> : 'Bracket';
    return { cup, round, focus, quiet };
  });
  return <section className="home-cups"><div className="panel-section-title"><h3>Cups</h3><Link to="/cups">All brackets</Link></div><div className="home-cup-row">{cups.map(({ cup, round, focus, quiet }) => <div key={cup.id} className="home-cup"><Link className="home-cup-title" to={`/cups/${cup.id}`}><p className="eyebrow">{round.name} · {round.weeks.length > 1 ? `Weeks ${round.weeks.join('+')}` : `Week ${round.weeks[0]}`}</p><strong className={leagueInk(cup.id)}><span className="home-cup-name">{cup.name}</span><ArrowUpRight size={15} aria-hidden="true" /></strong></Link>{focus ? <Link className="home-cup-line" to={`/cups/${cup.id}/match/${focus.id}`}><span className="home-cup-kicker">Closest</span><span className={`${leagueInk(focus.a.participant?.slug)} ${focus.a.participant && isFollowedTeam(followed, focus.a.participant.slug, focus.a.participant.teamId) ? 'followed-name' : ''}`}><RankMark value={cupSeed(cup.id, focus.a.participant)} />{focus.a.participant?.manager ?? 'TBD'}<FollowedNote on={!!focus.a.participant && isFollowedTeam(followed, focus.a.participant.slug, focus.a.participant.teamId)} /></span> {points(focus.a.total)} · <span className={`${leagueInk(focus.b.participant?.slug)} ${focus.b.participant && isFollowedTeam(followed, focus.b.participant.slug, focus.b.participant.teamId) ? 'followed-name' : ''}`}><RankMark value={cupSeed(cup.id, focus.b.participant)} />{focus.b.participant?.manager ?? 'TBD'}<FollowedNote on={!!focus.b.participant && isFollowedTeam(followed, focus.b.participant.slug, focus.b.participant.teamId)} /></span> {points(focus.b.total)}</Link> : <span className="home-cup-line">{quiet}</span>}</div>)}</div></section>;
}

function FollowedMatchdayStrip() {
  const followed = useFollowed();
  const summaries = useSummaries();
  if (!followed) return null;
  const [slug, teamId] = followed.key.split(':') as [LeagueSlug, string];
  const data = summaries[slug]?.data;
  if (!data) return null;
  const matchup = data.matchups.find(item => item.homeTeamId === teamId || item.awayTeamId === teamId);
  if (!matchup) return null;
  const home = matchup.homeTeamId === teamId;
  const mine = home ? matchup.homeScore : matchup.awayScore;
  const theirs = home ? matchup.awayScore : matchup.homeScore;
  const oppId = home ? matchup.awayTeamId : matchup.homeTeamId;
  const opponent = oppId ? managerFor(slug, oppId)?.manager ?? 'Opponent' : 'Bye';
  return <Link className="matchday-strip" to="/matchday"><span><span className="eyebrow">Your matchday</span><strong className={`${leagueInk(slug)} followed-name`}>{followed.name} {points(mine)}<FollowedNote on /></strong><span className="muted"> · {opponent}{oppId ? ` ${points(theirs)}` : ''}</span></span><ArrowUpRight size={16} aria-hidden="true" /></Link>;
}

function Overview() {
  usePageLabel('Home');
  const summaries = useSummaries();
  const loaded = Object.values(summaries).map(state => state.data).filter((data): data is LeagueSummary => !!data);
  const [openKey, setOpenKey] = useState<string | null>(null);
  const rosters = useRosters(LEAGUES.map(meta => meta.slug));
  const live = useLive(LEAGUES.map(meta => meta.slug));
  const players = Object.fromEntries(LEAGUES.map(meta => [meta.slug, rosters[meta.slug]?.data?.players ?? null])) as Partial<Record<LeagueSlug, RosteredPlayer[] | null>>;
  const games = Object.assign({}, ...LEAGUES.map(meta => live[meta.slug]?.data?.games ?? {})) as Record<string, LiveGame>;
  const board: SummaryMap = {};
  for (const meta of LEAGUES) if (summaries[meta.slug].data) board[meta.slug] = summaries[meta.slug].data!;
  return <><section className="page-intro"><div><p className="eyebrow">SEASON 25 <span>/</span> 2026 <span>/</span> WEEK {loaded[0]?.week ?? '—'}</p><h1>The leagues</h1><p className="intro-copy">Three leagues. One JFFL.</p></div></section>
    <FollowedMatchdayStrip />
    <WeekPulse loaded={loaded} />
    <nav className="overview-links" aria-label="More from JFFL"><Link to="/weekly">Weekly roundup<ArrowUpRight size={14}/></Link><Link to="/history">Trophies & history<ArrowUpRight size={14}/></Link></nav>
    {loaded.length > 0 && <CupStrip data={board} players={players} games={games} />}
    <div className="home-leagues">{LEAGUES.map(meta => { const state = summaries[meta.slug]; const roster = rosters[meta.slug]; const teams = state.data ? state.data.teams.slice().sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99)) : []; return <section className={`home-league ${meta.slug}`} key={meta.slug}>{state.data ? <LeagueStandingsCard meta={meta} teams={teams} updated={state.data} error={state.error} /> : <Waiting error={state.error} />}{state.data && <div className="mini-matchups">{state.data.matchups.map(matchup => { const key = `${meta.slug}:${matchup.id}`; const open = openKey === key; return <MatchupCard key={matchup.id} matchup={matchup} data={state.data!} compact board to={`/league/${meta.slug}/match/${matchup.id}`} expanded={open} onToggle={() => setOpenKey(open ? null : key)} lineup={open ? { players: roster?.data?.players ?? null, loading: roster?.loading ?? true, error: roster?.error ?? false } : undefined} />; })}</div>}</section>; })}</div>
  </>;
}

function LeaguePage() {
  const { slug = '' } = useParams();
  const meta = leagueMeta(slug);
  usePageLabel(meta?.name ?? null);
  const summaries = useSummaries();
  if (!meta) return <NotFound />;
  const state = summaries[meta.slug];
  return <><section className="page-intro league-intro"><div className="league-title"><LeagueMark slug={slug} size="large" /><div><p className="eyebrow">JFFL <span>/</span> 2026 SEASON</p><h1>{meta.name}</h1></div></div><a className="button secondary" href={`https://fantasy.espn.com/football/league?leagueId=${meta.espnId}`} target="_blank" rel="noreferrer">View on ESPN<ExternalLink size={14} /></a></section>{state.data ? <div className="league-layout" data-matchups={state.data.matchups.length}><div className="section-heading"><div><h2>Week {state.data.week} scoreboard</h2></div><Fresh data={state.data} error={state.error} /></div>{(() => { const matchups = state.data!.matchups; const card = (matchup: Matchup, className = '') => <MatchupCard key={matchup.id} className={className} matchup={matchup} data={state.data!} to={`/league/${meta.slug}/match/${matchup.id}`} />; const standings = <section className="surface standings-panel"><div className="surface-heading"><h2>Standings</h2><Link to={`/players/${slug}`}>Browse players</Link></div><Standings data={state.data!} /></section>; const scoring = <section className="surface scoring"><div className="surface-heading"><h2>Scoring</h2></div>{state.data!.scoring.length ? <dl>{state.data!.scoring.map((item, index) => <div key={index}><dt>{scoringLabel(item.name)}</dt><dd>{points(item.points)}</dd></div>)}</dl> : <p className="muted">Scoring details are not supplied.</p>}</section>; return matchups.length === 5 ? <><div className="board-main">{card(matchups[0])}{card(matchups[1])}{card(matchups[3], 'slot-3')}{card(matchups[4], 'slot-4')}{standings}</div><div className="board-side">{card(matchups[2], 'slot-2')}{scoring}</div></> : <>{matchups.map(matchup => card(matchup))}{standings}{scoring}</>; })()}</div> : <Waiting error={state.error} />}</>;
}

const STAT_ORDER = ['Pass attempts', 'Completions', 'Pass yards', 'Pass TD', 'Interceptions', 'Rush attempts', 'Rush yards', 'Rush TD', 'Receptions', 'Rec yards', 'Rec TD', 'Targets', 'Fumbles', 'Fumbles lost', 'Field goals', 'Extra points', 'Defensive TD', 'Defensive INT', 'Fumble recoveries', 'Safeties', 'Sacks', 'Points allowed', 'Yards allowed'];

function statKeys(player: RosteredPlayer) {
  const rank = (name: string) => { const index = STAT_ORDER.indexOf(name); return index === -1 ? STAT_ORDER.length : index; };
  return [...new Set([...Object.keys(player.weekStats), ...Object.keys(player.seasonStats)])].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
}

function PlayerTable({ players, slug, teams, showSlot = true, week, scoring }: { players: RosteredPlayer[]; slug: LeagueSlug; teams?: Team[]; showSlot?: boolean; week?: number; scoring?: LeagueSummary['scoring'] }) {
  const [openId, setOpenId] = useState<string | null>(null);
  const columns = 7 + (teams ? 1 : 0) + (showSlot ? 1 : 0);
  return <div className="table-scroll"><table className="player-table"><caption className="sr-only">Rostered players and fantasy statistics</caption><thead><tr><th scope="col">Player</th>{teams && <th scope="col">Fantasy team</th>}{showSlot && <th className="col-slot" scope="col">Slot</th>}<th scope="col">Bye</th><th scope="col">Week pts</th><th scope="col">Proj</th><th className="col-season" scope="col">Season</th><th className="col-avg" scope="col">Avg</th><th scope="col"><span className="sr-only">Statistics</span></th></tr></thead><tbody>{players.flatMap(player => {
    const id = `${player.teamId}-${player.id}`;
    const open = openId === id;
    const keys = statKeys(player);
    const showWeek = keys.some(key => player.weekStats[key] != null);
    const bye = byeWeek(player.proTeam);
    const onBye = bye != null && bye === week;
    const explain = !onBye && (player.weekPoints != null || player.scoreLines != null || Object.keys(player.weekStats).length > 0);
    return [<tr key={id}><td><PlayerLink player={player} injury={player.injuryStatus} /></td>{teams && <td><Link className={leagueInk(slug)} to={teamLink(slug, player.teamId)}>{teams.find(team => team.id === player.teamId) ? <TeamIdentity team={teams.find(team => team.id === player.teamId)!} /> : '—'}</Link></td>}{showSlot && <td className="col-slot"><span className="slot">{slotLabel(player.slot)}</span></td>}<td className={`numeric${onBye ? ' bye-now' : ''}`}>{bye ?? '—'}{onBye ? <span className="sr-only">, this week</span> : null}</td><td className="numeric emphasis"><ScoreButton player={player} value={points(player.weekPoints)} explain={explain} scoring={scoring} /></td><td className="numeric muted">{points(player.projectedPoints)}</td><td className="numeric col-season">{points(player.seasonPoints)}</td><td className="numeric col-avg">{points(player.averagePoints)}</td><td><button type="button" className="stat-toggle" aria-expanded={open} aria-label={`Statistics for ${player.name}`} onClick={() => setOpenId(open ? null : id)}>Stats</button></td></tr>,
      open ? <tr key={`${id}-stats`} className="stat-row"><td colSpan={columns}>{keys.length ? <table className="stat-panel"><thead><tr><th>Statistic</th>{showWeek && <th>Week</th>}<th>Season</th></tr></thead><tbody>{keys.map(key => <tr key={key}><th>{key}</th>{showWeek && <td>{points(player.weekStats[key])}</td>}<td>{points(player.seasonStats[key])}</td></tr>)}</tbody></table> : <p className="empty-inline">Stats are not available yet.</p>}</td></tr> : null];
  })}</tbody></table></div>;
}

function TeamPage() {
  const followed = useFollowed();
  const { slug = '', teamId = '' } = useParams();
  const meta = leagueMeta(slug);
  const summaries = useSummaries();
  const rosters = useRosters(LEAGUES.map(item => item.slug));
  usePageLabel(meta ? managerFor(meta.slug, teamId)?.manager ?? null : null);
  if (!meta) return <NotFound />;
  const summaryState = summaries[meta.slug];
  const data = summaryState.data;
  const roster = rosters[meta.slug];
  if (!data) return <Waiting error={summaryState.error} />;
  const team = data.teams.find(item => item.id === teamId);
  if (!team) return <NotFound />;
  const profile = managerFor(meta.slug, teamId);
  const matchup = data.matchups.find(item => item.homeTeamId === teamId || item.awayTeamId === teamId);
  const board: SummaryMap = {};
  for (const league of LEAGUES) if (summaries[league.slug].data) board[league.slug] = summaries[league.slug].data!;
  const played = finishedSeriesGames(board);
  const cupMatches = currentCupMatchesForTeam(board, meta.slug, teamId);
  const players = roster?.data?.players.filter(player => player.teamId === teamId) ?? [];
  const mismatched = roster?.data && roster.data.updatedAt !== data.updatedAt;
  return <>
    <section className="page-intro">
      <div>
        <p className="eyebrow">{meta.name.toUpperCase()} <span>/</span> TEAM</p>
        <h1 className="team-page-name"><TeamIdentity className={leagueInk(meta.slug)} team={team} /></h1>
      </div>
      <span className="big-rank">#{team.rank ?? '—'}</span>
    </section>
    <div className="team-page">
      <p className="team-fresh"><Fresh data={data} error={summaryState.error || !!roster?.error || !!mismatched} /></p>
      {profile && <div className="manager-profile">
        <strong>Manager: <span className={`${leagueInk(meta.slug)} ${isFollowedTeam(followed, meta.slug, teamId) ? 'followed-name' : ''}`}>{profile.manager}<FollowedNote on={isFollowedTeam(followed, meta.slug, teamId)} /></span></strong>
        <span>{profile.seasons} {profile.seasons === 1 ? 'season' : 'seasons'} · {profile.trophies} historical trophies</span>
        <Link to={`/matchday/${meta.slug}/${teamId}`}>Matchday<ArrowUpRight size={14}/></Link>
        <Link to={`/cups/jffl/highlight/${encodeURIComponent(profile.manager)}`}>JFFL Cup · seed {profile.jfflSeed}<ArrowUpRight size={14}/></Link>
        <Link to={`/cups/${meta.slug}/highlight/${encodeURIComponent(profile.manager)}`}>League Cup · seed {profile.leagueSeed}<ArrowUpRight size={14}/></Link>
      </div>}
      <div className="team-metrics">
        <Metric label="Record" value={record(team)} />
        <Metric label="Points for" value={points(team.pointsFor)} />
        <Metric label="Points against" value={points(team.pointsAgainst)} />
        <Metric label="Per week" value={points(weeklyAverage(team))} />
      </div>
      {(matchup || cupMatches.length > 0) && <section className="team-matchup">
        <div className="section-heading"><h2>Matches</h2></div>
        <div className="team-match-list">
          {matchup && (() => {
            const decided = data.weeklyMatchups?.find(item => item.week === data.week && item.homeTeamId === matchup.homeTeamId && item.awayTeamId === matchup.awayTeamId)?.status === 'final';
            const chance = decided ? null : projectedWinChance(matchup.homeProjected, matchup.awayProjected);
            const share = pointShare(matchup.awayScore, matchup.homeScore);
            const bar = chance ? { left: chance.away, right: chance.home, label: `From ESPN projected totals. Away ${chance.away} percent. Home ${chance.home} percent.` } : share ? { ...share, label: `Away ${share.left} percent of the scored points. Home ${share.right} percent.` } : null;
            const leagueSide = (teamId: string | null, score: number | null, projected: number | null, opponent: number | null) => {
              const sideTeam = teamId ? data.teams.find(item => item.id === teamId) : undefined;
              const manager = sideTeam ? managerFor(meta.slug, sideTeam.id)?.manager ?? sideTeam.name : 'Bye';
              const result = decided && score != null && opponent != null ? score > opponent ? 'Won' : score < opponent ? 'Lost' : 'Tie' : null;
              const note = !sideTeam ? '' : !decided && projected != null ? `${record(sideTeam)} · Proj ${points(projected)}` : result ? `${record(sideTeam)} · ${result}` : record(sideTeam);
              return { key: teamId ?? 'bye', logoUrl: sideTeam?.logoUrl, name: manager, mark: sideTeam?.rank, league: sideTeam ? meta.slug : null, detail: sideTeam?.name ?? 'Bye', score: sideTeam ? points(score) : '—', note };
            };
            const awaySide = leagueSide(matchup.awayTeamId, matchup.awayScore, matchup.awayProjected, matchup.homeScore);
            const homeSide = leagueSide(matchup.homeTeamId, matchup.homeScore, matchup.homeProjected, matchup.awayScore);
            return <TeamMatchSheet label={`Week ${data.week} · League`} status={decided ? 'Final' : undefined} to={`/league/${meta.slug}/match/${matchup.id}`} bar={bar} history={finalsNote(awaySide.name, homeSide.name, 'latest', played)} sides={[awaySide, homeSide]} />;
          })()}
          {cupMatches.map(item => {
            const status = item.match.status === 'tied' ? 'Old fashioned duel' : item.match.status === 'live' && item.match.replay ? 'Replay week' : { bye: 'Bye', waiting: '', live: '', final: 'Final', unavailable: 'Scores pending' }[item.match.status];
            const crossLeague = item.cupId === 'jffl';
            const share = item.match.status === 'bye' ? null : pointShare(item.match.a.total, item.match.b.total);
            const open = item.match.status === 'live' || item.match.status === 'waiting';
            const rosterPlayers = Object.fromEntries(LEAGUES.map(league => [league.slug, rosters[league.slug]?.data?.players ?? null])) as Partial<Record<LeagueSlug, RosteredPlayer[] | null>>;
            const pending = open && [item.match.a.participant, item.match.b.participant].some(participant => participant && !rosters[participant.slug]?.data && !rosters[participant.slug]?.error);
            const chance = open && !pending ? cupMatchChance(item.match, board, rosterPlayers) : null;
            const odds = chance && chance !== 'level' ? chance : null;
            const cupSide = (side: typeof item.match.a) => {
              const participant = side.participant;
              const sideTeam = participant ? board[participant.slug]?.teams.find(team => team.id === participant.teamId) : undefined;
              const leagueName = participant ? leagueMeta(participant.slug)?.name.replace(/ League$/, '') : '';
              const legs = item.weeks.length > 1 && item.match.status !== 'bye' ? item.weeks.map((week, legIndex) => `W${week} ${points(side.legs[legIndex])}`).join(' · ') : '';
              return {
                key: participant?.key ?? side.label,
                logoUrl: sideTeam?.logoUrl,
                name: participant?.manager ?? (item.match.status === 'bye' ? 'Bye' : 'TBD'),
                mark: cupSeed(item.cupId, participant),
                league: participant?.slug,
                detail: participant ? `${crossLeague && leagueName ? `${leagueName} · ` : ''}${sideTeam?.name ?? 'Team'}` : side.label || 'TBD',
                score: item.match.status === 'bye' ? '—' : points(side.total),
                note: legs,
                winner: !!participant && participant.key === item.match.winner?.key,
              };
            };
            return <TeamMatchSheet key={`${item.cupId}-${item.match.id}`} label={`${item.cupName} · ${item.roundName}`} status={status || undefined} to={`/cups/${item.cupId}/match/${item.match.id}`} note={odds ? `${odds.left}% – ${odds.right}% chance to advance` : chance === 'level' ? 'Level, with both lineups done' : undefined} history={finalsNote(item.match.a.participant?.manager ?? '', item.match.b.participant?.manager ?? '', 'latest', played)} bar={odds ? { left: odds.left, right: odds.right, label: `${item.match.a.participant?.manager ?? 'Away'} has a ${odds.left} percent chance to advance. ${item.match.b.participant?.manager ?? 'Home'} has a ${odds.right} percent chance to advance.` } : share ? { ...share, label: `${item.match.a.participant?.manager ?? 'Away'} ${share.left} percent of the scored points. ${item.match.b.participant?.manager ?? 'Home'} ${share.right} percent.` } : null} sides={[cupSide(item.match.a), cupSide(item.match.b)]} />;
          })}
        </div>
      </section>}
      <div className="team-roster">
        <div className="section-heading"><h2>Roster</h2></div>
        {roster?.data ? <>
          {mismatched && <p className="notice">Roster and scoreboard snapshots are catching up. Their update times are shown separately.</p>}
          {(['starter', 'bench', 'ir'] as const).map(group => {
            const entries = players.filter(player => player.group === group).sort(compareByLineup);
            return <section className="surface roster-section" key={group}>
              <div className="surface-heading"><h3>{group === 'starter' ? 'Starters' : group === 'bench' ? 'Bench' : 'Injured reserve'}</h3></div>
              {entries.length ? <PlayerTable players={entries} slug={meta.slug} week={data.week} scoring={data.scoring} /> : <p className="empty-inline">No players in this section.</p>}
            </section>;
          })}
        </> : <Waiting error={roster?.error} />}
        {roster?.data && <UpgradeList upgrades={rosterUpgrades(players, roster.data.freeAgents)} swaps={lineupSwaps(players, Date.now())} slug={meta.slug} ready={Array.isArray(roster.data.freeAgents)} />}
      </div>
    </div>
  </>;
}

function RosterPage() {
  const { slug = '', teamId = '' } = useParams();
  const meta = leagueMeta(slug);
  const summaries = useSummaries();
  const rosters = useRosters(meta ? [meta.slug] : []);
  const live = useLive(meta ? [meta.slug] : []);
  usePageLabel(meta ? `${managerFor(meta.slug, teamId)?.manager ?? 'Team'} roster` : null);
  if (!meta) return <NotFound />;
  const data = summaries[meta.slug].data;
  const roster = rosters[meta.slug];
  if (!data || !roster?.data) return <Waiting error={summaries[meta.slug].error || !!roster?.error} />;
  const team = data.teams.find(item => item.id === teamId);
  if (!team) return <NotFound />;
  const players = roster.data.players.filter(player => player.teamId === teamId);
  const games = live[meta.slug]?.data?.games ?? {};
  const starters = players.filter(player => player.group === 'starter');
  const scored = starters.reduce((sum, player) => sum + (player.weekPoints ?? 0), 0);
  const projected = starters.reduce((sum, player) => sum + (player.projectedPoints ?? 0), 0);
  return <div className="v2-page v2-roster-page">
    <header className="v2-team-head">
      <TeamLogo team={team} size={48} />
      <div className="grow"><h1>Roster</h1><span className="v2-muted">{managerFor(meta.slug, teamId)?.manager ?? team.name} · Week {data.week} · {players.length} players</span></div>
      <div className="v2-roster-total"><strong>{points(Math.round(scored))}</strong><span>{points(Math.round(projected))} projected</span></div>
    </header>
    <RosterList players={players} games={games} week={data.week} scoring={data.scoring} />
    <UpgradeList upgrades={rosterUpgrades(players, roster.data.freeAgents)} swaps={lineupSwaps(players, Date.now())} slug={meta.slug} ready={Array.isArray(roster.data.freeAgents)} />
  </div>;
}

function UpgradeList({ upgrades, swaps, slug, ready }: { upgrades: Upgrade[]; swaps: LineupSwap[]; slug: LeagueSlug; ready: boolean }) {
  const delta = (from: number | null, to: number | null) => {
    if (from == null || to == null) return null;
    const change = Math.round((to - from) * 100) / 100;
    return <small className={change > 0 ? 'swap-up' : change < 0 ? 'swap-down' : 'muted'}>{change > 0 ? '+' : change < 0 ? '−' : '±'}{points(Math.abs(change))}</small>;
  };
  const compare = (from: number | null, to: number | null) => <span className="swap-compare"><span className="muted">{points(from)}</span><span aria-hidden="true"> → </span><b>{points(to)}</b>{delta(from, to)}</span>;
  const rosterDetail = (player: RosteredPlayer) => slotLabel(player.slot) === player.position ? undefined : slotLabel(player.slot);
  const groups = [
    { basis: 'projected' as const, title: 'Starters', note: 'compared on this week’s projection', rows: upgrades.filter(item => item.basis === 'projected') },
    { basis: 'average' as const, title: 'Bench', note: 'compared on points per game', rows: upgrades.filter(item => item.basis === 'average') },
  ].filter(group => group.rows.length);
  return <>
    <section className="surface roster-section upgrade-list">
      <div className="surface-heading"><div><h3>Start instead</h3><p className="muted upgrade-intro">Bench players projected to outscore a starter whose spot they can fill this week.</p></div></div>
      {swaps.length ? <div className="table-scroll"><table className="swap-table">
        <thead><tr><th>Starting now</th><th aria-hidden="true" /><th>Start from the bench</th><th>Projected this week</th><th>Points per game</th></tr></thead>
        <tbody>{swaps.map(swap => <tr key={swap.starter.id}>
          <td data-label="Starting now"><PlayerLink player={swap.starter} injury={swap.starter.injuryStatus} detail={rosterDetail(swap.starter)} /></td>
          <td className="swap-arrow" aria-hidden="true"><ArrowRight size={16} /></td>
          <td data-label="Start from the bench"><PlayerLink player={swap.bench} injury={swap.bench.injuryStatus} detail="Bench" /></td>
          <td data-label="Projected this week" className="numeric swap-main">{compare(swap.starter.projectedPoints, swap.bench.projectedPoints)}</td>
          <td data-label="Points per game" className="numeric">{compare(swap.starter.averagePoints, swap.bench.averagePoints)}</td>
        </tr>)}</tbody>
      </table></div> : <p className="empty-inline">The lineup already starts the best projected player in every open spot.</p>}
      <p className="source-note">Players whose game has started, and bench players who are out or suspended, are left out.</p>
    </section>
    <section className="surface roster-section upgrade-list">
      <div className="surface-heading"><div><h3>Pickups that would help</h3><p className="muted upgrade-intro">Available players at the same position who would beat someone on this roster. Starters are compared on this week’s projection, bench players on points per game.</p></div><Link to={`/players/${slug}/available`}>All available players</Link></div>
      {!ready ? <p className="empty-inline">Free agents arrive with the next league update.</p> : groups.length ? <div className="table-scroll"><table className="swap-table">
        <thead><tr><th>On this roster</th><th aria-hidden="true" /><th>Pick up instead</th><th>Projected this week</th><th>Points per game</th></tr></thead>
        {groups.map(group => <tbody key={group.basis}>
          {group.rows.flatMap(item => item.options.map((option, index) => <tr key={`${item.player.id}-${option.id}`} className={index > 0 ? 'swap-more' : index < item.options.length - 1 ? 'swap-first' : undefined}>
            {index === 0 && <td data-label="On this roster" rowSpan={item.options.length}><PlayerLink player={item.player} injury={item.player.injuryStatus} detail={rosterDetail(item.player)} /></td>}
            <td className="swap-arrow" aria-hidden="true"><ArrowRight size={16} /></td>
            <td data-label={index === 0 ? 'Pick up instead' : 'Or'}><PlayerLink player={option} injury={option.injuryStatus} detail={option.status === 'waivers' ? 'On waivers' : 'Free agent'} /></td>
            <td data-label="Projected this week" className={`numeric${group.basis === 'projected' ? ' swap-main' : ' swap-side'}`}>{compare(item.player.projectedPoints, option.projectedPoints)}</td>
            <td data-label="Points per game" className={`numeric${group.basis === 'average' ? ' swap-main' : ' swap-side'}`}>{compare(item.player.averagePoints, option.averagePoints)}</td>
          </tr>))}
        </tbody>)}
      </table></div> : <p className="empty-inline">Nobody available beats this roster by at least a point at the same position.</p>}
      {ready && <p className="source-note">Projections are ESPN’s for this week. A pickup for a starter who averages more than 2 points per game less is left out, so one good matchup doesn’t cost you a better player. Injured reserve, and anyone out or suspended, is left out.</p>}
    </section>
  </>;
}

function Metric({ label, value }: { label: string; value: string }) { return <div className="metric"><span>{label}</span><strong>{value}</strong></div>; }

function playerWeeks(playerId: string, spots: { player: RosteredPlayer; slug: LeagueSlug }[], rosters: ReturnType<typeof useRosters>) {
  const byWeek = new Map<number, { week: number; points: number | null; stats: Record<string, number> }>();
  const column = (week: number) => {
    const existing = byWeek.get(week);
    if (existing) return existing;
    const created = { week, points: null as number | null, stats: {} as Record<string, number> };
    byWeek.set(week, created);
    return created;
  };
  for (const spot of spots) {
    for (const row of spot.player.weeklyStats ?? []) {
      const week = column(row.week);
      if (week.points == null && row.points != null) week.points = row.points;
      for (const [key, value] of Object.entries(row.stats ?? {})) if (week.stats[key] == null && value != null) week.stats[key] = value;
    }
    const roster = rosters[spot.slug]?.data;
    for (const lineup of roster?.weeklyLineups ?? []) {
      const played = lineup.players.find(item => item.id === playerId);
      if (played?.points != null) {
        const week = column(lineup.week);
        if (week.points == null) week.points = played.points;
      }
    }
    if (roster?.week) {
      const week = column(roster.week);
      if (week.points == null && spot.player.weekPoints != null) week.points = spot.player.weekPoints;
      for (const [key, value] of Object.entries(spot.player.weekStats)) if (week.stats[key] == null && value != null) week.stats[key] = value;
    }
  }
  return [...byWeek.values()].sort((a, b) => a.week - b.week);
}

function PlayerPage() {
  const { playerId = '' } = useParams();
  const { pathname, search } = useLocation();
  const rosters = useRosters(LEAGUES.map(meta => meta.slug));
  const summaries = useSummaries();
  const spots = LEAGUES.flatMap(meta => (rosters[meta.slug]?.data?.players ?? []).filter(player => player.id === playerId).map(player => ({ player, slug: meta.slug })));
  const loading = LEAGUES.some(meta => rosters[meta.slug]?.loading && !rosters[meta.slug]?.data);
  const settled = LEAGUES.every(meta => rosters[meta.slug] && !rosters[meta.slug]?.loading);
  const player = spots.find(spot => spot.player.seasonPoints != null)?.player ?? spots[0]?.player;
  const freeSpots = LEAGUES.flatMap(meta => (rosters[meta.slug]?.data?.freeAgents ?? []).filter(agent => agent.id === playerId).map(agent => ({ player: agent, slug: meta.slug })));
  const freeAgent = freeSpots.find(spot => spot.player.seasonPoints != null)?.player ?? freeSpots[0]?.player;
  const shownName = player?.name ?? freeAgent?.name ?? null;
  usePageLabel(shownName);
  useEffect(() => { document.title = `${shownName ?? 'Player'} · JFFL`; }, [shownName]);
  useEffect(() => {
    if (!shownName && !settled) return;
    trackPage(pathname, search, shownName ? { title: `Player · ${shownName}` } : undefined);
  }, [shownName, settled, pathname, search]);
  const availableIn = freeSpots.length > 0 && <section className="surface player-ownership"><div className="surface-heading"><h2>Available in</h2></div><ul className="player-rosters">{freeSpots.map(spot => <li key={spot.slug}><span className={`league-label ${spot.slug}`}>{leagueMeta(spot.slug)?.name}</span><Link className={leagueInk(spot.slug)} to={`/players/${spot.slug}/available`}>{spot.player.status === 'waivers' ? 'On waivers' : 'Free agent'}</Link></li>)}</ul></section>;
  if (!player && freeAgent) return <>
    <section className="page-intro">
      <div>
        <p className="eyebrow">2026 SEASON <span>/</span> PLAYER</p>
        <h1 className="player-page-name"><PlayerIdentity player={freeAgent} /></h1>
        {injuryLabel(freeAgent.injuryStatus) && <p className="injury player-page-injury" title={injuryName(freeAgent.injuryStatus)}>{injuryLabel(freeAgent.injuryStatus)}</p>}
      </div>
    </section>
    <div className="team-metrics">
      <Metric label="Week pts" value={points(freeAgent.weekPoints)} />
      <Metric label="Projected" value={points(freeAgent.projectedPoints)} />
      <Metric label="Season" value={points(freeAgent.seasonPoints)} />
      <Metric label="Average" value={points(freeAgent.averagePoints)} />
    </div>
    {availableIn}
    <section className="surface"><div className="surface-heading"><h2>Statistics</h2><span className="muted">Eligible: {slotsLabel(freeAgent.eligibleSlots) || '—'}</span></div><p className="empty-inline">Week-by-week stats are kept for rostered players. This player is not on a JFFL roster{freeSpots.length < LEAGUES.length ? ' in every league' : ''}.</p>{freeAgent.percentOwned != null && <p className="muted">Rostered in {Math.round(freeAgent.percentOwned)}% of ESPN leagues.</p>}</section>
  </>;
  if (!player) return loading ? <Waiting /> : <NotFound />;
  const weeks = playerWeeks(player.id, spots, rosters);
  const statNames = [...new Set([...Object.keys(player.seasonStats), ...weeks.flatMap(week => Object.keys(week.stats))])].sort((a, b) => {
    const rank = (name: string) => { const index = STAT_ORDER.indexOf(name); return index === -1 ? STAT_ORDER.length : index; };
    return rank(a) - rank(b) || a.localeCompare(b);
  });
  return <>
    <section className="page-intro">
      <div>
        <p className="eyebrow">2026 SEASON <span>/</span> PLAYER</p>
        <h1 className="player-page-name"><PlayerIdentity player={player} /></h1>
        {injuryLabel(player.injuryStatus) && <p className="injury player-page-injury" title={injuryName(player.injuryStatus)}>{injuryLabel(player.injuryStatus)}</p>}
      </div>
    </section>
    <div className="team-metrics">
      <Metric label="Week pts" value={points(player.weekPoints)} />
      <Metric label="Projected" value={points(player.projectedPoints)} />
      <Metric label="Season" value={points(player.seasonPoints)} />
      <Metric label="Average" value={points(player.averagePoints)} />
    </div>
    <section className="surface player-ownership"><div className="surface-heading"><h2>Rostered by</h2></div><ul className="player-rosters">{spots.map(spot => { const team = summaries[spot.slug].data?.teams.find(item => item.id === spot.player.teamId); return <li key={`${spot.slug}-${spot.player.teamId}`}><span className={`league-label ${spot.slug}`}>{leagueMeta(spot.slug)?.name}</span><Link className={leagueInk(spot.slug)} to={teamLink(spot.slug, spot.player.teamId)}>{team ? <TeamIdentity team={team} /> : 'Team'}</Link><span className="slot">{slotLabel(spot.player.slot)}</span></li>; })}</ul></section>
    {availableIn}
    <section className="surface"><div className="surface-heading"><h2>Statistics</h2><span className="muted">Eligible: {slotsLabel(player.eligibleSlots) || '—'}</span></div>{weeks.length || statNames.length ? <div className="table-scroll" tabIndex={0} role="region" aria-label={`${player.name} statistics by week`}><table className="player-stat-table"><thead><tr><th>Statistic</th>{weeks.map(week => <th key={week.week}>W{week.week}</th>)}<th>Season</th></tr></thead><tbody><tr><th>Fantasy points</th>{weeks.map(week => <td key={week.week} className="numeric">{points(week.points)}</td>)}<td className="numeric">{points(player.seasonPoints)}</td></tr>{statNames.map(key => <tr key={key}><th>{key}</th>{weeks.map(week => <td key={week.week} className="numeric">{points(week.stats[key])}</td>)}<td className="numeric">{points(player.seasonStats[key])}</td></tr>)}</tbody></table></div> : <p className="empty-inline">Stats are not available yet.</p>}</section>
  </>;
}

function RosterRoute() {
  const { playerId = '' } = useParams();
  return leagueMeta(playerId) ? <PlayersPage /> : <PlayerPage />;
}

function PlayersPage() {
  const { playerId } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const league = leagueMeta(playerId ?? '') ? playerId! : 'all';
  const available = /\/available\/?$/.test(location.pathname);
  const base = league === 'all' ? '/players' : `/players/${league}`;
  const leagueName = league === 'all' ? null : leagueMeta(league)?.name ?? null;
  usePageLabel(`${available ? 'Available players' : 'Players'}${leagueName ? ` · ${leagueName}` : ''}`);
  const [position, setPosition] = useState('all');
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<PlayerSort>('season');
  const [freeSort, setFreeSort] = useState<ColumnSort | null>(DEFAULT_AVAILABLE_SORT);
  const [page, setPage] = useState(0);
  useEffect(() => { setPage(0); }, [league, available]);
  const queryLeague = new URLSearchParams(location.search).get('league');
  const selected = LEAGUES.filter(meta => league === 'all' || meta.slug === league);
  const states = useRosters(selected.map(meta => meta.slug));
  const summaries = useSummaries();
  const rows = selected.flatMap(meta => (states[meta.slug]?.data?.players ?? []).map(player => ({ player, slug: meta.slug })));
  const grouped = [...rows.reduce((groups, row) => {
    const spots = groups.get(row.player.id) ?? [];
    spots.push(row);
    groups.set(row.player.id, spots);
    return groups;
  }, new Map<string, typeof rows>()).values()].map(spots => ({ player: spots.find(spot => spot.player.seasonPoints != null)?.player ?? spots[0].player, spots }));
  const live = useLive(selected.map(meta => meta.slug));
  const games = Object.assign({}, ...selected.map(meta => live[meta.slug]?.data?.games ?? {})) as Record<string, LiveGame>;
  const currentWeek = selected.map(meta => summaries[meta.slug].data?.week).find(week => week != null) ?? null;
  /** This week's NFL opponent, or Bye. Unknown stays blank. */
  const facing = (proTeam: string) => {
    if (currentWeek != null && byeWeek(proTeam) === currentWeek) return <span className="player-opponent">Bye</span>;
    const opponent = games[proTeam]?.opponent;
    return opponent ? <OpponentLabel team={opponent} /> : null;
  };
  const freeRows = availableRows(selected.map(meta => ({ slug: meta.slug, players: states[meta.slug]?.data?.freeAgents })));
  const freeMissing = selected.filter(meta => states[meta.slug]?.data && !Array.isArray(states[meta.slug]?.data?.freeAgents));
  const matches = (player: { name: string; position: string }) => (position === 'all' || player.position === position) && player.name.toLowerCase().includes(search.trim().toLowerCase());
  const order = comparePlayers(sort);
  const filtered = grouped.filter(({ player }) => matches(player)).sort((a, b) => order(a.player, b.player));
  const freeFiltered = sortAvailable(freeRows.filter(({ player }) => matches(player)), freeSort);
  const sortHeader = (column: AvailableColumn, label: string, title?: string) => {
    const active = freeSort?.column === column ? freeSort.direction : null;
    return <th aria-sort={active === 'asc' ? 'ascending' : active === 'desc' ? 'descending' : 'none'} title={title}><button type="button" className={`sort-header${active ? ' is-sorted' : ''}`} onClick={() => { setFreeSort(nextSort(freeSort, column)); setPage(0); }}>{label}<span aria-hidden="true">{active === 'asc' ? '▲' : active === 'desc' ? '▼' : '↕'}</span></button></th>;
  };
  const total = available ? freeFiltered.length : filtered.length;
  const pages = Math.max(1, Math.ceil(total / 30));
  const safePage = Math.min(page, pages - 1);
  const visible = filtered.slice(safePage * 30, (safePage + 1) * 30);
  const freeVisible = freeFiltered.slice(safePage * 30, (safePage + 1) * 30);
  const loading = selected.some(meta => !states[meta.slug] || states[meta.slug]?.loading);
  const positions = [...new Set([...rows.map(({ player }) => player.position), ...freeRows.map(({ player }) => player.position)])].filter(Boolean).sort();
  const code = (slug: LeagueSlug) => slug === 'premier' ? 'PL' : slug === 'championship' ? 'CL' : 'LO';
  const empty = available ? (freeRows.length ? null : freeMissing.length ? 'Free agents arrive with the next league update' : 'Free agent data is unavailable') : (rows.length ? null : 'Player data is unavailable');
  if (queryLeague) return <Navigate to={leagueMeta(queryLeague) ? `/players/${queryLeague}` : '/players'} replace />;
  return <><section className="page-intro"><div><p className="eyebrow">2026 SEASON <span>/</span> {available ? 'AVAILABLE PLAYERS' : 'ROSTERED PLAYERS'}</p><h1>Players</h1><p className="intro-copy">{available ? 'Free agents and players on waivers, by league. Fantasy points follow each league’s scoring rules.' : 'Fantasy points follow each league’s scoring rules.'}</p></div></section><section className="surface player-browser">
    <nav className="players-view" aria-label="Which players"><Link to={base} aria-current={available ? undefined : 'page'}>Rostered</Link><Link to={`${base}/available`} aria-current={available ? 'page' : undefined}>Available</Link></nav>
    <div className="filters"><label className="search-field"><Search size={18} /><span className="sr-only">Search players</span><input aria-label="Search players" placeholder="Search players" value={search} onChange={event => { setSearch(event.target.value); setPage(0); }} /></label><label><span className="sr-only">League</span><select aria-label="League" value={league} onChange={event => navigate(`${event.target.value === 'all' ? '/players' : `/players/${event.target.value}`}${available ? '/available' : ''}`)}><option value="all">All leagues</option>{LEAGUES.map(meta => <option key={meta.slug} value={meta.slug}>{meta.name}</option>)}</select></label><label><span className="sr-only">Position</span><select aria-label="Position" value={position} onChange={event => { setPosition(event.target.value); setPage(0); }}><option value="all">All positions</option>{positions.map(pos => <option key={pos}>{pos}</option>)}</select></label>{available
      ? <label className="sort-narrow"><span className="sr-only">Sort</span><select aria-label="Sort" value={freeSort ? `${freeSort.column}:${freeSort.direction}` : ''} onChange={event => { const [column, direction] = event.target.value.split(':'); setFreeSort(column ? { column: column as AvailableColumn, direction: direction as ColumnSort['direction'] } : null); setPage(0); }}><option value="projected:desc">Best projection this week</option><option value="season:desc">Most season points</option><option value="average:desc">Best average</option><option value="week:desc">Most points this week</option><option value="owned:desc">Most owned</option><option value="name:asc">Name</option>{freeSort && !['projected:desc', 'season:desc', 'average:desc', 'week:desc', 'owned:desc', 'name:asc'].includes(`${freeSort.column}:${freeSort.direction}`) && <option value={`${freeSort.column}:${freeSort.direction}`}>Column sort</option>}<option value="">Not sorted</option></select></label>
      : <label><span className="sr-only">Sort</span><select aria-label="Sort" value={sort} onChange={event => { setSort(event.target.value as PlayerSort); setPage(0); }}><option value="season">Most season points</option><option value="average">Best average</option><option value="projected">Best projection this week</option></select></label>}</div>
    <div className="player-freshness">{selected.map(meta => <span key={meta.slug}><b>{meta.name}</b>{states[meta.slug]?.data ? <Fresh data={states[meta.slug]!.data!} error={states[meta.slug]?.error} /> : <span className="muted">{states[meta.slug]?.error ? 'Unavailable' : 'Loading…'}</span>}</span>)}</div>
    {loading && !rows.length ? <Waiting /> : total ? <><div className="table-scroll">{available
      ? <table className="directory-table"><caption className="sr-only">Players available in JFFL leagues</caption><thead><tr>{sortHeader('name', 'Player')}{sortHeader('status', 'Available in')}{sortHeader('week', 'Week pts')}{sortHeader('projected', 'Proj')}{sortHeader('season', 'Season')}{sortHeader('average', 'Avg')}{sortHeader('owned', 'Owned', 'Share of ESPN leagues that roster this player')}</tr></thead><tbody>{freeVisible.map(({ player, spots }) => <tr key={player.id}><td><Link className="directory-player" to={`/players/${encodeURIComponent(player.id)}`}><PlayerIdentity player={player} injury={player.injuryStatus} detail={facing(player.proTeam) ?? undefined} /></Link></td><td><div className="directory-rosters">{spots.map(spot => <span className="directory-roster" key={spot.slug}>{league === 'all' && <small className={`league-label ${spot.slug}`} title={leagueMeta(spot.slug)?.name}>{code(spot.slug)}</small>}<span className={spot.status === 'waivers' ? 'free-status waivers' : 'free-status'}>{spot.status === 'waivers' ? 'Waivers' : 'Free agent'}</span></span>)}</div></td><td className="numeric emphasis">{points(player.weekPoints)}</td><td className="numeric muted">{points(player.projectedPoints)}</td><td className="numeric">{points(player.seasonPoints)}</td><td className="numeric">{points(player.averagePoints)}</td><td className="numeric muted">{player.percentOwned == null ? '—' : `${Math.round(player.percentOwned)}%`}</td></tr>)}</tbody></table>
      : <table className="directory-table"><caption className="sr-only">Rostered players across JFFL</caption><thead><tr><th>Player</th><th>Teams</th><th>Week pts</th><th>Proj</th><th>Season</th><th>Avg</th></tr></thead><tbody>{visible.map(({ player, spots }) => <tr key={player.id}><td><Link className="directory-player" to={`/players/${encodeURIComponent(player.id)}`}><PlayerIdentity player={player} injury={player.injuryStatus} detail={(() => { const slot = spots.length === 1 ? slotLabel(spots[0].player.slot) : null; const against = facing(player.proTeam); return slot && against ? <>{slot} <span>·</span> {against}</> : slot ?? against ?? undefined; })()} /></Link></td><td><div className="directory-rosters">{spots.map(spot => { const team = summaries[spot.slug].data?.teams.find(item => item.id === spot.player.teamId); return <span className="directory-roster" key={`${spot.slug}-${spot.player.teamId}`}>{league === 'all' && <small className={`league-label ${spot.slug}`} title={leagueMeta(spot.slug)?.name}>{code(spot.slug)}</small>}<Link className={`directory-team ${leagueInk(spot.slug)}`} to={teamLink(spot.slug, spot.player.teamId)}>{team ? <TeamIdentity team={team} /> : 'Team'}</Link></span>; })}</div></td><td className="numeric emphasis">{points(player.weekPoints)}</td><td className="numeric muted">{points(player.projectedPoints)}</td><td className="numeric">{points(player.seasonPoints)}</td><td className="numeric">{points(player.averagePoints)}</td></tr>)}</tbody></table>}</div><div className="pagination"><span>{safePage * 30 + 1}–{Math.min((safePage + 1) * 30, total)} of {total}</span><div><button disabled={safePage === 0} onClick={() => setPage(safePage - 1)} aria-label="Previous page"><ChevronLeft size={17} /></button><span>Page {safePage + 1} of {pages}</span><button disabled={safePage + 1 >= pages} onClick={() => setPage(safePage + 1)} aria-label="Next page"><ChevronRight size={17} /></button></div></div></> : <div className="waiting"><Search size={24} /><strong>{empty ?? 'No players match your filters'}</strong><span>{empty ? 'The next scheduled update will try again.' : 'Try a different name or position.'}</span></div>}
    {available && freeMissing.length > 0 && freeRows.length > 0 && <p className="source-note">{freeMissing.map(meta => meta.name).join(', ')}: free agents arrive with the next league update.</p>}
  </section></>;
}

function NotFound() { return <div className="waiting"><Shield size={30} /><h1>Page not found</h1><Link className="button" to="/">Back to the leagues</Link></div>; }

function RedirectPath({ to }: { to: string }) {
  const { search, hash } = useLocation();
  return <Navigate to={`${to}${search}${hash}`} replace />;
}

function RedirectParams({ to }: { to: string }) {
  const params = useParams();
  const { search, hash } = useLocation();
  const path = to.replace(/:(\w+)/g, (_, key: string) => encodeURIComponent(params[key] ?? ''));
  return <Navigate to={`${path}${search}${hash}`} replace />;
}

function RedirectArchive() {
  const { pathname, search, hash } = useLocation();
  const rest = pathname.replace(/^\/history\/archive/, '');
  return <Navigate to={`/archive${rest}${search}${hash}`} replace />;
}

export default function App() {
  const location = useLocation();
  const [dark, setDark] = useState(() => document.documentElement.dataset.theme === 'dark');
  useEffect(() => {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    try { localStorage.setItem('jffl-theme', dark ? 'dark' : 'light'); } catch { /* Theme works without storage. */ }
    setAnalyticsTheme(dark);
  }, [dark]);
  useEffect(() => { startAnalytics(); }, []);
  useRefreshNudge();
  useEffect(() => {
    const segment = location.pathname.split('/')[2] ?? '';
    if (/^\/players\/.+/.test(location.pathname) && !leagueMeta(segment) && segment !== 'available') return;
    trackPage(location.pathname, location.search);
  }, [location.pathname, location.search]);
  useEffect(() => {
    window.scrollTo(0, 0);
    const playerSegment = location.pathname.split('/')[2] ?? '';
    if (/^\/players\/.+/.test(location.pathname) && !leagueMeta(playerSegment) && playerSegment !== 'available') return;
    document.title = `${pageContext(location.pathname, location.search).screen} · JFFL`;
  }, [location.pathname, location.search]);
  return <>
    <a className="skip-link" href="#main">Skip to content</a>
    <TopBar dark={dark} onTheme={() => setDark(value => !value)} />
    <BackTrail />
    <main id="main" tabIndex={-1}>
      {localPreview && <p className="notice preview-notice">Local preview · real ESPN snapshot.</p>}
      <SiteBack />
      <FollowPrompt />
      <Suspense fallback={<div className="waiting" role="status">Loading archive…</div>}><Routes><Route path="/" element={<TodayPage/>}/><Route path="/leagues" element={<RedirectPath to="/tables"/>}/><Route path="/tables" element={<TablesPage/>}/><Route path="/tables/:view" element={<TablesPage/>}/><Route path="/playoffs" element={<PlayoffsPage/>}/><Route path="/playoffs/:league" element={<PlayoffsPage/>}/><Route path="/league/:slug" element={<RedirectParams to="/tables/:slug"/>}/><Route path="/matchday/:slug/:teamId" element={<MatchdayPage/>}/><Route path="/matchday" element={<MatchdayPage/>}/><Route path="/league/:slug/match/:matchId" element={<LeagueMatchPage/>}/><Route path="/league/:slug/team/:teamId" element={<TeamPage2/>}/><Route path="/league/:slug/team/:teamId/roster" element={<RosterPage/>}/><Route path="/league/:slug/team/:teamId/classic" element={<RedirectParams to="/league/:slug/team/:teamId"/>}/><Route path="/players/available" element={<PlayersPage/>}/><Route path="/players/:playerId/available" element={<PlayersPage/>}/><Route path="/players/:playerId" element={<RosterRoute/>}/><Route path="/players" element={<PlayersPage/>}/><Route path="/summary/:league" element={<RedirectParams to="/tables/:league"/>}/><Route path="/summary" element={<RedirectPath to="/tables"/>}/><Route path="/weekly/:week" element={<WeeklyPage/>}/><Route path="/weekly" element={<WeeklyPage/>}/><Route path="/history/cup/:league" element={<HistoryPage/>}/><Route path="/history/cup" element={<HistoryPage/>}/><Route path="/history/:league" element={<HistoryPage/>}/><Route path="/history" element={<HistoryPage/>}/><Route path="/archive" element={<HistoryHub/>}/><Route path="/archive/overview" element={<ArchivePage/>}/><Route path="/archive/ask" element={<AskPage/>}/><Route path="/archive/ask/t/:threadId" element={<AskPage/>}/><Route path="/archive/ask/s/:shareId" element={<AskSavedSharePage/>}/><Route path="/archive/ask/share" element={<AskSharePage/>}/><Route path="/archive/records/:book" element={<RecordsPage/>}/><Route path="/archive/records" element={<RecordsPage/>}/><Route path="/archive/titles" element={<TitlesPage/>}/><Route path="/archive/rivals/:left/:right" element={<RivalsPage/>}/><Route path="/archive/rivals" element={<RivalsPage/>}/><Route path="/archive/managers/:name" element={<ManagerArchivePage/>}/><Route path="/archive/managers" element={<ManagersPage/>}/><Route path="/archive/draft" element={<DraftPage/>}/><Route path="/archive/weeks/:week" element={<WeekHistoryPage/>}/><Route path="/archive/weeks" element={<WeekHistoryPage/>}/><Route path="/history/ask/share" element={<RedirectPath to="/archive/ask/share"/>}/><Route path="/history/ask" element={<RedirectPath to="/archive/ask"/>}/><Route path="/history/archive/*" element={<RedirectArchive/>}/><Route path="/history/archive" element={<RedirectPath to="/archive"/>}/><Route path="/cups" element={<CupPage/>}/><Route path="/cups/:cupId/match/:matchId" element={<CupMatchPage/>}/><Route path="/cups/:cupId/round/:round/highlight/:manager" element={<CupPage/>}/><Route path="/cups/:cupId/round/:round" element={<CupPage/>}/><Route path="/cups/:cupId/highlight/:manager" element={<CupPage/>}/><Route path="/cups/:cupId" element={<CupPage/>}/><Route path="*" element={<NotFound/>}/></Routes></Suspense>
    </main>
    <footer className="site-footer v2-footer"><span>2026 season · ESPN scores</span><span>About every 30 seconds during games while this tab is open</span></footer>
    <TabBar />
  </>;
}
