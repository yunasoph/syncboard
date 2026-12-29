import { describe, expect, it } from 'vitest';
import {
  computeBoardHash,
  CRDTStore,
  sha256Hex,
  type CRDTOp,
} from '../src/index.js';

describe('SHA-256 & Canonical Hashing', () => {
  it('matches NIST FIPS 180-4 test vectors', () => {
    expect(sha256Hex('')).toBe(
      'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
    );
    expect(sha256Hex('abc')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
    expect(sha256Hex('abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq')).toBe(
      '248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1',
    );
    expect(sha256Hex('SyncBoard 🚀 CRDT')).toBe(
      sha256Hex('SyncBoard 🚀 CRDT'),
    );
  });

  it('computes identical board hashes regardless of property insertion order', () => {
    const a = new CRDTStore('peer-a', { now: () => 1_000 });
    const b = new CRDTStore('peer-b', { now: () => 1_000 });

    const ops = a.createElement({
      id: 'node-1',
      kind: 'arch_node',
      props: { x: 120, y: 80, label: 'Redis Cache', meta: { p99: 2, region: 'us-east' } },
    });
    b.applyBatch([...ops].reverse());

    expect(a.getBoardHash()).toBe(b.getBoardHash());
    expect(computeBoardHash(a.getElements())).toBe(computeBoardHash(b.getElements()));
  });
});

describe('CRDTStore', () => {
  it('merges concurrent edits to different properties of the same element', () => {
    const peerA = new CRDTStore('peer-a', { now: () => 1_000 });
    const peerB = new CRDTStore('peer-b', { now: () => 1_000 });

    const created = peerA.createElement({
      id: 'redis-1',
      kind: 'arch_node',
      props: { x: 10, y: 20, fill: '#4655f5', label: 'Redis' },
    });
    peerB.applyBatch(created);

    // Partition: A moves the node while B recolors it
    const moveOps = peerA.updateElementProps('redis-1', { x: 300, y: 420 });
    const colorOps = peerB.updateElementProps('redis-1', { fill: '#0fae86' });

    peerA.applyBatch(colorOps);
    peerB.applyBatch(moveOps);

    const elA = peerA.getElement('redis-1');
    const elB = peerB.getElement('redis-1');

    expect(elA?.props['x']?.value).toBe(300);
    expect(elA?.props['y']?.value).toBe(420);
    expect(elA?.props['fill']?.value).toBe('#0fae86');
    expect(elB?.props['x']?.value).toBe(300);
    expect(elB?.props['y']?.value).toBe(420);
    expect(elB?.props['fill']?.value).toBe('#0fae86');
    expect(peerA.getBoardHash()).toBe(peerB.getBoardHash());
  });

  it('handles out-of-order property ops arriving before creation and tombstones', () => {
    const author = new CRDTStore('author', { now: () => 2_000 });
    const receiver = new CRDTStore('receiver', { now: () => 2_000 });

    const createOps = author.createElement({
      id: 'el-ooo',
      kind: 'sticky',
      props: { text: 'Initial', x: 5, y: 10 },
    });
    const updateOps = author.updateElementProps('el-ooo', { text: 'Edited' });
    const deleteOps = author.deleteElements(['el-ooo']);

    // Deliver update BEFORE creation
    receiver.applyBatch(updateOps);
    expect(receiver.getElements()).toHaveLength(0); // still tombstoned until creation op arrives

    // Deliver creation
    receiver.applyBatch(createOps);
    expect(receiver.getElements()).toHaveLength(1);
    expect(receiver.getElement('el-ooo')?.props['text']?.value).toBe('Edited');

    // Deliver tombstone
    receiver.applyBatch(deleteOps);
    expect(receiver.getElements()).toHaveLength(0);
    expect(receiver.getBoardHash()).toBe(author.getBoardHash());
  });

  it('ignores duplicate ops idempotently', () => {
    const peerA = new CRDTStore('peer-a', { now: () => 3_000 });
    const peerB = new CRDTStore('peer-b', { now: () => 3_000 });

    const ops = peerA.createElement({ id: 'rect-1', kind: 'rect', props: { width: 100 } });
    expect(peerB.applyBatch(ops)).toBe(ops.length);
    const countAfterFirst = peerB.getOpCount();
    expect(peerB.applyBatch(ops)).toBe(0);
    expect(peerB.getOpCount()).toBe(countAfterFirst);
    expect(peerB.getBoardHash()).toBe(peerA.getBoardHash());
  });

  it('coalesces local drag batches and preserves remote edits on undo/redo', () => {
    const peerA = new CRDTStore('peer-a', { now: () => 4_000 });
    const peerB = new CRDTStore('peer-b', { now: () => 4_000 });

    const created = peerA.createElement({
      id: 'box-1',
      kind: 'rect',
      props: { x: 0, y: 0, fill: '#fff' },
    });
    peerB.applyBatch(created);

    // Coalesced drag gesture on Peer A
    const dragBatch = 'drag-gesture-1';
    const drag1 = peerA.updateElementProps('box-1', { x: 20, y: 10 }, { batchId: dragBatch });
    const drag2 = peerA.updateElementProps('box-1', { x: 80, y: 40 }, { batchId: dragBatch });
    const drag3 = peerA.updateElementProps('box-1', { x: 150, y: 90 }, { batchId: dragBatch });

    // Concurrent color change on Peer B
    const colorOps = peerB.updateElementProps('box-1', { fill: '#ff6b6b' });

    peerA.applyBatch(colorOps);
    peerB.applyBatch([...drag1, ...drag2, ...drag3]);

    // Single undo on Peer A reverts the entire drag back to (0, 0) while preserving Peer B's fill
    const undoOps = peerA.undo();
    peerB.applyBatch(undoOps);

    expect(peerA.getElement('box-1')?.props['x']?.value).toBe(0);
    expect(peerA.getElement('box-1')?.props['y']?.value).toBe(0);
    expect(peerA.getElement('box-1')?.props['fill']?.value).toBe('#ff6b6b');
    expect(peerA.getBoardHash()).toBe(peerB.getBoardHash());

    // Redo restores (150, 90) and keeps Peer B's fill
    const redoOps = peerA.redo();
    peerB.applyBatch(redoOps);

    expect(peerA.getElement('box-1')?.props['x']?.value).toBe(150);
    expect(peerA.getElement('box-1')?.props['y']?.value).toBe(90);
    expect(peerA.getElement('box-1')?.props['fill']?.value).toBe('#ff6b6b');
    expect(peerA.getBoardHash()).toBe(peerB.getBoardHash());
  });

  it('undoes and redoes element creation cleanly without dangling live elements', () => {
    const store = new CRDTStore('peer-a', { now: () => 5_000 });
    store.createElement({ id: 'temp-1', kind: 'ellipse', props: { x: 42, y: 24 } });
    expect(store.getElements()).toHaveLength(1);

    store.undo();
    expect(store.getElements()).toHaveLength(0);

    store.redo();
    expect(store.getElements()).toHaveLength(1);
    expect(store.getElement('temp-1')?.props['x']?.value).toBe(42);
  });

  it('supports non-mutating read-only Time-Travel projectAt(0..N)', () => {
    const store = new CRDTStore('peer-a', { now: () => 6_000 });
    store.createElement({ id: 'n1', kind: 'arch_node', props: { label: 'Client' } });
    store.updateElementProps('n1', { label: 'Web Client' });
    store.createElement({ id: 'n2', kind: 'arch_node', props: { label: 'Gateway' } });

    const liveHash = store.getBoardHash();
    const liveOpCount = store.getOpCount();
    const liveClock = store.getClock();

    const empty = store.projectAt(0);
    expect(empty.elements).toHaveLength(0);
    expect(empty.lastOp).toBeNull();

    const latest = store.projectAt(liveOpCount);
    expect(latest.elements).toHaveLength(2);
    expect(latest.hash).toBe(liveHash);

    const mid = store.projectAt(3);
    expect(mid.elements).toHaveLength(1);
    expect(mid.elements[0]?.id).toBe('n1');

    // Confirm live store is completely unaffected
    expect(store.getBoardHash()).toBe(liveHash);
    expect(store.getOpCount()).toBe(liveOpCount);
    expect(store.getClock()).toEqual(liveClock);
    expect(store.canUndo()).toBe(true);
  });

  it('ignores prototype pollution keys safely', () => {
    const store = new CRDTStore('peer-a', { now: () => 7_000 });
    const malicious: CRDTOp = {
      opId: 'evil:1',
      clientId: 'evil',
      batchId: 'evil:b1',
      hlc: { ts: 7_001, counter: 0, clientId: 'evil' },
      elementId: 'safe-1',
      kind: 'rect',
      field: '__proto__',
      value: { polluted: true },
    };

    store.applyOp(malicious);
    expect(({} as { polluted?: boolean }).polluted).toBeUndefined();
  });
});
