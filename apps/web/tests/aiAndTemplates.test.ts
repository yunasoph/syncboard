import { CRDTStore } from '@syncboard/crdt';
import { describe, expect, it } from 'vitest';
import { insertStarterTemplate, STARTER_TEMPLATES } from '../src/templates/starterTemplates';

function overlaps(
  a: { x: number; y: number; w: number; h: number },
  b: { x: number; y: number; w: number; h: number },
): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

describe('CRDT external atomic undo batch & 4 offline starter templates', () => {
  it('reverts and restores a server-generated AI diagram batch in 1 undo/redo click even when WS arrived first', () => {
    const server = new CRDTStore('server-ai');
    const batchId = 'ai-batch-1';
    const ops1 = server.createElement({
      id: 'ai-n1',
      kind: 'arch_node',
      batchId,
      recordUndo: false,
      props: { archKind: 'client', x: 10, y: 20, width: 196, height: 68, label: 'Client' },
    });
    const ops2 = server.createElement({
      id: 'ai-n2',
      kind: 'arch_node',
      batchId,
      recordUndo: false,
      props: { archKind: 'redis_cache', x: 280, y: 20, width: 196, height: 68, label: 'Redis' },
    });
    const allOps = [...ops1, ...ops2];

    const client = new CRDTStore('client-1');
    // Simulate WS OP_BATCH arriving BEFORE the HTTP response
    client.applyBatch(allOps);
    expect(client.getElements().length).toBe(2);
    expect(client.canUndo()).toBe(false);

    // HTTP response arrives -> register as single undoable external batch
    client.applyExternalUndoableBatch(allOps, batchId);
    expect(client.canUndo()).toBe(true);
    expect(client.getElements().length).toBe(2);

    // 1-click Undo removes the entire generated diagram
    const undoOps = client.undo();
    expect(undoOps.length).toBeGreaterThan(0);
    expect(client.getElements().length).toBe(0);

    // 1-click Redo restores both nodes cleanly
    client.redo();
    expect(client.getElements().length).toBe(2);
  });

  it('inserts all 4 bundled starter templates offline with zero leaf overlap and 1-click undo', () => {
    expect(STARTER_TEMPLATES.length).toBe(4);

    for (const tpl of STARTER_TEMPLATES) {
      const store = new CRDTStore(`tpl-test-${tpl.id}`);
      const inserted = insertStarterTemplate(store, tpl.id);
      expect(inserted.elementIds.length).toBeGreaterThan(3);

      const leafNodes = store
        .getElements()
        .filter(
          (el) =>
            el.kind !== 'arrow' &&
            el.kind !== 'frame' &&
            el.kind !== 'freehand' &&
            el.props['archKind']?.value !== 'vpc_group',
        )
        .map((el) => ({
          id: el.id,
          x: Number(el.props['x']?.value ?? 0),
          y: Number(el.props['y']?.value ?? 0),
          w: Number(el.props['width']?.value ?? 100),
          h: Number(el.props['height']?.value ?? 60),
        }));

      for (let i = 0; i < leafNodes.length; i += 1) {
        for (let j = i + 1; j < leafNodes.length; j += 1) {
          expect(overlaps(leafNodes[i]!, leafNodes[j]!)).toBe(false);
        }
      }

      // Entire template reverts in a single undo click
      expect(store.canUndo()).toBe(true);
      store.undo();
      expect(store.getElements().length).toBe(0);
    }
  });
});
