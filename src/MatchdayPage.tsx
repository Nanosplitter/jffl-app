import type { CSSProperties } from 'react';
import { useEffect, useMemo, useState } from 'react';
import { chartMotionKey } from './changePulse';
import { useChangeFlash, useScoreDelta } from './useChangeFlash';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useAccount, useFollowed } from './account';
import { usePageLabel } from './BackLink';
import { ArchiveChart, useDarkMode } from './history/ArchiveChart';
import { chartTheme } from './history/archiveCharts';
import { baseOption, esc, type Theme } from './history/chartKit';
import { useLive, useLiveWeek, useRosters, useSummaries } from './data';
import { isFollowedTeam } from './follow';
import { finalsNote } from './finalsRematch';
import { useFinishedSeriesGames } from './useSeriesGames';
import { historicalStarters, rosterForWeek, withWeekRecord } from './lineups';
import { collapseGaps, forecastEnd, liveMatchChance, openVariance, recordedProjection, scoreChartScale, scoreLine, sideVariance, toOddsStarter, winChanceSeries, withNow } from './liveOdds';
import { benchRoster, compareKickoffWindows, matchdayMatches, matchFacts, matchTotal, playerBoard, pointSpan, pointsStillOut, windowMarkers, type BoardRow, type MatchdayMatch, type MatchFacts, type PlayerBoard } from './matchday';
import { OpponentLabel, PlayerLink, TeamMark } from './PlayerIdentity';
import { chanceSwing, eventTone, playLabel, importantGames, matchEvents, type ChanceSwing, type ImportantGame } from './matchdayExtras';
import { ScoreButton } from './ScoreButton';
import { MirroredStarters } from './v2/Starters';

const allRows = (board: PlayerBoard) => [...board.playing, ...board.yet.flatMap(group => group.players), ...board.bye, ...board.done];
import type { ScoringRule } from './scoreLines.ts';
import { MANAGERS, leagueInk, managerFor } from './reference';
import { RankMark } from './RankMark';
import { LEAGUES, type LeagueSlug, type LiveEvent, type LiveGame, type RosteredPlayer, type Team, type WeekLineup } from './types';
import { Fresh, points, record } from './ui';
import type { SummaryMap } from './competitions';

type SideFilter = 'left' | 'right' | 'both';
type ChartMode = 'chance' | 'score';

const clockFormat = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'short', hour: 'numeric', minute: '2-digit' });
const axisClock = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'short', hour: 'numeric' });
const axisMinute = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', minute: '2-digit' });

function axisWhen(time: number) {
  return axisMinute.format(time) === '00' ? axisClock.format(time) : clockFormat.format(time);
}

