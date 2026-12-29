import { CRDTStore } from '@syncboard/crdt';
import { describe, expect, it } from 'vitest';
import { BoardSession } from '../src/session/boardSession';
import { SimulatedChaosBridge } from '../src/sync/simulatedChaosBridge';

describe('Split-Screen Chaos Mode Bridge & Time-Travel Replay', () => {
  it('diverges on partition, preserves concurrent move + recolor, and converges identically on heal', () => {
    const base = new CRDTStore('seed');
    base.createElement({
      id: 'node-redis',
      kind: 'arch_node',
      props: { archKind: 'redis_cache', x: 100, y: 100, accentColor: '#ff6b6b', label: 'Redis' },
    });
    const snapshot = base.getSnapshot();

    const bridge = new SimulatedChaosBridge(snapshot);
    const sA = new BoardSession({ syncPort: bridge.peerA, roomCode: 'CA', title: 'A', starter: 'blank' });
    const sB = new BoardSession({ syncPort: bridge.peerB, roomCode: 'CB', title: 'B', starter: 'blank' });
    sA.store.loadSnapshot(snapshot, { clearHistory: true });
    sB.store.loadSnapshot(snapshot, { clearHistory: true });

    expect(sA.store.getBoardHash()).toBe(sB.store.getBoardHash());

    // Disconnect Peer B
    bridge.setPeerMode('B', 'disconnected');

    // Peer A moves node-redis
    sA.store.updateElementProps('node-redis', { x: 420, y: 260 });

    // Peer B recolors the same node-redis via setStrokeColor
    sB.setSelectedIds(['node-redis']);
    sB.setStrokeColor('#1f9d55');

    // Diverged with unsynced ops queued
    expect(sA.store.getBoardHash()).not.toBe(sB.store.getBoardHash());
    expect(bridge.peerA.getPendingCount()).toBeGreaterThan(0);
    expect(bridge.peerB.getPendingCount()).toBeGreaterThan(0);

    // Reconnect & heal
    bridge.healAll();

    // Both edits survived & SHA-256 hashes match identically
    expect(sA.store.getBoardHash()).toBe(sB.store.getBoardHash());
    expect(sA.store.getElement('node-redis')?.props['x']?.value).toBe(420);
    expect(sA.store.getElement('node-redis')?.props['y']?.value).toBe(260);
    expect(sA.store.getElement('node-redis')?.props['accentColor']?.value).toBe('#1f9d55');
    expect(sB.store.getElement('node-redis')?.props['x']?.value).toBe(420);
    expect(sB.store.getElement('node-redis')?.props['accentColor']?.value).toBe('#1f9d55');

    sA.destroy();
    sB.destroy();
    bridge.dispose();
  });

  it('converges identically under packet_reorder with duplicate injection', async () => {
    const bridge = new SimulatedChaosBridge();
    const sA = new BoardSession({ syncPort: bridge.peerA, roomCode: 'CA2', title: 'A', starter: 'blank' });
    const sB = new BoardSession({ syncPort: bridge.peerB, roomCode: 'CB2', title: 'B', starter: 'blank' });

    bridge.setPeerMode('A', 'packet_reorder');
    bridge.setPeerMode('B', 'packet_reorder');

    for (let i = 0; i < 20; i += 1) {
      sA.store.createElement({ id: `a-${i}`, kind: 'rect', props: { x: i * 10, y: 20 } });
      sB.store.createElement({ id: `b-${i}`, kind: 'sticky', props: { x: i * 12, text: `Note ${i}` } });
    }

    await new Promise((r) => setTimeout(r, 340));
    expect(sA.store.getBoardHash()).toBe(sB.store.getBoardHash());
    expect(sA.store.getElements().length).toBe(40);

    sA.destroy();
    sB.destroy();
    bridge.dispose();
  });

  it('projects Time-Travel replay read-only without mutating live store or undo stack', async () => {
    const session = new BoardSession({ roomCode: 'TT-TEST', title: 'TT', starter: 'blank' });
    session.store.createElement({ id: 'n1', kind: 'rect', props: { x: 10, y: 10 } });
    session.store.createElement({ id: 'n2', kind: 'ellipse', props: { x: 80, y: 20 } });

    const liveHash = session.store.getBoardHash();
    const liveOps = session.store.getOpCount();
    expect(session.store.canUndo()).toBe(true);

    await session.enterTimeTravel();
    expect(session.getSnapshot().timeTravel.active).toBe(true);
    expect(session.getSnapshot().timeTravel.totalOps).toBe(liveOps);

    session.setTimeTravelIndex(0);
    expect(session.getRenderElements().length).toBe(0);
    expect(session.store.getElements().length).toBe(2); // live store untouched!

    session.exitTimeTravel();
    expect(session.getSnapshot().timeTravel.active).toBe(false);
    expect(session.store.getBoardHash()).toBe(liveHash);
    expect(session.store.canUndo()).toBe(true);

    session.destroy();
  });
});
