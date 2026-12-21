import { Link } from 'react-router-dom';
import { byeWeek } from '../byeWeeks';
import { injuryLabel, injuryName } from '../injury';
import { compareByLineup, slotLabel } from '../lineups';
import type { BoardRow } from '../matchday';
import { ScoreButton } from '../ScoreButton';
import type { ScoringRule } from '../scoreLines';
import type { LiveGame, RosteredPlayer } from '../types';
import { points } from '../ui';
import { Face, shortName } from './Starters';

const kickoffFormat = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'short', hour: 'numeric', minute: '2-digit', hour12: true });

function status(player: RosteredPlayer, games: Record<string, LiveGame>, week: number) {
  if (byeWeek(player.proTeam) === week) return 'Bye';
  const game = games[player.proTeam];
  if (game?.state === 'post') return 'Final';
  if (game?.state === 'in') return game.detail || 'Live';
  const kickoff = player.kickoff ?? game?.kickoff;
  if (kickoff) { const date = new Date(kickoff); if (!Number.isNaN(date.getTime())) return kickoffFormat.format(date).replace(/\s?[AP]M$/, '').replace(',', ''); }
  return player.weekPoints != null ? 'Final' : '';
}

const SECTIONS = [
  { group: 'starter', title: 'Starters' },
  { group: 'bench', title: 'Bench' },
  { group: 'ir', title: 'Injured reserve' },
] as const;

export function RosterList({ players, games, week, scoring }: { players: RosteredPlayer[]; games: Record<string, LiveGame>; week: number; scoring: ScoringRule[] }) {
  return <>{SECTIONS.map(section => {
    const rows = players.filter(player => player.group === section.group).sort(compareByLineup);
    if (!rows.length) return null;
    return <section key={section.group} className="v2-card v2-roster" aria-label={section.title}>
      <div className="ro-row ro-head"><span className="ro-title">{section.title}</span><span>Pts</span><span>Proj</span><span>Avg</span></div>
      {rows.map(player => {
        const when = status(player, games, week);
        const injury = injuryLabel(player.injuryStatus);
        const explain = player.weekPoints != null || player.scoreLines != null || Object.keys(player.weekStats).length > 0;
        const face: BoardRow['player'] = player;
        return <div key={player.id} className="ro-row">
          <span className="ro-player">
            <span className="ro-slot">{section.group === 'starter' ? slotLabel(player.slot) : section.group === 'ir' ? 'IR' : 'BN'}</span>
            <Face player={face} />
            <Link className="ro-copy" to={`/players/${encodeURIComponent(player.id)}`} title={player.name}>
              <span className="ro-name">{player.position === 'D/ST' ? player.name : shortName(player.name)}{injury && <span className="st-injury" title={injuryName(player.injuryStatus)}>{injury}</span>}</span>
              <span className={`ro-meta${games[player.proTeam]?.state === 'in' ? ' live' : ''}`}>{player.position}{when ? ` · ${when}` : ''}</span>
            </Link>
          </span>
          <span className="ro-num strong">{player.weekPoints == null ? '–' : <ScoreButton player={player} value={points(player.weekPoints)} explain={explain} scoring={scoring} />}</span>
          <span className="ro-num">{player.projectedPoints == null ? '–' : points(Math.round(player.projectedPoints))}</span>
          <span className="ro-num">{player.averagePoints == null ? '–' : points(Math.round(player.averagePoints * 10) / 10)}</span>
        </div>;
      })}
    </section>;
  })}</>;
}