function useNarrow(query: string) {
  const [on, setOn] = useState(() => typeof window !== 'undefined' && window.matchMedia(query).matches);
  useEffect(() => {
    const media = window.matchMedia(query);
    const update = () => setOn(media.matches);
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, [query]);
  return on;
}

function projectedTotal(projected: number | null, offset: number) {
  if (projected == null || !Number.isFinite(projected) || !Number.isFinite(offset)) return null;
  return Math.round((projected + offset) * 100) / 100;
}

function Scoreboard({ match, chance, leftRank, rightRank, leftRecord, rightRecord, leftLogo, rightLogo, leftOut, rightOut, leftClub, rightClub }: {
  match: MatchdayMatch;
  chance: { left: number; right: number } | 'level' | null;
  leftRank: number | null;
  rightRank: number | null;
  leftRecord: string | null;
  rightRecord: string | null;
  leftLogo?: string | null;
  rightLogo?: string | null;
  leftOut: { count: number; low: number | null; high: number | null };
  rightOut: { count: number; low: number | null; high: number | null };
  leftClub?: string | null;
  rightClub?: string | null;
}) {
  const leftTotal = matchTotal(match.left.score, match.left.offset);
  const rightTotal = match.right ? matchTotal(match.right.score, match.right.offset) : null;
  const leftProjected = projectedTotal(match.left.projected, match.left.offset);
  const rightProjected = match.right ? projectedTotal(match.right.projected, match.right.offset) : null;
  const odds = chance === 'level' ? { left: 50, right: 50 } : chance;
  const status = match.status === 'final' ? 'Final' : match.status === 'upcoming' ? 'Upcoming' : 'Live';
  const leading = leftTotal != null && rightTotal != null ? leftTotal > rightTotal ? 'left' : rightTotal > leftTotal ? 'right' : null : null;
  const identity = (name: string, slug: LeagueSlug, rank: number | null, season: string | null, logo: string | null | undefined, align: 'left' | 'right', href: string, club: string | null) => <Link className={`mb-side ${align}`} to={href}>
    <span className="v2-logo" aria-hidden="true">{logo && <img src={logo} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={event => { event.currentTarget.hidden = true; }} />}<span>{(club ?? name).split(/\s+/).slice(0, 2).map(word => word[0]?.toUpperCase()).join('')}</span></span>
    <span className="mb-copy"><span className="mb-name" data-league={slug}><RankMark value={rank} />{name}</span>{(club || season) && <span className="mb-club">{club ?? season}</span>}</span>
  </Link>;
  const line = (out: { count: number }, projected: number | null) => match.status === 'final' ? null : `${out.count ? `${out.count} to play` : 'All played'}${projected != null ? ` · ${points(Math.round(projected))} projected` : ''}`;
  return <article className="match-board v2-board" aria-label={`${match.left.manager} vs ${match.right?.manager ?? 'bye'}`}>
    <div className="hero-head"><span className="v2-kicker">{match.label}</span>{status === 'Live' ? <span className="v2-live"><span aria-hidden="true" />Live</span> : <span className="v2-kicker">{status}</span>}</div>
    <div className="mb-row">
      {identity(match.left.manager, match.left.slug, leftRank, leftRecord, leftLogo, 'left', `/league/${match.left.slug}/team/${match.left.teamId}`, leftClub ?? null)}
      <div className="mb-score"><span className={leading === 'right' ? 'trail' : ''}>{points(leftTotal)}</span><span className={leading === 'left' ? 'trail' : ''}>{points(rightTotal)}</span></div>
      {match.right ? identity(match.right.manager, match.right.slug, rightRank, rightRecord, rightLogo, 'right', `/league/${match.right.slug}/team/${match.right.teamId}`, rightClub ?? null) : <span className="mb-side right v2-muted">Bye</span>}
    </div>
    {match.status !== 'final' && <div className="mb-left"><span>{line(leftOut, leftProjected)}</span>{match.right && <span>{line(rightOut, rightProjected)}</span>}</div>}
    {odds && <div className="hero-chance">
      <div className="hero-chance-text"><span className={odds.left >= odds.right ? '' : 'v2-muted'}>{odds.left}%</span><span className="v2-kicker">Win chance</span><span className={odds.right > odds.left ? '' : 'v2-muted'}>{odds.right}%</span></div>
      <div className="v2-bar" role="img" aria-label={`${match.left.manager} ${odds.left} percent. ${match.right?.manager ?? 'Bye'} ${odds.right} percent.`}><span className={odds.left >= odds.right ? 'lead' : ''} style={{ width: `${odds.left}%` }} /><span className={odds.right > odds.left ? 'lead' : ''} style={{ width: `${odds.right}%` }} /></div>
    </div>}
  </article>;
}

function ProjectionSide({ current, align }: { current: number | null; align?: 'right' }) {
  return <span className={align === 'right' ? 'is-right' : ''}>
    {current != null ? <><strong>{points(current)}</strong> projected</> : '—'}
  </span>;
}

function RemainingSide({ out, align }: { out: { count: number; low: number | null; high: number | null }; align?: 'right' }) {
  const range = out.low != null && out.high != null ? `${points(out.low)}–${points(out.high)} points left` : null;
  return <span className={align === 'right' ? 'is-right' : ''}>
    <strong>{out.count ? `${out.count} still to play` : 'All in'}</strong>
    <small>{out.count && range ? range : 'No projected points left'}</small>
  </span>;
}

const SLIDER_HEIGHT = 28;
const SLIDER_BOTTOM = 4;

function matchZoom(theme: Theme) {
  const range = { xAxisIndex: 0, filterMode: 'none' as const, minSpan: 4, showDetail: false };
  return [
    { ...range, type: 'inside' as const, zoomOnMouseWheel: true, moveOnMouseMove: false, moveOnMouseWheel: false },
    {
      ...range, type: 'slider' as const, height: SLIDER_HEIGHT, bottom: SLIDER_BOTTOM,
      moveHandleSize: 0, brushSelect: false, handleSize: '100%',
      borderColor: theme.line, textStyle: { color: theme.muted },
      fillerColor: theme.dark ? 'rgba(74,168,221,0.25)' : 'rgba(0,118,182,0.18)',
    },
  ];
}

function chartOption(dark: boolean, mode: ChartMode, leftName: string, rightName: string, pointsIn: { t: number; chance: number; scoreLeft: number | null; scoreRight: number | null; projectedLeft: number | null; projectedRight: number | null }[], markers: { label: string; at: number }[], outlook: { end: number; leftSd: number; rightSd: number } | null) {
  const { theme } = chartTheme(dark);
  const leftColor = theme.palette[0];
  const rightColor = theme.palette[1];
  const warp = collapseGaps(pointsIn.map(point => point.t * 1000));
  const marker = markers.map(item => ({ xAxis: warp.toX(item.at), label: { formatter: item.label, color: theme.muted, fontSize: 10 } }));
  const tip = (time: number, rows: string[]) => `<div>${esc(clockFormat.format(time))}</div>${rows.map(row => `<div>${row}</div>`).join('')}`;
  if (mode === 'score') {
    const last = pointsIn[pointsIn.length - 1];
    const nowMs = last.t * 1000;
    const endMs = outlook && outlook.end > nowMs + 60_000 ? outlook.end : nowMs;
    const nowW = warp.toX(nowMs);
    const scale = scoreChartScale(warp.toX(pointsIn[0].t * 1000), nowW, nowW + (endMs - nowMs));
    const plot = (time: number) => scale.toX(warp.toX(time));
    const real = (x: number) => warp.fromX(scale.fromX(x));
    const quiet = { axisLine: { show: false }, axisTick: { show: false }, splitLine: { show: false } };
    const scored = (name: string, color: string, value: (point: typeof pointsIn[number]) => number | null) => ({
      name, type: 'line' as const, showSymbol: false, connectNulls: false, color, z: 3,
      lineStyle: { width: 2.5 },
      data: pointsIn.flatMap(point => {
        const score = value(point);
        return score == null ? [] : [{ value: [plot(point.t * 1000), score] as [number, number] }];
      }),
    });
    const projected = (name: string, color: string, score: number | null, finish: number | null) => score == null || finish == null || endMs <= nowMs ? [] : [{
      name: `${name} projected`, type: 'line' as const, showSymbol: false, color, z: 2,
      lineStyle: { width: 1.5, type: 'dashed' as const },
      data: [{ value: [plot(nowMs), score] as [number, number] }, { value: [plot(endMs), finish] as [number, number] }],
    }];
    const cone = (stack: string, color: string, score: number | null, finish: number | null, sd: number) => {
      if (score == null || finish == null || sd < 0.5 || endMs <= nowMs) return [];
      const hidden = { symbol: 'none' as const, silent: true, legendHoverLink: false, lineStyle: { opacity: 0 }, tooltip: { show: false }, emphasis: { disabled: true } };
      return [
        { ...hidden, name: `${stack} low`, type: 'line' as const, stack, data: [[plot(nowMs), score], [plot(endMs), finish - sd]], areaStyle: { opacity: 0 } },
        { ...hidden, name: `${stack} span`, type: 'line' as const, stack, data: [[plot(nowMs), 0], [plot(endMs), sd * 2]], areaStyle: { color, opacity: 0.35 } },
      ];
    };
    const base = baseOption(theme, { top: 8 });
    return {
      ...base,
      legend: undefined,
      dataZoom: matchZoom(theme),
      grid: { ...base.grid, top: 8, bottom: SLIDER_BOTTOM + SLIDER_HEIGHT + 14 },
      tooltip: { ...base.tooltip, trigger: 'axis' as const, axisPointer: { type: 'line' as const, lineStyle: { color: theme.muted, type: 'dashed' as const } }, formatter: (params: { axisValue?: number; data?: { value?: [number, number] } | [number, number]; seriesName?: string; marker?: string }[]) => {
        const axisTime = params.map(item => item.axisValue).find(value => value != null);
        if (axisTime == null) return '';
        const time = real(axisTime);
        const future = time > nowMs + 30_000;
        if (future) {
          const bands = [
            { name: leftName, color: leftColor, score: last.scoreLeft, finish: last.projectedLeft, sd: outlook?.leftSd ?? 0 },
            { name: rightName, color: rightColor, score: last.scoreRight, finish: last.projectedRight, sd: outlook?.rightSd ?? 0 },
          ];
          const span = Math.max(endMs - nowMs, 1);
          const place = Math.min(1, Math.max(0, (time - nowMs) / span));
          const shown = (value: number) => {
            const rounded = Math.round(value * 10) / 10;
            return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
          };
          const dot = (color: string) => `<span style="display:inline-block;margin-right:4px;border-radius:10px;width:10px;height:10px;background-color:${esc(color)}"></span>`;
          return tip(time, bands.flatMap(band => {
            if (band.score == null || band.finish == null || band.sd < 0.5) return [];
            const at = (end: number) => band.score! + (end - band.score!) * place;
            const marker = params.find(item => item.seriesName === `${band.name} projected`)?.marker || dot(band.color);
            return [
              `${marker} ${esc(band.name)} projected ${shown(at(band.finish))}`,
              `${marker} Low ${shown(at(band.finish - band.sd))} · High ${shown(at(band.finish + band.sd))}`,
            ];
          }));
        }
        const rows = params.filter(item => item.seriesName && !item.seriesName.includes('range') && !item.seriesName.endsWith(' projected') && item.data);
        return tip(time, rows.map(item => {
          const value = Array.isArray(item.data) ? item.data[1] : item.data?.value?.[1];
          return `${item.marker ?? ''} ${esc(item.seriesName)} ${esc(value)}`;
        }));
      } },
      xAxis: { type: 'time' as const, ...(scale.compressed ? { min: scale.min, max: scale.max } : {}), axisLabel: { color: theme.muted, hideOverlap: true, formatter: (value: number) => axisWhen(real(value)) }, ...quiet },
      yAxis: { type: 'value' as const, scale: true, axisLabel: { color: theme.muted }, ...quiet },
      series: [
        ...cone('left-range', leftColor, last.scoreLeft, last.projectedLeft, outlook?.leftSd ?? 0),
        ...cone('right-range', rightColor, last.scoreRight, last.projectedRight, outlook?.rightSd ?? 0),
        scored(leftName, leftColor, point => point.scoreLeft),
        scored(rightName, rightColor, point => point.scoreRight),
        ...projected(leftName, leftColor, last.scoreLeft, last.projectedLeft),
        ...projected(rightName, rightColor, last.scoreRight, last.projectedRight),
      ],
    };
  }
  const last = pointsIn[pointsIn.length - 1];
  const spanStart = pointsIn[0].t * 1000;
  const spanEnd = last.t * 1000;
  const inWindow = marker.filter(item => item.xAxis >= warp.toX(spanStart) && item.xAxis <= warp.toX(spanEnd));
  const base = baseOption(theme, { top: 28 });
  return {
    ...base,
    legend: undefined,
    dataZoom: matchZoom(theme),
    grid: { ...base.grid, bottom: SLIDER_BOTTOM + SLIDER_HEIGHT + 14 },
    tooltip: { ...baseOption(theme).tooltip, trigger: 'axis' as const, formatter: (params: { data?: { value?: [number, number]; point?: typeof pointsIn[number] } }[]) => {
      const item = params.find(entry => entry.data?.point);
      const point = item?.data?.point;
      if (!point) return '';
      return tip(point.t * 1000, [
        `${esc(leftName)} ${point.chance}% to win`,
        `${esc(rightName)} ${100 - point.chance}%`,
        `Score ${point.scoreLeft ?? '—'}–${point.scoreRight ?? '—'}`,
        `Projected ${point.projectedLeft ?? '—'}–${point.projectedRight ?? '—'}`,
      ]);
    } },
    xAxis: { type: 'time' as const, axisLabel: { color: theme.muted, hideOverlap: true, formatter: (value: number) => axisWhen(warp.fromX(value)) } },
    yAxis: { type: 'value' as const, min: 0, max: 100, interval: 50, axisLabel: { color: theme.muted, formatter: '{value}%' }, splitLine: { show: false }, axisTick: { show: false } },
    series: [{
      name: leftName, type: 'line' as const, showSymbol: false, smooth: 0.2, color: leftColor,
      lineStyle: { width: 2.5, color: leftColor },
      areaStyle: { color: leftColor, opacity: 0.14 },
      markLine: { silent: true, symbol: 'none', lineStyle: { type: 'dashed' as const, color: theme.line }, label: { color: theme.muted, fontSize: 10 }, data: [{ yAxis: 50, label: { show: false } }, ...inWindow] },
      markPoint: { symbol: 'circle', symbolSize: 8, itemStyle: { color: leftColor }, label: { formatter: `${last.chance}%`, color: theme.text, fontWeight: 650, position: 'bottom' as const }, data: [{ coord: [warp.toX(spanEnd), last.chance] }] },
      data: pointsIn.map(point => ({ value: [warp.toX(point.t * 1000), point.chance], point })),
    }],
  };
}

function ChanceChart({ match, seriesLeft, seriesRight, leftStarters, rightStarters, games, now, markers, final, loading }: {
  final?: boolean;
  /** The saved score history has not arrived yet. */
  loading?: boolean;
  match: MatchdayMatch;
  seriesLeft: { t: number[]; s: (number | null)[]; p: (number | null)[] } | null;
  seriesRight: { t: number[]; s: (number | null)[]; p: (number | null)[] } | null;
  leftStarters: ReturnType<typeof toOddsStarter>[];
  rightStarters: ReturnType<typeof toOddsStarter>[];
  games: Record<string, LiveGame>;
  now: number;
  markers: { label: string; at: number }[];
}) {
  const dark = useDarkMode();
  const narrow = useNarrow('(max-width: 720px)');
  const replay = final && !recordedProjection(seriesLeft) && !recordedProjection(seriesRight);
  const history = useMemo(() => {
    const left = final ? seriesLeft : withNow(seriesLeft, Math.floor(now / 1000), match.left.score, match.left.projected);
    const right = match.right ? final ? seriesRight : withNow(seriesRight, Math.floor(now / 1000), match.right.score, match.right.projected) : null;
    return winChanceSeries(left, right, at => ({
      left: sideVariance(leftStarters, games, at, now, match.week),
      right: sideVariance(rightStarters, games, at, now, match.week),
    }), match.left.offset, match.right?.offset ?? 0);
  }, [final, games, leftStarters, match, now, rightStarters, seriesLeft, seriesRight]);
  const scores = useMemo(
    () => scoreLine(seriesLeft, seriesRight, match.left.offset, match.right?.offset ?? 0),
    [match.left.offset, match.right, seriesLeft, seriesRight],
  );
  const outlook = useMemo(() => final ? null : ({
    end: Math.max(forecastEnd(leftStarters, games, now, match.week), forecastEnd(rightStarters, games, now, match.week)),
    leftSd: Math.sqrt(openVariance(leftStarters, games, now, match.week)),
    rightSd: Math.sqrt(openVariance(rightStarters, games, now, match.week)),
  }), [final, games, leftStarters, match.week, now, rightStarters]);
  const scorePoints = replay ? scores : history;
  const chanceFresh = useChangeFlash(chartMotionKey('chance', history[history.length - 1]));
  const scoreFresh = useChangeFlash(chartMotionKey('score', scorePoints[scorePoints.length - 1]));
  const { theme } = chartTheme(dark);
  if (!match.right) return null;
  const chanceReady = history.length >= 2;
  const scoreReady = scorePoints.length >= 2;
  const height = narrow ? 248 : 288;
  const empty = loading ? 'Loading score history…' : final ? 'No score history was recorded for this week.' : 'History starts with the next update.';
  const card = (mode: ChartMode, title: string, ready: boolean, points: typeof history, pulse: number) => <section className="matchday-chart" aria-label={title}>
    {pulse > 0 && <span key={pulse} className="matchday-flash" aria-hidden="true" />}
    <h3 className="matchday-chart-title">{title}</h3>
    {ready
      ? <ArchiveChart dragZoom option={chartOption(dark, mode, match.left.manager, match.right!.manager, points, markers, outlook)} summary={`${match.left.manager} against ${match.right!.manager}: ${title}. Drag across the chart to zoom in on that stretch, or pinch on a phone. One finger reads the point under it. Use the slider too. Double-click to reset.`} height={height} motionKey={chartMotionKey(mode, points[points.length - 1])} />
      : <p className="matchday-empty">{mode === 'chance' && replay && scoreReady ? 'Win chance wasn\u2019t recorded for this week.' : empty}</p>}
    {mode === 'score' && replay && ready && <p className="source-note">Rebuilt from the play-by-play. The line ends on the official score.</p>}
    <div className="matchday-chart-names">
      <p className="chance-edge"><span style={{ background: theme.palette[0] }} />{match.left.manager}</p>
      <p className="chance-edge"><span style={{ background: theme.palette[1] }} />{match.right!.manager}</p>
    </div>
  </section>;
  return <div className="matchday-charts">
    {card('chance', 'Win chance', chanceReady, history, chanceFresh)}
    {card('score', 'Score', scoreReady, scorePoints, scoreFresh)}
  </div>;
}

function PlayerLine({ row, scoring }: { row: BoardRow; scoring: ScoringRule[] }) {
  const playing = row.status === 'playing';
  const gap = playing ? row.gap : row.gap != null && Math.abs(row.gap) >= 1 ? row.gap : null;
  const waiting = row.status === 'yet' || row.status === 'bye';
  const shown = waiting ? row.player.projectedPoints : row.player.weekPoints;
  const pulse = useChangeFlash(shown == null ? '' : String(shown), row.player.id);
  const change = useScoreDelta(waiting ? null : row.player.weekPoints, `${row.player.teamId}:${row.player.id}`);
  const explain = !waiting && (row.player.weekPoints != null || row.player.scoreLines != null || Object.keys(row.player.weekStats).length > 0);
  const pace = gap == null ? null : Math.abs(gap) < 0.05 ? 'even' : gap > 0 ? `${points(gap)} ahead` : `${points(Math.abs(gap))} behind`;
  const projected = playing && row.player.projectedPoints != null ? `proj ${points(row.player.projectedPoints)}` : null;
  const delta = change.delta != null && <span key={change.pulse} className={`matchday-delta ${change.delta > 0 ? 'up' : 'down'}`} aria-label={`${change.delta > 0 ? 'Up' : 'Down'} ${points(Math.abs(change.delta))} points`}>{change.delta > 0 ? '+' : '−'}{points(Math.abs(change.delta))}</span>;
  if (row.status === 'done') {
    return <li className="matchday-player is-done">
      <PlayerLink player={row.player} injury={row.player.injuryStatus} />
      <span className="matchday-player-score">
        {delta}
        <ScoreButton key={pulse} player={row.player} value={points(shown)} explain={explain} flash={pulse > 0} scoring={scoring} />
      </span>
      <span className="matchday-chip">{row.opponent && <><OpponentLabel team={row.opponent} /><span className="matchday-chip-dot" aria-hidden="true">·</span></>}<span>{row.detail || 'Final'}</span>{pace && <><span className="matchday-chip-dot" aria-hidden="true">·</span><span className={gap! > 0 ? 'up' : gap! < 0 ? 'down' : ''}>{pace}</span></>}</span>
    </li>;
  }
  return <li className="matchday-player">
    <PlayerLink player={row.player} injury={row.player.injuryStatus} />
    <span className="matchday-player-score">
      {delta}
      <ScoreButton key={pulse} player={row.player} value={points(shown)} explain={explain} flash={pulse > 0} scoring={scoring} />
      <small className={gap == null ? '' : gap > 0 ? 'up' : gap < 0 ? 'down' : ''}>{waiting ? 'projected' : pace ?? ''}</small>
      {projected && <small>{projected}</small>}
    </span>
    {(row.opponent || row.detail) && <span className="matchday-chip">{row.opponent && <OpponentLabel team={row.opponent} />}{row.opponent && row.detail && <span className="matchday-chip-dot" aria-hidden="true">·</span>}{row.detail && <span>{row.detail}</span>}</span>}
    <RangeBar span={pointSpan(row)} quiet={row.status === 'bye'} />
  </li>;
}

function RangeBar({ span, quiet }: { span: { low: number; high: number; center: number } | null; quiet?: boolean }) {
  if (!span) return null;
  const low = points(span.low);
  const high = points(span.high);
  return <span className={`matchday-range compact${quiet ? ' quiet' : ''}`} title={quiet ? 'Usual weekly points' : 'Where this player can still finish'} aria-label={`${quiet ? 'Usual points' : 'Can finish'} from ${low} to ${high}, expected ${points(span.center)}`}>
    <span>{low}</span>
    <span className="track-col"><span className="track" /><span className="matchday-range-mid">{points(span.center)}</span></span>
    <span>{high}</span>
  </span>;
}

function BoardColumn({ rows, name, side, scoring }: { rows: BoardRow[]; name: string; side: 'left' | 'right'; scoring: ScoringRule[] }) {
  if (!rows.length) return <span />;
  return <div className={`matchday-column side-${side}`}>
    <p className="matchday-column-name">{name}</p>
    <ul className="matchday-players">{rows.map(row => <PlayerLine key={row.player.id} row={row} scoring={scoring} />)}</ul>
  </div>;
}

function PlayerColumns({ left, right, showLeft, showRight, leftName, rightName, leftScoring, rightScoring }: { left: BoardRow[]; right: BoardRow[]; showLeft: boolean; showRight: boolean; leftName: string; rightName: string; leftScoring: ScoringRule[]; rightScoring: ScoringRule[] }) {
  return <div className={`matchday-pair${showLeft && showRight ? '' : ' single'}`}>
    {showLeft && <BoardColumn rows={left} name={leftName} side="left" scoring={leftScoring} />}
    {showRight && <BoardColumn rows={right} name={rightName} side="right" scoring={rightScoring} />}
  </div>;
}

function Board({ left, right, showLeft, showRight, leftName, rightName, leftScoring, rightScoring }: {
  left: PlayerBoard;
  right: PlayerBoard | null;
  showLeft: boolean;
  showRight: boolean;
  leftName: string;
  rightName: string;
  leftScoring: ScoringRule[];
  rightScoring: ScoringRule[];
}) {
  const empty: PlayerBoard = { playing: [], above: [], below: [], yet: [], bye: [], done: [] };
  const other = right ?? empty;
  const both = showLeft && showRight;
  const finished = (rows: BoardRow[], direction: number) => rows.filter(row => row.status === 'done' && row.gap != null && Math.sign(row.gap) === direction);
  const close = (board: PlayerBoard) => board.done.filter(row => row.gap == null || Math.abs(row.gap) < 1);
  const yetWindows = [...new Set([...left.yet.map(group => group.window), ...other.yet.map(group => group.window)])].sort(compareKickoffWindows);
  const playing = { title: 'Playing now', left: left.playing, right: other.playing };
  const later: { title: string; left: BoardRow[]; right: BoardRow[] }[] = [
    { title: 'Beat their projection', left: finished(left.above, 1), right: finished(other.above, 1) },
    { title: 'Missed their projection', left: finished(left.below, -1), right: finished(other.below, -1) },
  ];
  const block = (section: { title: string; left: BoardRow[]; right: BoardRow[] }) => (section.left.length || section.right.length)
    ? <section key={section.title}><h3>{section.title}</h3><PlayerColumns left={section.left} right={section.right} showLeft={showLeft} showRight={showRight} leftName={leftName} rightName={rightName} leftScoring={leftScoring} rightScoring={rightScoring} /></section>
    : null;
  return <div className="matchday-board">
    <div className={`matchday-pair matchday-board-names${both ? '' : ' single'}`}><span className={showLeft ? 'side-left' : 'matchday-hidden'}>{leftName}</span><span className={showRight ? 'side-right' : 'matchday-hidden'}>{rightName}</span></div>
    {block(playing)}
    {yetWindows.length > 0 && <section><h3>Yet to play</h3>{yetWindows.map(window => <div key={window}><p className="matchday-window">{window}</p><PlayerColumns left={left.yet.find(group => group.window === window)?.players ?? []} right={other.yet.find(group => group.window === window)?.players ?? []} showLeft={showLeft} showRight={showRight} leftName={leftName} rightName={rightName} leftScoring={leftScoring} rightScoring={rightScoring} /></div>)}</section>}
    {later.map(block)}
    {(left.bye.length || other.bye.length) > 0 && <section><h3>Bye</h3><PlayerColumns left={left.bye} right={other.bye} showLeft={showLeft} showRight={showRight} leftName={leftName} rightName={rightName} leftScoring={leftScoring} rightScoring={rightScoring} /></section>}
    {(close(left).length || close(other).length) > 0 && <section><h3>On pace</h3><PlayerColumns left={close(left)} right={close(other)} showLeft={showLeft} showRight={showRight} leftName={leftName} rightName={rightName} leftScoring={leftScoring} rightScoring={rightScoring} /></section>}
  </div>;
}

function MatchInsights({ facts, swing, leftName }: { facts: MatchFacts; swing?: ChanceSwing | null; leftName: string }) {
  if (!facts.catchup && !facts.swing && !facts.lineup && !swing) return null;
  return <div className="matchday-insights">
    {facts.catchup && <article className="matchday-insight">
      <p className="eyebrow">{facts.catchup === 'level' ? 'Projection' : `What ${facts.catchup.name} needs to win`}</p>
      <strong>{facts.catchup === 'level' ? 'Level' : points(facts.catchup.amount)}</strong>
      <p>{facts.catchup === 'level' ? 'Both sides are projected to finish even.' : 'This many points better than predicted.'}</p>
    </article>}
    {swing ? <SwingCard swing={swing} leftName={leftName} /> : facts.swing && <article className="matchday-insight">
      <p className="eyebrow">Widest range still out</p>
      <strong>{facts.swing.name}</strong>
      <div className="matchday-range" aria-label={`${facts.swing.name} can finish between ${points(facts.swing.low)} and ${points(facts.swing.high)}`}><span>{points(facts.swing.low)}</span><span className="track" /><span>{points(facts.swing.high)}</span></div>
      <p>Where this player can still finish.</p>
    </article>}
    {facts.lineup && <article className="matchday-insight"><p className="eyebrow">A lineup that would have won</p><p>{facts.lineup}</p></article>}
  </div>;
}

const playDay = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'short' });
const playTime = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit', hour12: true });
/** "Kenneth Walker III" reads as "K. Walker III", the way a box score lists players. */
const shortName = (name: string) => { const [first, ...rest] = name.split(' '); return rest.length && first.length > 2 && !first.includes('.') ? `${first[0]}. ${rest.join(' ')}` : name; };
const BIG_PLAYS_SHOWN = 5;

