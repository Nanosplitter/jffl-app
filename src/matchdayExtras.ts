import { liveWinChance, sideVariance, toOddsStarter } from './liveOdds.ts';
import { pointSpan, type BoardRow } from './matchday.ts';
import type { LiveEvent, LiveGame, RosteredPlayer } from './types.ts';

const round = (value: number) => Math.round(value * 100) / 100;

/* Big plays */

export interface SideKey { slug: string; teamId: string }

/** Big plays for the two sides of one match, newest first. */
export function matchEvents(sides: readonly { key: SideKey; side: 'left' | 'right'; events: readonly LiveEvent[] | null | undefined }[]): (LiveEvent & { side: 'left' | 'right' })[] {
  const rows: (LiveEvent & { side: 'left' | 'right' })[] = [];
  const seen = new Set<string>();
  for (const { key, side, events } of sides) {
    for (const event of events ?? []) {
      if (event.teamId !== key.teamId) continue;
      const id = `${key.slug}|${event.teamId}|${event.playerId}|${event.play ?? event.t}`;
      if (seen.has(id)) continue;
      seen.add(id);
      rows.push({ ...event, side });
    }
  }
  return rows.sort((a, b) => b.t - a.t || (b.play ?? '').localeCompare(a.play ?? '') || a.name.localeCompare(b.name));
}

const shown = (value: number) => value.toLocaleString('en-US', { maximumFractionDigits: 1 });

/** "Rushing TD · 45 rush yards". Two of a kind reads "2 Rushing TDs". */
export function eventText(event: Pick<LiveEvent, 'parts' | 'points' | 'text'>): string {
  if (event.text) return event.text;
  const parts = event.parts.map(part => {
    if (/yards$/.test(part.label)) return `${shown(part.count)} ${part.label}`;
    if (part.count === 1) return part.label;
    const plural = part.label.endsWith('TD') ? `${part.label}s` : part.label === 'Safety' ? 'Safeties' : `${part.label}s`;
    return `${shown(part.count)} ${plural}`;
  });
  if (parts.length) return parts.join(' · ');
  return event.points != null && event.points < 0 ? 'Points taken away' : 'Big gain';
}

/** A few words for what the player did: "38-yd catch", "TD run", "Interception thrown". */
export function playLabel(event: Pick<LiveEvent, 'kind' | 'role' | 'yards' | 'how' | 'parts' | 'points' | 'text'>): string {
  const yards = event.yards != null && event.yards > 0 ? `${event.yards}-yd ` : '';
  const role = event.role;
  if (role === 'patPasser' || role === 'patScorer') return '2-pt conversion';
  switch (event.kind) {
    case 'td':
      if (role === 'passer') return `${yards}TD pass`;
      if (role === 'receiver') return `${yards}TD catch`;
      if (role === 'rusher') return `${yards}TD run`;
      if (role === 'defense') return 'Defensive TD';
      if (role === 'kicker') return 'Extra point';
      return 'Return TD';
    case 'fg': return `${yards}field goal`;
    case 'safety': return 'Safety';
    case 'turnover':
      if (role === 'defense') return event.how === 'interception' ? 'Interception' : 'Fumble recovery';
      if (role === 'passer' && event.how === 'interception') return 'Interception thrown';
      return 'Fumble lost';
    case 'gain':
      if (role === 'passer') return `${yards}pass`;
      if (role === 'receiver') return `${yards}catch`;
      if (role === 'rusher') return `${yards}run`;
      return `${yards}gain`.trim();
    default: return eventText(event);
  }
}

/** A touchdown or a turnover is the headline. A long gain is quieter. */
export function eventTone(event: Pick<LiveEvent, 'parts' | 'points' | 'kind'>): 'score' | 'turnover' | 'gain' {
  if (event.kind === 'td' || event.kind === 'fg' || event.kind === 'safety') return event.points != null && event.points < 0 ? 'turnover' : 'score';
  if (event.kind === 'turnover') return event.points != null && event.points < 0 ? 'turnover' : 'score';
  if (event.kind === 'gain') return 'gain';
  if (event.parts.some(part => part.label === 'Interception thrown' || part.label === 'Fumble lost')) return 'turnover';
  if (event.parts.some(part => /TD$|Safety|Field goal|Interception$|Fumble recovery/.test(part.label))) return 'score';
  return event.points != null && event.points < 0 ? 'turnover' : 'gain';
}

/* Who swings it */

export interface ChanceSwing {
  name: string;
  side: 'left' | 'right';
  low: number;
  high: number;
  /** The left side's win chance if this player finishes at the low and at the high. */
  chanceAtLow: number;
  chanceAtHigh: number;
}

interface SwingSide { projected: number | null; offset: number; starters: readonly RosteredPlayer[]; rows: readonly BoardRow[] }

function leftChance(result: ReturnType<typeof liveWinChance>) {
  if (result == null) return null;
  return result === 'level' ? 50 : result.left;
}

/**
 * The open starter whose finish moves the win chance the most.
 * Their low and high replace their share of the projection, and their range leaves the uncertainty.
 */
