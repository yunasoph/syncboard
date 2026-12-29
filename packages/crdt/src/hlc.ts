import type { HLC } from './types.js';

/**
 * Bottom element of the HLC total order. Any real operation has a strictly
 * greater HLC than ZERO_HLC (assuming non-negative timestamps and non-empty clientId).
 */
export const ZERO_HLC: Readonly<HLC> = Object.freeze({
  ts: 0,
  counter: 0,
  clientId: '',
});

/**
 * Code-unit lexicographical comparison that is completely independent of OS locale.
 */
export function compareCodeUnits(a: string, b: string): number {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

export function createHLC(clientId: string, nowMs: number = Date.now()): HLC {
  return {
    ts: Math.max(0, Math.floor(nowMs)),
    counter: 0,
    clientId,
  };
}

export function cloneHLC(hlc: HLC): HLC {
  return {
    ts: hlc.ts,
    counter: hlc.counter,
    clientId: hlc.clientId,
  };
}

/**
 * Strict total-order comparator over Hybrid Logical Clocks:
 * 1. Physical/logical timestamp (ascending)
 * 2. Logical counter (ascending)
 * 3. Client identifier (UTF-16 code-unit ascending)
 */
export function compareHLC(a: HLC, b: HLC): number {
  if (a.ts !== b.ts) return a.ts < b.ts ? -1 : 1;
  if (a.counter !== b.counter) return a.counter < b.counter ? -1 : 1;
  return compareCodeUnits(a.clientId, b.clientId);
}

/**
 * Advances the local clock for a newly generated local event.
 * Guarantees strict monotonicity even if the wall clock stalls or jumps backward.
 */
export function tickHLC(local: HLC, wallTimeMs: number = Date.now()): HLC {
  const now = Math.max(0, Math.floor(wallTimeMs));
  if (now > local.ts) {
    return { ts: now, counter: 0, clientId: local.clientId };
  }
  return { ts: local.ts, counter: local.counter + 1, clientId: local.clientId };
}

/**
 * Advances the local clock upon receiving a remote clock timestamp.
 * Guarantees the resulting clock is strictly greater than both `local` and `remote`.
 */
export function receiveHLC(local: HLC, remote: HLC, wallTimeMs: number = Date.now()): HLC {
  const now = Math.max(0, Math.floor(wallTimeMs));
  const maxTs = Math.max(local.ts, remote.ts, now);

  let counter: number;
  if (maxTs === local.ts && maxTs === remote.ts) {
    counter = Math.max(local.counter, remote.counter) + 1;
  } else if (maxTs === local.ts) {
    counter = local.counter + 1;
  } else if (maxTs === remote.ts) {
    counter = remote.counter + 1;
  } else {
    counter = 0;
  }

  return { ts: maxTs, counter, clientId: local.clientId };
}

export function serializeHLC(hlc: HLC): string {
  return `${hlc.ts}:${hlc.counter}:${hlc.clientId}`;
}

export function parseHLC(encoded: string): HLC {
  const firstColon = encoded.indexOf(':');
  if (firstColon === -1) {
    throw new Error(`Invalid serialized HLC: "${encoded}"`);
  }
  const secondColon = encoded.indexOf(':', firstColon + 1);
  if (secondColon === -1) {
    throw new Error(`Invalid serialized HLC: "${encoded}"`);
  }

  const ts = Number(encoded.slice(0, firstColon));
  const counter = Number(encoded.slice(firstColon + 1, secondColon));
  const clientId = encoded.slice(secondColon + 1);

  if (!Number.isFinite(ts) || !Number.isInteger(ts) || ts < 0) {
    throw new Error(`Invalid HLC timestamp in "${encoded}"`);
  }
  if (!Number.isFinite(counter) || !Number.isInteger(counter) || counter < 0) {
    throw new Error(`Invalid HLC counter in "${encoded}"`);
  }

  return { ts, counter, clientId };
}

export class HybridLogicalClock {
  private state: HLC;
  private readonly now: () => number;

  constructor(clientId: string, now: () => number = () => Date.now()) {
    this.now = now;
    this.state = createHLC(clientId, now());
  }

  current(): HLC {
    return cloneHLC(this.state);
  }

  tick(): HLC {
    this.state = tickHLC(this.state, this.now());
    return cloneHLC(this.state);
  }

  receive(remote: HLC): HLC {
    this.state = receiveHLC(this.state, remote, this.now());
    return cloneHLC(this.state);
  }
}
