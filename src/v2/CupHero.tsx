import { Link } from 'react-router-dom';
import { Trophy } from 'lucide-react';
import type { Cup, CupId, CupMatch, CupRound, SummaryMap } from '../competitions';
import { points } from '../ui';
import { TeamLogo } from './TeamPage';

export const CUP_TABS: { id: CupId; label: string }[] = [
  { id: 'jffl', label: 'JFFL Cup' },
  { id: 'premier', label: 'Premier' },
  { id: 'championship', label: 'Champ.' },
  { id: 'league-one', label: 'League One' },
];

export function CupTabs({ cupId }: { cupId: string }) {
  return <nav className="v2-segmented" aria-label="Cups">
    {CUP_TABS.map(tab => <Link key={tab.id} to={`/cups/${tab.id}`} aria-current={tab.id === cupId ? 'page' : undefined} replace>{tab.label}</Link>)}
  </nav>;
}

const weekText = (weeks: number[]) => `${weeks.length > 1 ? 'Weeks' : 'Week'} ${weeks.join(' + ')}`;

function teamOf(data: SummaryMap, side: CupMatch['a']) {
  const participant = side.participant;
  if (!participant) return null;
  return data[participant.slug]?.teams.find(team => team.id === participant.teamId) ?? null;
}

function HeroSide({ data, side, align }: { data: SummaryMap; side: CupMatch['a']; align: 'left' | 'right' }) {
  const participant = side.participant;
  const team = teamOf(data, side);
  if (!participant) return <div className={`hero-side ${align}`}><span className="hero-name">{side.label || 'TBD'}</span></div>;
  return <div className={`hero-side ${align}`}>
    <TeamLogo team={{ name: team?.name ?? participant.manager, logoUrl: team?.logoUrl ?? null }} size={36} />
    <Link className="hero-name" to={`/league/${participant.slug}/team/${participant.teamId}`}>{participant.manager}</Link>
    <span className="hero-club">{team?.name ?? ''}</span>
  </div>;
}

export function CupMatchHero({ cupId, round, match, data, final, odds, linked = true }: { cupId: CupId; round: CupRound; match: CupMatch; data: SummaryMap; final: boolean; odds?: { left: number; right: number } | null; linked?: boolean }) {
  const a = match.a.total;
  const b = match.b.total;
  const leading = a != null && b != null ? a > b ? 'a' : b > a ? 'b' : null : null;
  const decided = match.status === 'final' || match.status === 'bye';
  const chipFor = (side: CupMatch['a']) => cupId === 'jffl' && final && !decided && side.participant && side.participant.slug !== 'premier' ? 'Premier with a win' : null;
  const status = match.status === 'live' ? <span className="v2-live"><span aria-hidden="true" />Live</span>
    : <span className="v2-kicker">{match.status === 'final' ? 'Final' : match.status === 'tied' ? 'Old fashioned duel' : match.status === 'waiting' ? 'Upcoming' : ''}</span>;
  return <article className="v2-hero v2-cup-hero">
    {linked && <Link className="hero-link" to={`/cups/${cupId}/match/${match.id}`} aria-label={`${round.name}: ${match.a.participant?.manager ?? 'TBD'} ${points(a)}, ${match.b.participant?.manager ?? 'TBD'} ${points(b)}`} />}
    <div className="hero-head"><span className="v2-kicker">{round.name} · {weekText(match.weeks)}</span>{status}</div>
    <div className="hero-score">
      <HeroSide data={data} side={match.a} align="left" />
      <div className="hero-numbers">
        <span className={leading === 'b' ? 'trail' : ''}>{points(a)}</span>
        <span className={leading === 'a' ? 'trail' : ''}>{points(b)}</span>
      </div>
      <HeroSide data={data} side={match.b} align="right" />
    </div>
    {(chipFor(match.a) || chipFor(match.b)) && <div className="v2-cup-chips">
      <span>{chipFor(match.a) && <span className="v2-chip">{chipFor(match.a)}</span>}</span>
      <span>{chipFor(match.b) && <span className="v2-chip">{chipFor(match.b)}</span>}</span>
    </div>}
    {odds && <div className="hero-chance">
      <div className="hero-chance-text"><span>{odds.left}% to advance</span><span className="v2-muted">{odds.right}%</span></div>
      <div className="v2-bar" role="img" aria-label={`Chance to advance ${odds.left} to ${odds.right}`}><span className="lead" style={{ width: `${odds.left}%` }} /><span style={{ width: `${odds.right}%` }} /></div>
    </div>}
    {match.weeks.length > 1 && <ul className="v2-cup-legs">
      {match.weeks.map((week, index) => {
        const left = match.a.legs[index];
        const right = match.b.legs[index];
        const played = left != null || right != null;
        return <li key={week}><span>Leg {index + 1} · Week {week}</span><strong>{played ? `${points(left)}–${points(right)}` : '–'}</strong></li>;
      })}
    </ul>}
  </article>;
}

function ChampionCard({ cup, data }: { cup: Cup; data: SummaryMap }) {
  const champion = cup.champion!;
  const final = cup.rounds.at(-1)!;
  const match = final.matches[0];
  const won = match.a.participant?.key === champion.key ? match.a : match.b;
  const lost = won === match.a ? match.b : match.a;
  const team = teamOf(data, won);
  return <Link className="v2-card v2-champion" to={`/league/${champion.slug}/team/${champion.teamId}`}>
    <TeamLogo team={{ name: team?.name ?? champion.manager, logoUrl: team?.logoUrl ?? null }} size={48} />
    <div className="grow">
      <span className="v2-kicker"><Trophy size={13} aria-hidden="true" /> Champion</span>
      <strong>{champion.manager}</strong>
      <span className="v2-muted">Beat {lost.participant?.manager ?? 'TBD'} {points(won.total)}–{points(lost.total)} in {final.weeks.length > 1 ? 'weeks' : 'week'} {final.weeks.join(' + ')}</span>
    </div>
  </Link>;
}

/** The front of a cup: its champion, or the round being played now when only a few ties are left. */
export function CupHero({ cup, data }: { cup: Cup; data: SummaryMap }) {
  if (cup.champion) return <ChampionCard cup={cup} data={data} />;
  const round = cup.rounds.find(item => item.matches.some(match => ['live', 'tied', 'unavailable'].includes(match.status)))
    ?? cup.rounds.find(item => item.matches.some(match => match.status === 'waiting' && match.a.participant && match.b.participant));
  if (!round || round.matches.length > 2) return null;
  const final = round === cup.rounds.at(-1);
  return <div className="v2-stack">{round.matches.filter(match => match.status !== 'bye').map(match => <CupMatchHero key={match.id} cupId={cup.id} round={round} match={match} data={data} final={final} />)}</div>;
}