function BigPlays({ events, leftName, rightName }: { events: (LiveEvent & { side: 'left' | 'right' })[]; leftName: string; rightName: string }) {
  const [all, setAll] = useState(false);
  const { theme } = chartTheme(useDarkMode());
  if (!events.length) return null;
  const shownEvents = all ? events : events.slice(0, BIG_PLAYS_SHOWN);
  return <section className="matchday-insight matchday-plays" aria-label="Big plays">
    <p className="eyebrow">Big plays</p>
    <ol>
      {shownEvents.map(event => {
        const tone = eventTone(event);
        const owner = event.side === 'left' ? leftName : rightName;
        const change = event.points != null && event.points !== 0 ? `${event.points > 0 ? '+' : '−'}${points(Math.abs(event.points))}` : null;
        const who = <span className="play-who">
          <Link to={`/players/${event.playerId}`} title={event.name}>{shortName(event.name)}</Link>
          <span className="play-label">{playLabel(event)}</span>
        </span>;
        const pts = <span className={`play-pts ${event.points != null && event.points < 0 ? 'down' : ''}`}>{change}</span>;
        return <li key={`${event.side}-${event.playerId}-${event.play ?? event.t}`} className={`play-${tone} side-${event.side}`} style={{ '--side': theme.palette[event.side === 'left' ? 0 : 1] } as CSSProperties} title={event.text ?? undefined} aria-label={`${owner}: ${event.name}, ${playLabel(event)}${change ? `, ${change} points` : ''}`}>
          <span className="play-half play-left">{event.side === 'left' && <>{who}{pts}</>}</span>
          <time className="play-when"><span>{playDay.format(event.t * 1000)}</span>{playTime.format(event.t * 1000).replace(/s?[AP]M$/, '')}</time>
          <span className="play-half play-right">{event.side === 'right' && <>{pts}{who}</>}</span>
        </li>;
      })}
    </ol>
    {events.length > BIG_PLAYS_SHOWN && <button type="button" className="matchday-more" onClick={() => setAll(value => !value)}>{all ? 'Show fewer' : `Show all ${events.length}`}</button>}
  </section>;
}

