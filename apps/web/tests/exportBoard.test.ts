import { CRDTStore } from '@syncboard/crdt';
import { describe, expect, it } from 'vitest';
import {
  buildBoardSvgString,
  importBoardFromJson,
  serializeBoardJson,
} from '../src/canvas/exportBoard';

describe('Board Export & JSON Import', () => {
  it('round-trips CRDT board snapshots through SyncBoard JSON cleanly', () => {
    const source = new CRDTStore('export-src');
    source.createElement({
      id: 'star-1',
      kind: 'star',
      props: { x: 20, y: 30, width: 100, height: 100, stroke: '#4438d6', fill: '#4438d626' },
    });
    source.createElement({
      id: 'tri-1',
      kind: 'triangle',
      props: { x: 160, y: 40, width: 90, height: 80, stroke: '#c9324a' },
    });

    const json = serializeBoardJson('Sprint Demo', 'SYNC-99AAA', source.getSnapshot());
    expect(json).toContain('"app": "SyncBoard"');

    const dest = new CRDTStore('export-dest');
    const result = importBoardFromJson(json, dest);
    expect(result.title).toBe('Sprint Demo');
    expect(result.count).toBe(2);
    expect(dest.getBoardHash()).toBe(source.getBoardHash());
  });

  it('produces valid SVG containing triangle and star polygons', () => {
    const store = new CRDTStore('svg-src');
    store.createElement({
      id: 't1',
      kind: 'triangle',
      props: { x: 10, y: 10, width: 80, height: 80, stroke: '#1b1d4d' },
    });
    store.createElement({
      id: 's1',
      kind: 'star',
      props: { x: 120, y: 10, width: 80, height: 80, stroke: '#4438d6' },
    });

    const svg = buildBoardSvgString(store.getElements());
    expect(svg.startsWith('<svg')).toBe(true);
    expect(svg).toContain('<polygon');
    expect(svg.endsWith('</svg>')).toBe(true);
  });

  it('rejects malformed JSON files', () => {
    const store = new CRDTStore('bad-import');
    expect(() => importBoardFromJson('{"oops":true}', store)).toThrow();
  });
});
