import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import type { RosteredPlayer } from './types';
import { injuryLabel, injuryName } from './injury.ts';

export { injuryLabel, injuryName };

const hideImage = (event: { currentTarget: HTMLImageElement }) => { event.currentTarget.hidden = true; };

export function nflLogoUrl(proTeam: string) {
  const abbr = proTeam.trim().toLowerCase();
  return /^[a-z]{2,3}$/.test(abbr) ? `https://a.espncdn.com/i/teamlogos/nfl/500/${abbr}.png` : null;
}

export function playerHeadshotUrl(player: Pick<RosteredPlayer, 'id' | 'position'>) {
  if (player.position === 'D/ST' || player.id.startsWith('-') || !/^\d+$/.test(player.id)) return null;
  return `https://a.espncdn.com/i/headshots/nfl/players/full/${player.id}.png`;
}

/** "vs" and the NFL opponent, with that club's logo in front of its abbreviation. */
export function OpponentLabel({ team }: { team: string }) {
  return <span className="player-opponent">vs <TeamMark team={team} /></span>;
}

/** NFL logo and abbreviation. */
export function TeamMark({ team }: { team: string }) {
  const logo = nflLogoUrl(team);
  return <>{logo && <img className="nfl-logo" src={logo} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={hideImage} />}{team}</>;
}

export function PlayerIdentity({ player, injury, detail }: { player: Pick<RosteredPlayer, 'id' | 'name' | 'proTeam' | 'position'>; injury?: string | null; detail?: ReactNode }) {
  const headshot = playerHeadshotUrl(player);
  const logo = nflLogoUrl(player.proTeam);
  const portrait = headshot ?? logo;
  const label = injuryLabel(injury);
  const team = player.proTeam && player.proTeam !== 'None' ? player.proTeam : '—';
  return <span className="player-identity">
    {portrait && <img className={headshot ? 'player-headshot' : 'nfl-portrait'} src={portrait} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={hideImage} />}
    <span className="player-identity-copy">
      <span className="player-name">{player.name}{label && <span className="injury" title={injuryName(injury)}>{label}</span>}</span>
      <small className="muted player-meta">{headshot && logo && <img className="nfl-logo" src={logo} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={hideImage} />}{team} <span>·</span> {player.position}{detail ? <> <span>·</span> {detail}</> : null}</small>
    </span>
  </span>;
}

export function PlayerLink({ player, injury, detail }: { player: Pick<RosteredPlayer, 'id' | 'name' | 'proTeam' | 'position'>; injury?: string | null; detail?: ReactNode }) {
  return <Link className="player-link" to={`/players/${encodeURIComponent(player.id)}`}>
    <PlayerIdentity player={player} injury={injury} detail={detail} />
  </Link>;
}