function SwingCard({ swing, leftName }: { swing: ChanceSwing; leftName: string }) {
  return <article className="matchday-insight">
    <p className="eyebrow">Who swings it</p>
    <strong>{swing.name}</strong>
    <div className="matchday-range" aria-label={`${swing.name} can finish between ${points(swing.low)} and ${points(swing.high)}`}><span>{points(swing.low)}</span><span className="track" /><span>{points(swing.high)}</span></div>
    <span className="shared-caption">{leftName}’s win chance</span>
    <p className="swing-odds"><span>At {points(swing.low)} pts <b>{swing.chanceAtLow}%</b></span><span>At {points(swing.high)} pts <b>{swing.chanceAtHigh}%</b></span></p>
  </article>;
}

/** Shading along 0–100%: darker where this game is more likely to leave the win chance. */
function heat(curve: ImportantGame['curve'], color: string) {
  if (!curve.length) return undefined;
  const sorted = [...curve].sort((x, y) => x.chance - y.chance);
  const stop = (point: { chance: number; weight: number }) => `color-mix(in srgb, ${color} ${Math.round(15 + point.weight * 85)}%, transparent) ${point.chance}%`;
  const first = sorted[0].chance;
  const last = sorted[sorted.length - 1].chance;
  return `linear-gradient(to right, transparent 0%, transparent ${first}%, ${sorted.map(stop).join(', ')}, transparent ${last}%, transparent 100%)`;
}

