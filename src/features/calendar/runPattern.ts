/**
 * Run block patterns, as a coach writes them in a notebook:
 *   "150-200-150"  → three runs
 *   "3x150"        → three identical runs
 *   "2x(3x150)"    → two series of three runs
 *   "2x150-200"    → 150, 150, 200
 * Separators: "-", ",", "+", "/" or spaces. Repeat marks: x, X, ×, *. A trailing "m" is accepted.
 */

export const MAX_PATTERN_SERIES = 10;

export interface RunPattern {
  /** Number of times the whole list is repeated (1 = no series) */
  series: number;
  /** Distances of one series, in metres */
  runs: number[];
}

export interface PatternLimits {
  maxDistance: number;
  /** Maximum number of runs in the whole block (series × runs) */
  maxRuns: number;
}

const REPEAT = /[x×*]/;

const normalize = (raw: string) =>
  raw
    .toLowerCase()
    .replace(/×/g, 'x')
    .replace(/\*/g, 'x')
    .replace(/(\d)\s*m\b/g, '$1') // 150m → 150
    .replace(/\s*x\s*/g, 'x')
    .replace(/\s*\(\s*/g, '(')
    .replace(/\s*\)\s*/g, ')')
    .trim();

const parseList = (list: string): number[] | null => {
  const parts = list.split(/[-,+/\s]+/).filter(Boolean);
  if (parts.length === 0) return null;
  const runs: number[] = [];
  for (const part of parts) {
    const rep = part.match(/^(\d+)x(\d+)$/);
    if (rep) {
      const count = parseInt(rep[1], 10);
      const dist = parseInt(rep[2], 10);
      if (count < 1 || count > 100) return null;
      for (let i = 0; i < count; i++) runs.push(dist);
      continue;
    }
    if (!/^\d+$/.test(part)) return null;
    runs.push(parseInt(part, 10));
  }
  return runs;
};

/** Reads a pattern. Returns null when it is not understood or breaks the limits. */
export const parseRunPattern = (raw: string, limits: PatternLimits): RunPattern | null => {
  const s = normalize(raw);
  if (!s) return null;

  let series = 1;
  let body = s;
  const grouped = s.match(/^(\d+)x\((.+)\)$/);
  if (grouped) {
    series = parseInt(grouped[1], 10);
    body = grouped[2];
  } else {
    // "2x3x150": two series of 3 × 150
    const triple = s.match(/^(\d+)x(\d+)x(\d+)$/);
    if (triple) {
      series = parseInt(triple[1], 10);
      body = `${triple[2]}x${triple[3]}`;
    }
  }
  if (body.includes('(') || body.includes(')')) return null;

  const runs = parseList(body);
  if (!runs) return null;
  if (series < 1 || series > MAX_PATTERN_SERIES) return null;
  if (runs.some((d) => d < 1 || d > limits.maxDistance)) return null;
  if (runs.length * series > limits.maxRuns) return null;
  return { series, runs };
};

/** True when the text contains a repeat mark, used to tell "3" (a 3 m run) from a pattern in progress. */
export const hasRepeatMark = (raw: string) => REPEAT.test(raw.toLowerCase());

const allSame = (runs: number[]) => runs.length > 0 && runs.every((d) => d === runs[0]);

/** Text to put back in the express field: "3x150", "150-200-150", "2x(3x150)". */
export const formatRunPatternInput = (runs: number[], series = 1): string => {
  if (runs.length === 0) return '';
  const inner = allSame(runs) && runs.length > 1 ? `${runs.length}x${runs[0]}` : runs.join('-');
  if (series <= 1) return inner;
  return `${series}x(${inner})`;
};

/** Label shown to people: "3 × 150 m", "150 · 200 · 150 m", "2 × (3 × 150 m)". */
export const formatRunPatternLabel = (runs: number[], series = 1): string => {
  if (runs.length === 0) return '';
  const inner = allSame(runs) && runs.length > 1 ? `${runs.length} × ${runs[0]} m` : `${runs.join(' · ')} m`;
  return series > 1 ? `${series} × (${inner})` : inner;
};

export type RunShape = 'identical' | 'pyramid' | 'up' | 'down';

/** Distinct distances, shortest first. */
const ladder = (runs: number[]) => Array.from(new Set(runs)).sort((a, b) => a - b);

/** Rebuilds the distances of a series into a common shape. */
export const applyRunShape = (runs: number[], shape: RunShape): number[] => {
  if (runs.length === 0) return runs;
  const steps = ladder(runs);
  switch (shape) {
    case 'identical':
      return runs.map(() => runs[0]);
    case 'up':
      return steps;
    case 'down':
      return [...steps].reverse();
    case 'pyramid':
      return [...steps, ...steps.slice(0, -1).reverse()];
  }
};

/** Which shape the distances already have, if any (to highlight the matching chip). */
export const detectRunShape = (runs: number[]): RunShape | null => {
  if (runs.length === 0) return null;
  if (allSame(runs)) return 'identical';
  const same = (a: number[]) => a.length === runs.length && a.every((d, i) => d === runs[i]);
  if (same(applyRunShape(runs, 'pyramid'))) return 'pyramid';
  if (same(applyRunShape(runs, 'up'))) return 'up';
  if (same(applyRunShape(runs, 'down'))) return 'down';
  return null;
};

/** Number of distinct distances: shapes other than "identical" need at least two. */
export const distinctDistances = (runs: number[]) => ladder(runs).length;
