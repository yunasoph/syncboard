import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  computeFullReplicaHash,
  CRDTStore,
  type CRDTOp,
  type ElementKind,
} from '../src/index.js';

const ALL_KINDS: readonly ElementKind[] = [
  'freehand',
  'rect',
  'ellipse',
  'triangle',
  'diamond',
  'star',
  'sticky',
  'text',
  'arrow',
  'frame',
  'arch_node',
];

function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle<T>(items: readonly T[], rng: () => number): T[] {
  const copy = items.slice();
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = copy[i]!;
    copy[i] = copy[j]!;
    copy[j] = tmp;
  }
  return copy;
}

describe('CRDT Multi-Replica Chaos Convergence', () => {
  it('converges 100% identically across 20 replicas and 10,000+ shuffled, duplicated, partitioned ops', () => {
    const rng = createSeededRng(0x51a7b0a2);
    const replicaCount = 20;
    const baseTime = 1_700_000_000_000;
    const clocks = Array.from({ length: replicaCount }, (_, i) => {
      const skew = Math.floor((rng() - 0.5) * 10_000); // ±5s clock skew
      return baseTime + skew + i;
    });

    const replicas = Array.from(
      { length: replicaCount },
      (_, i) =>
        new CRDTStore(`replica-${String(i).padStart(2, '0')}`, {
          now: () => {
            clocks[i] = clocks[i]! + Math.floor(rng() * 5);
            return clocks[i]!;
          },
        }),
    );

    const allElementIds: string[] = [];
    const globalOps: CRDTOp[] = [];
    const partitionOutboxes: CRDTOp[][] = [[], [], [], []];

    const targetOps = 10_000;
    let round = 0;

    while (globalOps.length < targetOps) {
      round += 1;
      const peerIdx = Math.floor(rng() * replicaCount);
      const store = replicas[peerIdx]!;
      const action = rng();
      let emitted: CRDTOp[] = [];

      if (allElementIds.length < 20 || action < 0.22) {
        const id = `el-${round}-${peerIdx}`;
        const kind = ALL_KINDS[Math.floor(rng() * ALL_KINDS.length)]!;
        allElementIds.push(id);
        emitted = store.createElement({
          id,
          kind,
          props: {
            x: Math.round(rng() * 2_000),
            y: Math.round(rng() * 2_000),
            fill: ['#4655f5', '#0fae86', '#ff6b6b', '#f2a20c', '#9b5cf6'][Math.floor(rng() * 5)]!,
            meta: { author: store.clientId, round },
          },
        });
      } else if (action < 0.72) {
        const id = allElementIds[Math.floor(rng() * allElementIds.length)]!;
        emitted = store.updateElementProps(id, {
          x: Math.round(rng() * 3_000),
          y: Math.round(rng() * 3_000),
          strokeWidth: Math.floor(rng() * 6) + 1,
          points: [Math.round(rng() * 100), Math.round(rng() * 100)],
        });
      } else if (action < 0.84) {
        const id = allElementIds[Math.floor(rng() * allElementIds.length)]!;
        emitted = rng() < 0.5 ? store.bringToFront(id) : store.sendToBack(id);
      } else if (action < 0.90) {
        const id = allElementIds[Math.floor(rng() * allElementIds.length)]!;
        emitted = store.deleteElements([id]);
      } else if (action < 0.95 && store.canUndo()) {
        emitted = store.undo();
      } else if (store.canRedo()) {
        emitted = store.redo();
      }

      if (emitted.length === 0) continue;

      globalOps.push(...emitted);
      const partitionId = peerIdx % partitionOutboxes.length;
      partitionOutboxes[partitionId]!.push(...emitted);

      // Periodically shuffle + duplicate intra-partition packets (simulating lossy partitioned networks)
      if (round % 40 === 0) {
        const bucket = partitionOutboxes[partitionId]!;
        const shuffled = shuffle(bucket, rng);
        const dupCount = Math.floor(shuffled.length * 0.2);
        for (let d = 0; d < dupCount; d += 1) {
          shuffled.push(shuffled[Math.floor(rng() * shuffled.length)]!);
        }
        const sliceSize = Math.min(shuffled.length, 60);
        const delivery = shuffled.slice(0, sliceSize);
        for (let r = partitionId; r < replicaCount; r += partitionOutboxes.length) {
          replicas[r]!.applyBatch(delivery);
        }
      }
    }

    expect(globalOps.length).toBeGreaterThanOrEqual(10_000);

    // Heal all partitions: deliver EVERY op to EVERY replica in a distinct random permutation + 15% duplicates
    for (let r = 0; r < replicaCount; r += 1) {
      const permutation = shuffle(globalOps, rng);
      const extraDups = Math.floor(permutation.length * 0.15);
      for (let d = 0; d < extraDups; d += 1) {
        permutation.push(permutation[Math.floor(rng() * permutation.length)]!);
      }
      replicas[r]!.applyBatch(permutation);
    }

    const expectedBoardHash = replicas[0]!.getBoardHash();
    const expectedFullHash = computeFullReplicaHash(
      replicas[0]!.getElements({ includeDeleted: true }),
    );

    for (let r = 1; r < replicaCount; r += 1) {
      expect(replicas[r]!.getBoardHash()).toBe(expectedBoardHash);
      expect(
        computeFullReplicaHash(replicas[r]!.getElements({ includeDeleted: true })),
      ).toBe(expectedFullHash);
    }
  }, 20_000);

  it('converges across arbitrary randomized schedules (fast-check property)', () => {
    const commandArb = fc.record({
      replicaIdx: fc.integer({ min: 0, max: 4 }),
      kindIdx: fc.integer({ min: 0, max: ALL_KINDS.length - 1 }),
      targetSlot: fc.integer({ min: 0, max: 5 }),
      action: fc.constantFrom('create', 'update_xy', 'update_color', 'front', 'back', 'delete', 'undo', 'redo'),
      valA: fc.integer({ min: -500, max: 500 }),
      valB: fc.integer({ min: -500, max: 500 }),
      clockDelta: fc.integer({ min: -20, max: 50 }),
    });

    fc.assert(
      fc.property(
        fc.array(commandArb, { minLength: 10, maxLength: 120 }),
        fc.integer({ min: 1, max: 1_000_000 }),
        (commands, seed) => {
          const rng = createSeededRng(seed);
          const replicaCount = 5;
          const clocks = [1_000, 1_100, 950, 1_200, 1_050];
          const replicas = Array.from(
            { length: replicaCount },
            (_, i) =>
              new CRDTStore(`fc-${i}`, {
                now: () => clocks[i]!,
              }),
          );

          const allOps: CRDTOp[] = [];
          const slots = ['s0', 's1', 's2', 's3', 's4', 's5'];

          for (const cmd of commands) {
            clocks[cmd.replicaIdx] = Math.max(0, clocks[cmd.replicaIdx]! + cmd.clockDelta);
            const store = replicas[cmd.replicaIdx]!;
            const id = slots[cmd.targetSlot]!;
            let emitted: CRDTOp[] = [];

            switch (cmd.action) {
              case 'create':
                emitted = store.createElement({
                  id,
                  kind: ALL_KINDS[cmd.kindIdx]!,
                  props: { x: cmd.valA, y: cmd.valB },
                });
                break;
              case 'update_xy':
                emitted = store.updateElementProps(id, { x: cmd.valA, y: cmd.valB });
                break;
              case 'update_color':
                emitted = store.updateElementProps(id, { fill: `#${Math.abs(cmd.valA).toString(16).padStart(6, '0').slice(0, 6)}` });
                break;
              case 'front':
                emitted = store.bringToFront(id);
                break;
              case 'back':
                emitted = store.sendToBack(id);
                break;
              case 'delete':
                emitted = store.deleteElements([id]);
                break;
              case 'undo':
                emitted = store.undo();
                break;
              case 'redo':
                emitted = store.redo();
                break;
            }

            if (emitted.length > 0) {
              allOps.push(...emitted);
              // Random partial gossip while running
              if (rng() < 0.35) {
                const peer = Math.floor(rng() * replicaCount);
                replicas[peer]!.applyBatch(shuffle(emitted, rng));
              }
            }
          }

          // Heal all replicas in distinct random orders with duplicates
          for (const replica of replicas) {
            const shuffled = shuffle(allOps, rng);
            if (shuffled.length > 0) {
              shuffled.push(shuffled[Math.floor(rng() * shuffled.length)]!);
            }
            replica.applyBatch(shuffled);
          }

          const refBoard = replicas[0]!.getBoardHash();
          const refFull = computeFullReplicaHash(
            replicas[0]!.getElements({ includeDeleted: true }),
          );
          for (let i = 1; i < replicaCount; i += 1) {
            expect(replicas[i]!.getBoardHash()).toBe(refBoard);
            expect(
              computeFullReplicaHash(replicas[i]!.getElements({ includeDeleted: true })),
            ).toBe(refFull);
          }
        },
      ),
      { numRuns: 30 },
    );
  });
});