function ImportantGamesCard({ games, leftName, rightName, now }: { games: ImportantGame[]; leftName: string; rightName: string; now: number | null }) {
  const dark = useDarkMode();
  const { theme } = chartTheme(dark);
  if (!games.length) return null;
  const names = (rows: BoardRow[]) => rows.map(row => row.player.name).join(', ');
  return <article className="matchday-insight matchday-shared">
    <p className="eyebrow">Most important games</p>
    <ol>
      {games.map(game => <li key={game.key}>
        <span className="shared-head"><span className="player-opponent"><TeamMark team={game.teams[0]} /></span><span className="shared-vs">vs</span><span className="player-opponent"><TeamMark team={game.teams[1]} /></span><small>{game.detail}</small></span>
        {game.left.length > 0 && <span className="shared-side side-left"><b>{leftName}</b> {names(game.left)}</span>}
        {game.right.length > 0 && <span className="shared-side side-right"><b>{rightName}</b> {names(game.right)}</span>}
        <span className="shared-odds" aria-label={`If this game goes badly for ${leftName}, their chance of winning drops to ${game.chanceWorst} percent. If it goes well, it rises to ${game.chanceBest} percent.`}>
          <span className="shared-bar" style={{ backgroundImage: heat(game.curve, theme.palette[0]) }}>
            {now != null && <span className="shared-now" style={{ left: `${now}%` }} title={`Now ${now}%`} />}
          </span>
          <span className="shared-ends">
            <span>Worst case <b>{game.chanceWorst}%</b></span>
            {now != null && <span className="shared-now-label">Now <b>{now}%</b></span>}
            <span>Best case <b>{game.chanceBest}%</b></span>
          </span>
        </span>
      </li>)}
    </ol>
  </article>;
}

