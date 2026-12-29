import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  compareHLC,
  createHLC,
  HybridLogicalClock,
  parseHLC,
  receiveHLC,
  serializeHLC,
  tickHLC,
  ZERO_HLC,
  type HLC,
} from '../src/index.js';

const hlcArb: fc.Arbitrary<HLC> = fc.record({
  ts: fc.integer({ min: 0, max: 1_000_000 }),
  counter: fc.integer({ min: 0, max: 100 }),
  clientId: fc.string({ minLength: 1, maxLength: 8 }),
});

describe('Hybrid Logical Clock (HLC)', () => {
  it('stays strictly monotonic when wall clock jumps backward', () => {
    let now = 10_000;
    const clock = new HybridLogicalClock('peer-a', () => now);

    const t1 = clock.tick();
    expect(t1).toEqual({ ts: 10_000, counter: 1, clientId: 'peer-a' });

    // Wall clock stalls and then jumps backward
    const t2 = clock.tick();
    now = 5_000;
    const t3 = clock.tick();

    expect(compareHLC(t1, t2)).toBe(-1);
    expect(compareHLC(t2, t3)).toBe(-1);
    expect(t3.ts).toBe(10_000);
    expect(t3.counter).toBe(3);
  });

  it('advances past remote future timestamps on receive', () => {
    const local = createHLC('peer-a', 1_000);
    const remoteFuture: HLC = { ts: 50_000, counter: 7, clientId: 'peer-b' };

    const merged = receiveHLC(local, remoteFuture, 1_500);
    expect(merged).toEqual({ ts: 50_000, counter: 8, clientId: 'peer-a' });
    expect(compareHLC(local, merged)).toBe(-1);
    expect(compareHLC(remoteFuture, merged)).toBe(-1);
  });

  it('increments counter to max(local, remote) + 1 when timestamps tie', () => {
    const local: HLC = { ts: 5_000, counter: 4, clientId: 'peer-a' };
    const remote: HLC = { ts: 5_000, counter: 9, clientId: 'peer-b' };

    const merged = receiveHLC(local, remote, 5_000);
    expect(merged).toEqual({ ts: 5_000, counter: 10, clientId: 'peer-a' });
  });

  it('resets counter to 0 when local wall clock advances ahead of both', () => {
    const local: HLC = { ts: 5_000, counter: 12, clientId: 'peer-a' };
    const remote: HLC = { ts: 6_000, counter: 3, clientId: 'peer-b' };

    const merged = receiveHLC(local, remote, 8_000);
    expect(merged).toEqual({ ts: 8_000, counter: 0, clientId: 'peer-a' });
  });

  it('serializes and parses HLC values including colons in clientId', () => {
    const hlc: HLC = { ts: 1700000000123, counter: 42, clientId: 'user:tab:9' };
    const encoded = serializeHLC(hlc);
    expect(parseHLC(encoded)).toEqual(hlc);
  });

  it('places ZERO_HLC strictly below all real clocks', () => {
    const first = tickHLC(createHLC('a', 0), 0);
    expect(compareHLC(ZERO_HLC, first)).toBe(-1);
  });

  it('satisfies strict total-order axioms under fast-check', () => {
    fc.assert(
      fc.property(hlcArb, hlcArb, hlcArb, (a, b, c) => {
        // Reflexivity
        expect(compareHLC(a, a)).toBe(0);
        // Antisymmetry
        expect(compareHLC(a, b)).toBe(-compareHLC(b, a));
        // Transitivity
        if (compareHLC(a, b) <= 0 && compareHLC(b, c) <= 0) {
          expect(compareHLC(a, c)).toBeLessThanOrEqual(0);
        }
      }),
      { numRuns: 200 },
    );
  });
});
