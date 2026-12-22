import { Link, useParams } from 'react-router-dom';
import { Trophy } from 'lucide-react';
import { useLive, useRosters, useSummaries } from '../data';
import { liveMatchChance, toOddsStarter } from '../liveOdds';
import { projectedWinChance } from '../projections';
import { usePageLabel } from '../BackLink';
import { LEAGUES, type LeagueSlug, type LeagueSummary, type LiveGame, type RosteredPlayer, type Team } from '../types';
import { useFollowed } from '../account';
import { isFollowedTeam } from '../follow';
import { points } from '../ui';
import { REGULAR_SEASON_WEEKS } from './tableBands';
import { playoffBracket, playoffNext, type PlayoffGame, type PlayoffSeed } from './playoffs';
import { TeamLogo } from './TeamPage';

function SeedRow({ slug, teams, seeds, score, won, lost, chance }: { slug: LeagueSlug; teams: Team[]; seeds: PlayoffSeed[]; score: number | null; won: boolean; lost: boolean; chance?: number | null }) {
  const followed = useFollowed();
  const teamOf = (seed: PlayoffSeed) => teams.find(team => team.id === seed.teamId);
  const logo = (seed: PlayoffSeed, size: number) => <TeamLogo key={seed.teamId} team={teamOf(seed) ?? { name: seed.manager, logoUrl: null }} size={size} />;
  const name = (seed: PlayoffSeed) => <span className={isFollowedTeam(followed, slug, seed.teamId) ? 'mine' : undefined}>{seed.manager}</span>;
  if (seeds.length !== 1) return <div className="v2-po-row">
    <span className="v2-po-logos">{seeds.map(seed => logo(seed, 26))}</span>
    <span className="who maybe">{seeds.map((seed, index) => <span key={seed.teamId}>{index > 0 && <span className="or"> or </span>}{name(seed)}</span>)}</span>
    <span className="v2-po-seeds">{seeds.map(seed => seed.seed).join(' v ')}</span>
  </div>;
  const club = teamOf(seeds[0])?.name;
  return <div className={`v2-po-row${won ? ' won' : ''}${lost ? ' lost' : ''}`}>
    <span className="seed">{seeds[0].seed}</span>
    {logo(seeds[0], 34)}
    <span className="who">{name(seeds[0])}{club && <span className="v2-team-club">{club}</span>}</span>
    {chance != null && <span className={`v2-po-chance${chance >= 50 ? ' ahead' : ''}`}>{chance}%</span>}
    <span className="pts">{points(score)}</span>
  </div>;
}

function GameCard({ slug, teams, game, week, roster, games }: { slug: LeagueSlug; teams: Team[]; game: PlayoffGame; week: number; roster: RosteredPlayer[] | null; games: Record<string, LiveGame> | null }) {
  const settled = game.a.length === 1 && game.b.length === 1;
  const leading = game.aScore != null && game.bScore != null && game.aScore !== game.bScore ? (game.aScore > game.bScore ? 'a' : 'b') : null;
  const chance = settled ? gameChance(game, week, roster, games) : null;
  const body = <>
    <SeedRow slug={slug} teams={teams} seeds={game.a} score={game.aScore} won={leading === 'a'} lost={leading === 'b'} chance={chance?.left} />
    <SeedRow slug={slug} teams={teams} seeds={game.b} score={game.bScore} won={leading === 'b'} lost={leading === 'a'} chance={chance?.right} />
  </>;
  if (!settled) return <div className="v2-po-game maybe">{body}</div>;
  return game.matchId
    ? <Link className="v2-card v2-po-game" to={`/league/${slug}/match/${game.matchId}`}>{body}</Link>
    : <div className="v2-card v2-po-game">{body}</div>;
}

/** Live win chance for a game being played, or the projected chance for one still to start. Finished games show none. */
function gameChance(game: PlayoffGame, week: number, roster: RosteredPlayer[] | null, games: Record<string, LiveGame> | null) {
  if (game.status === 'final' || game.status == null) return null;
  if (game.status === 'live' && roster) {
    const starters = (teamId: string) => roster.filter(player => player.teamId === teamId && player.group === 'starter').map(player => toOddsStarter(player, week));
    const live = liveMatchChance({
      left: { projected: game.aProjected, starters: starters(game.a[0].teamId), week },
      right: { projected: game.bProjected, starters: starters(game.b[0].teamId), week },
      games,
    });
    if (live === 'level') return { left: 50, right: 50 };
    if (live) return live;
  }
  const projected = projectedWinChance(game.bProjected, game.aProjected);
  return projected ? { left: projected.away, right: projected.home } : null;
}