function seasonRecord(team: Team | null) {
  if (!team || team.wins == null || team.losses == null) return null;
  return record(team);
}

function scoredBench(players: { points: number | null }[]) {
  const scored = players.filter(player => player.points != null && Number.isFinite(player.points));
  if (!scored.length) return null;
  return Math.round(scored.reduce((total, player) => total + (player.points ?? 0), 0) * 100) / 100;
}

function BenchRosters({ bench }: { bench: NonNullable<MatchFacts['bench']> }) {
  if (!bench.leftPlayers.length && !bench.rightPlayers.length) return null;
  const total = (value: number | null) => value == null ? '—' : points(value);
  return <article className="matchday-insight matchday-side-bench">
    <p className="eyebrow">Bench points</p>
    <div className="matchday-bench"><span>{bench.leftName}<strong>{total(bench.left)}</strong></span>{bench.rightName && <span>{bench.rightName}<strong>{total(bench.right)}</strong></span>}</div>
    <div className={`matchday-bench-rosters${bench.rightName ? '' : ' single'}`}>
      <BenchList name={bench.leftName} players={bench.leftPlayers} />
      {bench.rightName && <BenchList name={bench.rightName} players={bench.rightPlayers} />}
    </div>
  </article>;
}

function BenchList({ name, players }: { name: string; players: { id: string; name: string; points: number | null }[] }) {
  return <ul aria-label={`${name} bench`}>
    {players.length ? players.map(player => <li key={player.id}><span>{player.name}</span><strong>{player.points == null ? '—' : points(player.points)}</strong></li>) : <li className="is-empty">None</li>}
  </ul>;
}

function pastBoard(starters: RosteredPlayer[], games: Record<string, LiveGame>): PlayerBoard {
  const done = starters.map(player => ({ player, status: 'done' as const, gap: null, progress: 1, spread: 0, detail: 'Final', window: '', opponent: games[player.proTeam]?.opponent ?? null }));
  return { playing: [], above: [], below: [], yet: [], bye: [], done };
}

function PastBoardView({ left, right, showLeft, showRight, leftName, rightName, leftScoring, rightScoring }: { left: BoardRow[]; right: BoardRow[]; showLeft: boolean; showRight: boolean; leftName: string; rightName: string; leftScoring: ScoringRule[]; rightScoring: ScoringRule[] }) {
  return <div className="matchday-board">
    <div className={`matchday-pair matchday-board-names${showLeft && showRight ? '' : ' single'}`}><span className={showLeft ? 'side-left' : 'matchday-hidden'}>{leftName}</span><span className={showRight ? 'side-right' : 'matchday-hidden'}>{rightName}</span></div>
    <section><h3>Final lineups</h3>{left.length || right.length ? <PlayerColumns left={left} right={right} showLeft={showLeft} showRight={showRight} leftName={leftName} rightName={rightName} leftScoring={leftScoring} rightScoring={rightScoring} /> : <p className="matchday-empty">Lineups for this week are not published yet.</p>}</section>
  </div>;
}

