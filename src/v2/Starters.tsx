import { Link } from 'react-router-dom';
import { compareByLineup, slotLabel } from '../lineups';
import type { BoardRow } from '../matchday';
import { nflLogoUrl, playerHeadshotUrl } from '../PlayerIdentity';
import { injuryLabel, injuryName } from '../injury';
import { ScoreButton } from '../ScoreButton';
import type { ScoringRule } from '../scoreLines';
import { points } from '../ui';

const hide = (event: { currentTarget: HTMLImageElement }) => { event.currentTarget.hidden = true; };
export const shortName = (name: string) => { const [first, ...rest] = name.split(' '); return rest.length && first.length > 2 && !first.includes('.') ? `${first[0]}. ${rest.join(' ')}` : name; };
const kickoffFormat = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'short', hour: 'numeric', minute: '2-digit', hour12: true });
const kickoff = (value: string | null | undefined) => { if (!value) return null; const date = new Date(value); return Number.isNaN(date.getTime()) ? null : kickoffFormat.format(date).replace(/\s?[AP]M$/, '').replace(',', ''); };
const dstName = (name: string) => name.replace(/\s*D\/ST$/, '');

/** Headshot with the NFL club badge on its corner. A defense shows the club logo alone. */
export function Face({ player }: { player: BoardRow['player'] }) {
  const headshot = playerHeadshotUrl(player);
  const logo = nflLogoUrl(player.proTeam);
  const initials = player.name.split(/\s+/).filter(Boolean).slice(0, 2).map(word => word[0]).join('');
  return <span className={`v2-face${headshot ? '' : ' club'}`} aria-hidden="true">
    <span className="v2-face-initials">{headshot ? initials : player.proTeam}</span>
    {(headshot ?? logo) && <img className="v2-face-img" src={(headshot ?? logo)!} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={hide} />}
    {headshot && player.proTeam && player.proTeam !== 'None' && <span className="v2-face-badge">{logo ? <img src={logo} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={hide} /> : null}<span>{player.proTeam}</span></span>}
  </span>;
}

function Side({ row, align }: { row: BoardRow | undefined; align: 'left' | 'right' }) {
  if (!row) return <span className={`st-side ${align} empty`} />;
  const { player } = row;
  const injury = injuryLabel(player.injuryStatus);
  const name = player.position === 'D/ST' ? dstName(player.name) : shortName(player.name);
  const status = row.status === 'done' ? (row.detail && row.detail !== 'Playing' ? row.detail : 'Final') : row.status === 'yet' ? kickoff(player.kickoff) ?? row.detail : row.detail;
  return <Link className={`st-side ${align} ${row.status}`} to={`/players/${encodeURIComponent(player.id)}`} title={player.name}>
    <Face player={player} />
    <span className="st-copy">
      <span className="st-name">{name}{injury && <span className="st-injury" title={injuryName(player.injuryStatus)}>{injury}</span>}</span>
      <span className="st-meta">{row.opponent ? `vs ${row.opponent}` : row.status === 'bye' ? 'Bye week' : '\u00a0'}</span>
      <span className={`st-meta${row.status === 'playing' ? ' live' : ''}`}>{status}</span>
    </span>
  </Link>;
}

function Score({ row, scoring }: { row: BoardRow | undefined; scoring: ScoringRule[] }) {
  if (!row) return <span className="st-pts" />;
  const waiting = row.status === 'yet' || row.status === 'bye';
  if (waiting) return <span className="st-pts st-wait" title={row.player.projectedPoints != null ? `Projected ${points(row.player.projectedPoints)}` : undefined}>–</span>;
  const explain = row.player.weekPoints != null || row.player.scoreLines != null || Object.keys(row.player.weekStats).length > 0;
  return <span className={`st-pts${row.status === 'playing' ? ' live' : ''}`}><ScoreButton player={row.player} value={points(row.player.weekPoints)} explain={explain} scoring={scoring} align="left" /></span>;
}

/** Both lineups slot by slot: your player on the left, theirs mirrored on the right. */
export function MirroredStarters({ left, right, leftName, rightName, leftScoring, rightScoring, title = 'Starters' }: {
  left: BoardRow[]; right: BoardRow[] | null; leftName: string; rightName: string;
  leftScoring: ScoringRule[]; rightScoring: ScoringRule[]; title?: string;
}) {
  const order = (rows: BoardRow[]) => rows.slice().sort((a, b) => compareByLineup(a.player, b.player));
  const leftRows = order(left);
  const rightRows = right ? order(right) : [];
  const count = Math.max(leftRows.length, rightRows.length);
  if (!count) return null;
  return <section className="v2-card v2-starters" aria-label={title}>
    <div className="st-head"><h2 className="v2-h2">{title}</h2><span className="st-names"><span>{leftName}</span>{right && <span>{rightName}</span>}</span></div>
    <ol>{Array.from({ length: count }, (_, index) => {
      const a = leftRows[index];
      const b = rightRows[index];
      const slotA = a ? slotLabel(a.player.slot) : '';
      const slotB = b ? slotLabel(b.player.slot) : '';
      const slot = slotA && slotB && slotA !== slotB ? `${slotA}/${slotB}` : slotA || slotB;
      return <li key={`${a?.player.id ?? 'none'}-${b?.player.id ?? 'none'}`} className={right ? '' : 'single'}>
        <Side row={a} align="left" />
        <Score row={a} scoring={leftScoring} />
        <span className="st-slot">{slot}</span>
        {right && <Score row={b} scoring={rightScoring} />}
        {right && <Side row={b} align="right" />}
      </li>;
    })}</ol>
  </section>;
}
