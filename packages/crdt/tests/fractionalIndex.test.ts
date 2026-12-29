import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  bringToFront,
  compareFractionalKeys,
  generateKeyBetween,
  generateNKeysBetween,
  moveBetween,
  sendToBack,
} from '../src/index.js';

describe('Fractional Indexing', () => {
  it('generates compact strictly ascending keys across 2,000 bringToFront calls', () => {
    const keys: string[] = [];
    for (let i = 0; i < 2_000; i += 1) {
      const next = bringToFront(keys.length > 0 ? [keys[keys.length - 1]!] : []);
      if (keys.length > 0) {
        expect(compareFractionalKeys(keys[keys.length - 1]!, next)).toBe(-1);
      }
      const head = next[0]!;
      const intLen = head >= 'a' && head <= 'z'
        ? head.charCodeAt(0) - 'a'.charCodeAt(0) + 2
        : 'Z'.charCodeAt(0) - head.charCodeAt(0) + 2;
      const fracPart = next.slice(intLen);
      expect(fracPart.endsWith('0')).toBe(false);
      expect(next.length).toBeLessThanOrEqual(6);
      keys.push(next);
    }
  });

  it('generates strictly descending keys across 500 sendToBack calls', () => {
    const keys: string[] = [];
    for (let i = 0; i < 500; i += 1) {
      const next = sendToBack(keys.length > 0 ? [keys[keys.length - 1]!] : []);
      if (keys.length > 0) {
        expect(compareFractionalKeys(next, keys[keys.length - 1]!)).toBe(-1);
      }
      keys.push(next);
    }
  });

  it('handles deeply nested repeated midpoint insertions', () => {
    const low = 'a0';
    let high = 'a1';
    for (let i = 0; i < 120; i += 1) {
      const mid = generateKeyBetween(low, high);
      expect(compareFractionalKeys(low, mid)).toBe(-1);
      expect(compareFractionalKeys(mid, high)).toBe(-1);
      high = mid;
    }
  });

  it('generates N strictly ordered keys between bounds', () => {
    const batch = generateNKeysBetween('a0', 'a1', 25);
    expect(batch).toHaveLength(25);
    expect(compareFractionalKeys('a0', batch[0]!)).toBe(-1);
    expect(compareFractionalKeys(batch[batch.length - 1]!, 'a1')).toBe(-1);
    for (let i = 1; i < batch.length; i += 1) {
      expect(compareFractionalKeys(batch[i - 1]!, batch[i]!)).toBe(-1);
    }
  });

  it('resolves tied bounds gracefully in moveBetween', () => {
    const next = moveBetween('a0', 'a0');
    expect(compareFractionalKeys('a0', next)).toBe(-1);
  });

  it('throws on inverted bounds', () => {
    expect(() => generateKeyBetween('a5', 'a2')).toThrow(RangeError);
  });

  it('maintains sorted order under randomized insertions (fast-check)', () => {
    fc.assert(
      fc.property(fc.array(fc.double({ min: 0, max: 1, noNaN: true }), { minLength: 1, maxLength: 60 }), (positions) => {
        const list: string[] = [];
        for (const p of positions) {
          const idx = Math.min(list.length, Math.floor(p * (list.length + 1)));
          const lower = idx > 0 ? (list[idx - 1] ?? null) : null;
          const upper = idx < list.length ? (list[idx] ?? null) : null;
          const key = generateKeyBetween(lower, upper);
          if (lower !== null) expect(compareFractionalKeys(lower, key)).toBe(-1);
          if (upper !== null) expect(compareFractionalKeys(key, upper)).toBe(-1);
          list.splice(idx, 0, key);
        }

        const sorted = [...list].sort(compareFractionalKeys);
        expect(list).toEqual(sorted);
      }),
      { numRuns: 100 },
    );
  });
});