function MatchSection({ match, players, games, liveSeries, liveEvents, historyLoading, now, filter, narrow, teamFor, lineups, scoring }: {
  match: MatchdayMatch;
  liveEvents: (slug: LeagueSlug) => LiveEvent[];
  historyLoading: boolean;
  lineups?: Partial<Record<LeagueSlug, WeekLineup[] | undefined>> | null;
  players: Partial<Record<LeagueSlug, RosteredPlayer[]>>;
  games: Record<string, LiveGame>;
  liveSeries: (slug: LeagueSlug, teamId: string) => { t: number[]; s: (number | null)[]; p: (number | null)[] } | null;
  now: number;
  filter: SideFilter;
  narrow: boolean;
  teamFor: (slug: LeagueSlug, teamId: string) => Team | null;
  scoring: Partial<Record<LeagueSlug, ScoringRule[]>>;
}) {
  const leftTeam = teamFor(match.left.slug, match.left.teamId);
  const played = useFinishedSeriesGames();
  const history = match.right ? finalsNote(match.left.manager, match.right.manager, 'latest', played) : null;
  const plays = matchEvents([
    { key: match.left, side: 'left', events: liveEvents(match.left.slug) },
    ...(match.right ? [{ key: match.right, side: 'right' as const, events: liveEvents(match.right.slug) }] : []),
  ]);
  const playsCard = <BigPlays events={plays} leftName={match.left.manager} rightName={match.right?.manager ?? ''} />;
  if (lineups) {
    const startersFor = (slug: LeagueSlug, teamId: string) => (historicalStarters(lineups[slug], teamId, match.week, players[slug]) ?? []).map(player => withWeekRecord(player, players[slug], match.week));
    const rightSide = match.right;
    const leftStarters = startersFor(match.left.slug, match.left.teamId);
    const rightStarters = rightSide ? startersFor(rightSide.slug, rightSide.teamId) : [];
    const pastRightTeam = rightSide ? teamFor(rightSide.slug, rightSide.teamId) : null;
    const noOut = { count: 0, low: null, high: null };
    const unscored = (rows: RosteredPlayer[]) => rows.map(row => toOddsStarter({ ...row, weekPoints: null }, match.week));
    const pastMarkers = windowMarkers([...leftStarters, ...rightStarters].map(player => ({ kickoff: games[player.proTeam]?.kickoff })));
    const weekRoster = (slug: LeagueSlug, teamId: string) => rosterForWeek(lineups[slug], players[slug] ?? [], teamId, match.week) ?? [];
    const pastLeftRoster = weekRoster(match.left.slug, match.left.teamId);
    const pastRightRoster = rightSide ? weekRoster(rightSide.slug, rightSide.teamId) : [];
    const pastLeftBench = benchRoster(pastLeftRoster, match.left.teamId);
    const pastRightBench = rightSide ? benchRoster(pastRightRoster, rightSide.teamId) : [];
    const pastBench = {
      leftName: match.left.manager,
      rightName: rightSide?.manager ?? '',
      left: scoredBench(pastLeftBench),
      right: rightSide ? scoredBench(pastRightBench) : null,
      leftPlayers: pastLeftBench,
      rightPlayers: pastRightBench,
    };
    return <section className="matchday-match" id={`matchday-${match.id}`}>
      <header className="matchday-match-head"><p className="eyebrow">FINAL <span>/</span> WEEK {match.week}</p><h2><Link to={match.href}>{match.label}</Link></h2><p>{match.left.manager}{rightSide ? ` vs ${rightSide.manager}` : ' · Bye'}</p>{history && <Link className="finals-note" to={history.href}>{history.text}</Link>}</header>
      <div className="matchday-layout">
        <div className="matchday-main">
          <Scoreboard match={{ ...match, left: { ...match.left, projected: null }, right: rightSide && { ...rightSide, projected: null } }} chance={null} leftRank={leftTeam?.rank ?? null} rightRank={pastRightTeam?.rank ?? null} leftRecord={seasonRecord(leftTeam)} rightRecord={seasonRecord(pastRightTeam)} leftLogo={leftTeam?.logoUrl} rightLogo={pastRightTeam?.logoUrl} leftClub={leftTeam?.name} rightClub={pastRightTeam?.name} leftOut={noOut} rightOut={noOut} />
          <ChanceChart final loading={historyLoading} match={match} seriesLeft={liveSeries(match.left.slug, match.left.teamId)} seriesRight={rightSide ? liveSeries(rightSide.slug, rightSide.teamId) : null} leftStarters={unscored(leftStarters)} rightStarters={unscored(rightStarters)} games={games} now={now} markers={pastMarkers} />
        </div>
        <div className="matchday-side">
          {playsCard}
          <MirroredStarters title="Final lineups" left={pastBoard(leftStarters, games).done} right={rightSide ? pastBoard(rightStarters, games).done : null} leftName={match.left.manager} rightName={rightSide?.manager ?? 'Bye'} leftScoring={scoring[match.left.slug] ?? []} rightScoring={rightSide ? scoring[rightSide.slug] ?? [] : []} />
          {(pastBench.leftPlayers.length || pastBench.rightPlayers.length) ? <BenchRosters bench={pastBench} /> : null}
        </div>
      </div>
    </section>;
  }
  const rightTeam = match.right ? teamFor(match.right.slug, match.right.teamId) : null;
  const leftPlayers = (players[match.left.slug] ?? []).filter(player => player.teamId === match.left.teamId);
  const rightPlayers = match.right ? (players[match.right.slug] ?? []).filter(player => player.teamId === match.right!.teamId) : [];
  const leftStarters = leftPlayers.filter(player => player.group === 'starter');
  const rightStarters = rightPlayers.filter(player => player.group === 'starter');
  const leftBoard = playerBoard(leftStarters, games, now, match.week);
  const rightBoard = match.right ? playerBoard(rightStarters, games, now, match.week) : null;
  const chance = match.right ? liveMatchChance({
    left: { projected: match.left.projected, offset: match.left.offset, starters: leftStarters.map(player => toOddsStarter(player, match.week)), week: match.week },
    right: { projected: match.right.projected, offset: match.right.offset, starters: rightStarters.map(player => toOddsStarter(player, match.week)), week: match.week },
    games, now,
  }) : null;
  const seriesLeft = liveSeries(match.left.slug, match.left.teamId);
  const seriesRight = match.right ? liveSeries(match.right.slug, match.right.teamId) : null;
  const facts = matchFacts({
    leftName: match.left.manager,
    rightName: match.right?.manager ?? '',
    leftProjected: projectedTotal(match.left.projected, match.left.offset),
    rightProjected: match.right ? projectedTotal(match.right.projected, match.right.offset) : null,
    leftPlayers, rightPlayers, leftTeamId: match.left.teamId, rightTeamId: match.right?.teamId ?? null,
    games, now, week: match.week, final: match.status === 'final',
    leftScore: match.left.score, rightScore: match.right?.score ?? null,
    leftTotal: matchTotal(match.left.score, match.left.offset),
    rightTotal: match.right ? matchTotal(match.right.score, match.right.offset) : null,
  });
  const openRows = (board: PlayerBoard | null) => board ? [...board.playing, ...board.yet.flatMap(group => group.players)] : [];
  const swing = match.right && match.status !== 'final' ? chanceSwing(
    { projected: match.left.projected, offset: match.left.offset, starters: leftStarters, rows: openRows(leftBoard) },
    { projected: match.right.projected, offset: match.right.offset, starters: rightStarters, rows: openRows(rightBoard) },
    games, now, match.week,
  ) : null;
  const important = match.right && match.status !== 'final' ? importantGames(
    { projected: match.left.projected, offset: match.left.offset, starters: leftStarters, rows: openRows(leftBoard) },
    { projected: match.right.projected, offset: match.right.offset, starters: rightStarters, rows: openRows(rightBoard) },
    games, now, match.week,
  ) : [];
  const showLeft = !narrow || filter !== 'right';
  const showRight = !narrow || filter !== 'left';
  const markers = windowMarkers([...leftStarters, ...rightStarters].map(player => ({ kickoff: player.kickoff ?? games[player.proTeam]?.kickoff })));
  return <section className="matchday-match" id={`matchday-${match.id}`}>
    <header className="matchday-match-head"><p className="eyebrow">{match.status === 'final' ? 'FINAL' : match.status === 'upcoming' ? 'UPCOMING' : 'LIVE'} <span>/</span> WEEK {match.week}</p><h2><Link to={match.href}>{match.label}</Link></h2><p>{match.left.manager}{match.right ? ` vs ${match.right.manager}` : ' · Bye'}</p>{history && <Link className="finals-note" to={history.href}>{history.text}</Link>}</header>
    <div className="matchday-layout">
      <div className="matchday-main">
        <Scoreboard match={match} chance={chance} leftRank={leftTeam?.rank ?? null} rightRank={rightTeam?.rank ?? null} leftRecord={seasonRecord(leftTeam)} rightRecord={seasonRecord(rightTeam)} leftLogo={leftTeam?.logoUrl} rightLogo={rightTeam?.logoUrl} leftClub={leftTeam?.name} rightClub={rightTeam?.name} leftOut={pointsStillOut(leftBoard)} rightOut={pointsStillOut(rightBoard ?? { playing: [], above: [], below: [], yet: [], bye: [], done: [] })} />
        <ChanceChart loading={historyLoading} match={match} seriesLeft={seriesLeft} seriesRight={seriesRight} leftStarters={leftStarters.map(player => toOddsStarter(player, match.week))} rightStarters={rightStarters.map(player => toOddsStarter(player, match.week))} games={games} now={now} markers={markers} />
        <MatchInsights facts={facts} swing={swing} leftName={match.left.manager} />
      </div>
      <div className="matchday-side">
        {playsCard}
        <ImportantGamesCard games={important} leftName={match.left.manager} rightName={match.right?.manager ?? ''} now={chance == null ? null : chance === 'level' ? 50 : chance.left} />
        <MirroredStarters left={allRows(leftBoard)} right={rightBoard ? allRows(rightBoard) : null} leftName={match.left.manager} rightName={match.right?.manager ?? 'Bye'} leftScoring={scoring[match.left.slug] ?? []} rightScoring={match.right ? scoring[match.right.slug] ?? [] : []} />
        {facts.bench && <BenchRosters bench={facts.bench} />}
      </div>
    </div>
  </section>;
}

function ManagerOptions() {
  return LEAGUES.map(meta => <optgroup key={meta.slug} label={meta.name}>
    {MANAGERS.filter(item => item.slug === meta.slug).map(item => <option key={item.key} value={`${item.slug}/${item.teamId}`}>{item.manager}</option>)}
  </optgroup>);
}