export function PlayoffsPage() {
  const { league } = useParams();
  const slug = (LEAGUES.find(item => item.slug === league)?.slug ?? 'premier') as LeagueSlug;
  const meta = LEAGUES.find(item => item.slug === slug)!;
  usePageLabel(`${meta.name} playoffs`);
  const state = useSummaries()[slug];
  const data = state.data;
  const roster = useRosters([slug])[slug]?.data?.players ?? null;
  const liveGames = useLive([slug])[slug]?.data?.games ?? null;
  return <div className="v2-page v2-playoffs">
    <div className="v2-title"><h1>Playoffs</h1></div>
    <nav className="v2-segmented" aria-label="League">{LEAGUES.map(item => <Link key={item.slug} to={`/playoffs/${item.slug}`} replace aria-current={item.slug === slug ? 'page' : undefined}>{item.slug === 'championship' ? 'Champ.' : item.name.replace(' League', '')}</Link>)}</nav>
    {!data ? <p className="v2-empty">{state.error ? 'League data is temporarily unavailable.' : 'Loading…'}</p> : [...playoffBracket(data)].reverse().map(round => {
      const live = round.games.some(game => game.status === 'live');
      const champion = round.name === 'Superbowl' ? round.games[0].winner : null;
      const championTeam = champion ? data.teams.find(team => team.id === champion.teamId) : null;
      return <section key={round.name} className="v2-stack tight" aria-label={round.name}>
        <header className="v2-po-head"><h2 className="v2-h2">{round.name}</h2>{live ? <span className="v2-live"><span aria-hidden="true" />Live</span> : <span className="v2-muted">Week {round.week}</span>}</header>
        {champion
          ? <Link className="v2-card v2-champion" to={`/league/${slug}/team/${champion.teamId}`}><TeamLogo team={championTeam ?? { name: champion.manager, logoUrl: null }} size={44} /><div className="grow"><span className="v2-kicker"><Trophy size={14} aria-hidden="true" />{meta.name} champion</span><strong>{champion.manager}</strong>{championTeam && <span className="v2-muted">{championTeam.name}</span>}</div></Link>
          : round.name === 'Superbowl' && round.games[0].a.length + round.games[0].b.length > 2
            ? <div className="v2-po-game maybe v2-po-trophy"><Trophy size={20} aria-hidden="true" /><span>{meta.name} champion decided week {round.week}</span></div>
            : round.games.map((game, index) => <GameCard key={index} slug={slug} teams={data.teams} game={game} week={round.week} roster={roster} games={liveGames} />)}
      </section>;
    })}
  </div>;
}

/** The way into the playoff brackets, once the regular season is over. */
export function PlayoffBanner({ data, teamId, plain }: { data: LeagueSummary | null | undefined; teamId?: string | null; plain?: boolean }) {
  if (!data || data.week <= REGULAR_SEASON_WEEKS) return null;
  const rounds = playoffBracket(data);
  const round = rounds.find(item => item.week >= data.week) ?? rounds.at(-1)!;
  const next = teamId ? playoffNext(data, teamId) : null;
  const live = round.games.some(game => game.status === 'live');
  const detail = next?.next && next.rivals.length
    ? `Win and you play ${next.rivals.map(seed => seed.manager).join(' or ')} in week ${next.next.week}`
    : live ? `${round.name} live now` : `${round.name} · week ${round.week}`;
  return <Link className={`v2-card v2-cta v2-playoff-banner${plain ? '' : ' v2-feature'}`} to={`/playoffs/${data.slug}`}>
    <Trophy size={20} aria-hidden="true" />
    <span className="grow"><strong>Playoffs{next ? ` · ${round.name}` : ''}</strong><span className="v2-muted">{detail}</span></span>
    <span aria-hidden="true">›</span>
  </Link>;
}