export function chanceSwing(left: SwingSide, right: SwingSide, games: Record<string, LiveGame> | null | undefined, now: number, week: number): ChanceSwing | null {
  if (left.projected == null || right.projected == null) return null;
  const odds = (players: readonly RosteredPlayer[]) => players.map(player => toOddsStarter(player, week));
  const variance = (players: readonly RosteredPlayer[]) => sideVariance(odds(players), games, now, now, week);
  const leftVariance = variance(left.starters);
  const rightVariance = variance(right.starters);
  let best: ChanceSwing | null = null;
  for (const [sideName, side] of [['left', left], ['right', right]] as const) {
    for (const row of side.rows) {
      if (row.status !== 'yet' && row.status !== 'playing') continue;
      const span = pointSpan(row);
      if (!span || span.high - span.low < 1) continue;
      const without = variance(side.starters.filter(player => player.id !== row.player.id));
      const at = (finish: number) => {
        const moved = side.projected! + finish - span.center;
        return sideName === 'left'
          ? leftChance(liveWinChance(moved, right.projected, without, rightVariance, left.offset, right.offset))
          : leftChance(liveWinChance(left.projected, moved, leftVariance, without, left.offset, right.offset));
      };
      const low = at(span.low);
      const high = at(span.high);
      if (low == null || high == null) continue;
      const pick = { name: row.player.name, side: sideName, low: span.low, high: span.high, chanceAtLow: low, chanceAtHigh: high };
      if (!best || Math.abs(high - low) > Math.abs(best.chanceAtHigh - best.chanceAtLow)) best = pick;
    }
  }
  return best && best.chanceAtHigh !== best.chanceAtLow ? best : null;
}

/* Most important games */

export interface ImportantGame {
  key: string;
  teams: [string, string];
  detail: string;
  left: BoardRow[];
  right: BoardRow[];
  /** The left side's win chance if this game goes its way: its starters at their high, the other side's at their low. */
  chanceBest: number;
  /** And the other way round. */
  chanceWorst: number;
  /**
   * The left side's win chance along the range of ways this game can go, worst to best,
   * with how likely each is. A middling game is likelier than every player hitting a high or a low.
   */
  curve: { chance: number; weight: number }[];
}

/** Steps from the other side's best case (-1) to this side's best case (1). */
const CURVE_STEPS = [-1, -0.75, -0.5, -0.25, 0, 0.25, 0.5, 0.75, 1];
/** Spread of the likely outcomes, on that same scale. Each end is about two of these away. */
const CURVE_SPREAD = 0.45;

/**
 * NFL games still to finish, ranked by how far they can move the win chance.
 * A game with starters on one side only still counts.
 */
export function importantGames(left: SwingSide, right: SwingSide, games: Record<string, LiveGame> | null | undefined, now: number, week: number, limit = 3): ImportantGame[] {
  if (left.projected == null || right.projected == null) return [];
  const odds = (players: readonly RosteredPlayer[]) => players.map(player => toOddsStarter(player, week));
  const variance = (players: readonly RosteredPlayer[]) => sideVariance(odds(players), games, now, now, week);
  const grouped = new Map<string, { teams: [string, string]; detail: string; left: BoardRow[]; right: BoardRow[] }>();
  for (const [sideName, side] of [['left', left], ['right', right]] as const) {
    for (const row of side.rows) {
      if (row.status !== 'yet' && row.status !== 'playing') continue;
      if (!row.player.proTeam || !row.opponent) continue;
      const teams = [row.player.proTeam, row.opponent].sort() as [string, string];
      const key = teams.join('|');
      let game = grouped.get(key);
      if (!game) grouped.set(key, game = { teams, detail: row.detail, left: [], right: [] });
      game[sideName].push(row);
    }
  }
  const shift = (rows: readonly BoardRow[], end: 'low' | 'high') => rows.reduce((total, row) => {
    const span = pointSpan(row);
    return span ? total + span[end] - span.center : total;
  }, 0);
  const results: ImportantGame[] = [];
  for (const [key, game] of grouped) {
    const leftIds = new Set(game.left.map(row => row.player.id));
    const rightIds = new Set(game.right.map(row => row.player.id));
    const leftVariance = variance(left.starters.filter(player => !leftIds.has(player.id)));
    const rightVariance = variance(right.starters.filter(player => !rightIds.has(player.id)));
    const leftHigh = shift(game.left, 'high');
    const leftLow = shift(game.left, 'low');
    const rightHigh = shift(game.right, 'high');
    const rightLow = shift(game.right, 'low');
    const chanceAt = (step: number) => leftChance(liveWinChance(
      left.projected! + (step >= 0 ? step * leftHigh : -step * leftLow),
      right.projected! + (step >= 0 ? step * rightLow : -step * rightHigh),
      leftVariance, rightVariance, left.offset, right.offset,
    ));
    const best = chanceAt(1);
    const worst = chanceAt(-1);
    if (best == null || worst == null || best === worst) continue;
    const curve = CURVE_STEPS.flatMap(step => {
      const value = chanceAt(step);
      return value == null ? [] : [{ chance: value, weight: Math.round(Math.exp(-(step * step) / (2 * CURVE_SPREAD * CURVE_SPREAD)) * 100) / 100 }];
    });
    results.push({ key, ...game, chanceBest: best, chanceWorst: worst, curve });
  }
  return results.sort((a, b) => (b.chanceBest - b.chanceWorst) - (a.chanceBest - a.chanceWorst) || a.key.localeCompare(b.key)).slice(0, limit);
}