function ManagerSwitch({ slug, teamId, week }: { slug: LeagueSlug; teamId: string; week: number | null }) {
  const navigate = useNavigate();
  const search = week == null ? '' : `?week=${week}`;
  return <label className="matchday-switch">Manager
    <select value={`${slug}/${teamId}`} onChange={event => navigate(`/matchday/${event.target.value}${search}`)}>
      <ManagerOptions />
    </select>
  </label>;
}

function MatchdayDirectory({ followedKey }: { followedKey: string | null }) {
  const yours = followedKey ? managerFor(followedKey.split(':')[0] ?? '', followedKey.split(':')[1] ?? '') : null;
  return <div className="matchday">
    <section className="page-intro"><div><p className="eyebrow">MATCHDAY</p><h1>Matchday</h1><p className="intro-copy">Pick a manager to see every match they play this week.</p></div></section>
    {yours && <Link className="matchday-strip" to={`/matchday/${yours.slug}/${yours.teamId}`}><span><span className="eyebrow">Your matchday</span><strong className={leagueInk(yours.slug)}>{yours.manager}</strong></span></Link>}
    <div className="matchday-directory">
      {LEAGUES.map(meta => <section key={meta.slug}><h2 className={leagueInk(meta.slug)}>{meta.name}</h2><ul>
        {MANAGERS.filter(item => item.slug === meta.slug).map(item => <li key={item.key}><Link className={item.key === followedKey ? 'is-you' : ''} to={`/matchday/${item.slug}/${item.teamId}`}>{item.manager}</Link></li>)}
      </ul></section>)}
    </div>
  </div>;
}

export function MatchdayPage() {
  const params = useParams();
  const account = useAccount();
  const followed = useFollowed();
  const routed = params.slug != null || params.teamId != null;
  const manager = routed ? managerFor(params.slug ?? '', params.teamId ?? '') ?? null : followed ? managerFor(followed.key.split(':')[0] ?? '', followed.key.split(':')[1] ?? '') ?? null : null;
  const summaries = useSummaries();
  const data: SummaryMap = {};
  for (const meta of LEAGUES) {
    const summary = summaries[meta.slug].data;
    if (summary) data[meta.slug] = summary;
  }
  const [search, setSearch] = useSearchParams();
  const currentWeek = manager ? data[manager.slug]?.week ?? 0 : 0;
  const asked = Number(search.get('week'));
  const selected = Number.isInteger(asked) && asked >= 1 && asked < currentWeek ? asked : currentWeek;
  const past = currentWeek > 0 && selected < currentWeek;
  const season = manager ? data[manager.slug]?.season ?? null : null;
  const matches = manager ? matchdayMatches(data, manager.slug, manager.teamId, selected) : [];
  const slugs = [...new Set(matches.flatMap(match => [match.left.slug, match.right?.slug].filter((slug): slug is LeagueSlug => !!slug)))];
  const watch = slugs.length ? slugs : manager ? [manager.slug] : [];
  const rosters = useRosters(watch);
  const live = useLive(watch);
  const liveWeek = useLiveWeek(watch, past ? season : null, past ? selected : null);
  const narrow = useNarrow('(max-width: 720px)');
  const [filter, setFilter] = useState<SideFilter>('both');
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const timer = window.setInterval(() => setNow(Date.now()), 30_000); return () => window.clearInterval(timer); }, []);
  usePageLabel(manager ? `${manager.manager} matchday` : 'Matchday');
  const players = Object.fromEntries(watch.map(slug => [slug, rosters[slug]?.data?.players ?? []])) as Partial<Record<LeagueSlug, RosteredPlayer[]>>;
  const timeline = past ? liveWeek : live;
  const games = Object.assign({}, ...watch.map(slug => timeline[slug]?.data?.games ?? {})) as Record<string, LiveGame>;
  const historyLoading = watch.some(slug => !timeline[slug] || timeline[slug]!.loading);
  const lineups = past ? Object.fromEntries(watch.map(slug => [slug, rosters[slug]?.data?.weeklyLineups])) as Partial<Record<LeagueSlug, WeekLineup[] | undefined>> : null;
  const summary = manager ? summaries[manager.slug] : undefined;

  if (routed && !manager) return <p className="notice">Manager not found. <Link to="/matchday">All managers</Link></p>;
  if (!routed && !account.ready) return <p className="notice">Loading…</p>;
  if (!routed && !manager) return <MatchdayDirectory followedKey={followed?.key ?? null} />;
  if (!manager) return null;
  if (!summary?.data) return <p className="notice">{summary?.error ? 'League data is temporarily unavailable.' : 'Loading league data…'}</p>;

  const you = isFollowedTeam(followed, manager.slug, manager.teamId);
  const teamFor = (slug: LeagueSlug, id: string) => data[slug]?.teams.find(team => team.id === id) ?? null;
  return <div className="matchday">
    <section className="page-intro"><div><p className="eyebrow">{summary.data.leagueName.toUpperCase()} <span>/</span> WEEK {selected}</p><h1>{manager.manager}</h1><p className="intro-copy">Every match {past ? `in week ${selected}` : 'this week'}. <Link to={`/league/${manager.slug}/team/${manager.teamId}`}>Team page</Link></p></div><div className="matchday-selectors"><ManagerSwitch slug={manager.slug} teamId={manager.teamId} week={past ? selected : null} /><label className="matchday-switch">Week
      <select value={selected} onChange={event => { const next = Number(event.target.value); setSearch(next >= currentWeek ? {} : { week: String(next) }); }}>
        {Array.from({ length: currentWeek }, (_, index) => currentWeek - index).map(week => <option key={week} value={week}>{week === currentWeek ? `Week ${week} (current)` : `Week ${week}`}</option>)}
      </select>
    </label></div></section>
    {summary?.data && !past && <p className="competition-updates"><Fresh data={summary.data} error={summary.error} /></p>}
    {matches.length > 1 && <nav className="matchday-jumps" aria-label="Matches">{matches.map(match => <a key={match.id} href={`#matchday-${match.id}`}>{match.label}</a>)}</nav>}
    {matches.length ? matches.map(match => <MatchSection key={match.id} match={match} players={players} games={games} liveSeries={(slug, teamId) => timeline[slug]?.data?.series?.[teamId] ?? null} liveEvents={slug => { const rows = timeline[slug]?.data?.events; return Array.isArray(rows) ? rows.filter(row => row && Array.isArray(row.parts) && typeof row.t === 'number') : []; }} historyLoading={historyLoading} now={now} filter={filter} narrow={narrow} teamFor={teamFor} lineups={lineups} scoring={Object.fromEntries(LEAGUES.map(meta => [meta.slug, data[meta.slug]?.scoring ?? []]))} />) : <p className="notice">No matchup is scheduled for this week.</p>}
    {!past && <p className="source-note">Win chance uses ESPN’s live projection. The swing left is each starter’s own weekly range, shrunk by how much of the game is left and by points already on the board. It reaches 100 only when the other side has nothing left to play. Scores refresh about every 30 seconds while games are on and this tab is open, and slow down when the slate is quiet.</p>}
    {past && <p className="source-note">A week that was recorded live keeps its win chance. A week that was not shows a score line rebuilt from the NFL play-by-play, ending on the official total.</p>}
  </div>;
}
