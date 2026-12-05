import { useEffect, useRef, useState } from 'react';
import { flashOnChange } from './changePulse';

const remembered = new Map<string, string>();

/**
 * How many times `key` has changed. The first value counts as zero.
 * Pass `memoryKey` so a row that moves to another list still notices the change.
 */
export function useChangeFlash(key: string, memoryKey?: string): number {
  const previous = useRef<string | null>(memoryKey ? remembered.get(memoryKey) ?? null : null);
  const [pulse, setPulse] = useState(0);
  useEffect(() => {
    const prior = previous.current;
    previous.current = key;
    if (memoryKey) remembered.set(memoryKey, key);
    if (flashOnChange(prior, key)) setPulse(count => count + 1);
  }, [key, memoryKey]);
  return pulse;
}

const rememberedScores = new Map<string, number | null>();

/**
 * The latest change in a score, for a short "+6.2" badge. The first value shows nothing,
 * and a score that goes missing never counts as a change.
 */
export function useScoreDelta(value: number | null, memoryKey: string): { delta: number | null; pulse: number } {
  const [state, setState] = useState<{ delta: number | null; pulse: number }>({ delta: null, pulse: 0 });
  useEffect(() => {
    const prior = rememberedScores.has(memoryKey) ? rememberedScores.get(memoryKey)! : undefined;
    rememberedScores.set(memoryKey, value);
    if (prior == null || value == null) return;
    const delta = Math.round((value - prior) * 100) / 100;
    if (delta === 0) return;
    setState(current => ({ delta, pulse: current.pulse + 1 }));
  }, [value, memoryKey]);
  return state;
}
