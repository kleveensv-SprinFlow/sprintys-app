import {
  parseRunPattern,
  formatRunPatternInput,
  formatRunPatternLabel,
  applyRunShape,
  detectRunShape,
} from '../runPattern';

const limits = { maxDistance: 10000, maxRuns: 50 };

describe('parseRunPattern', () => {
  it('reads a list of distances', () => {
    expect(parseRunPattern('150-200-150', limits)).toEqual({ series: 1, runs: [150, 200, 150] });
    expect(parseRunPattern('150 200, 150m', limits)).toEqual({ series: 1, runs: [150, 200, 150] });
  });

  it('reads repeats with any multiplication sign', () => {
    expect(parseRunPattern('3x150', limits)).toEqual({ series: 1, runs: [150, 150, 150] });
    expect(parseRunPattern('3 × 150 m', limits)).toEqual({ series: 1, runs: [150, 150, 150] });
    expect(parseRunPattern('2*150-200', limits)).toEqual({ series: 1, runs: [150, 150, 200] });
  });

  it('reads series', () => {
    expect(parseRunPattern('2x(3x150)', limits)).toEqual({ series: 2, runs: [150, 150, 150] });
    expect(parseRunPattern('2 x (150-200-150)', limits)).toEqual({ series: 2, runs: [150, 200, 150] });
    expect(parseRunPattern('2x3x150', limits)).toEqual({ series: 2, runs: [150, 150, 150] });
  });

  it('refuses what it cannot read or what breaks the limits', () => {
    expect(parseRunPattern('', limits)).toBeNull();
    expect(parseRunPattern('abc', limits)).toBeNull();
    expect(parseRunPattern('150-', limits)).toEqual({ series: 1, runs: [150] });
    expect(parseRunPattern('2x(3x150', limits)).toBeNull();
    expect(parseRunPattern('0', limits)).toBeNull();
    expect(parseRunPattern('20000', limits)).toBeNull();
    expect(parseRunPattern('60x100', limits)).toBeNull();
    expect(parseRunPattern('11x(100)', limits)).toBeNull();
  });
});

describe('formatting', () => {
  it('writes the express text back', () => {
    expect(formatRunPatternInput([150, 150, 150])).toBe('3x150');
    expect(formatRunPatternInput([150, 200, 150])).toBe('150-200-150');
    expect(formatRunPatternInput([150, 150, 150], 2)).toBe('2x(3x150)');
    expect(formatRunPatternInput([150])).toBe('150');
  });

  it('writes a readable label', () => {
    expect(formatRunPatternLabel([150, 150, 150])).toBe('3 × 150 m');
    expect(formatRunPatternLabel([150, 200, 150])).toBe('150 · 200 · 150 m');
    expect(formatRunPatternLabel([150, 150, 150], 2)).toBe('2 × (3 × 150 m)');
  });

  it('round-trips through the parser', () => {
    for (const [runs, series] of [[[60, 80, 100, 80, 60], 1], [[200, 200], 3]] as [number[], number][]) {
      expect(parseRunPattern(formatRunPatternInput(runs, series), limits)).toEqual({ series, runs });
    }
  });
});

describe('shapes', () => {
  it('builds shapes from the distances in use', () => {
    expect(applyRunShape([150, 200], 'pyramid')).toEqual([150, 200, 150]);
    expect(applyRunShape([200, 60, 100], 'up')).toEqual([60, 100, 200]);
    expect(applyRunShape([60, 100, 200], 'down')).toEqual([200, 100, 60]);
    expect(applyRunShape([150, 200, 150], 'identical')).toEqual([150, 150, 150]);
  });

  it('recognises the current shape', () => {
    expect(detectRunShape([150, 150])).toBe('identical');
    expect(detectRunShape([150, 200, 150])).toBe('pyramid');
    expect(detectRunShape([60, 80, 100])).toBe('up');
    expect(detectRunShape([100, 80, 60])).toBe('down');
    expect(detectRunShape([150, 100, 200])).toBeNull();
  });
});
