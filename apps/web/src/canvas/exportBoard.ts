import type { CRDTElement, CRDTStore } from '@syncboard/crdt';
import { ARCH_NODE_MAP } from '../nodes/catalog';
import { resolveConnector } from './connectors';
import {
  getArchProps,
  getArrowProps,
  getPoints,
  getProp,
  getRect,
  getStarVertices,
  getTriangleVertices,
} from './elementModels';
import { getElementWorldBounds } from './spatialIndex';
import type { Bounds } from './types';

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function slugify(value: string): string {
  return value.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'syncboard';
}

export function computeExportBounds(elements: readonly CRDTElement[], margin = 48): Bounds {
  const live = elements.filter((e) => !e.deleted.value);
  if (live.length === 0) {
    return { minX: 0, minY: 0, maxX: 960, maxY: 600 };
  }
  const byId = new Map(live.map((e) => [e.id, e]));
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const el of live) {
    const b = getElementWorldBounds(el, byId);
    if (b.minX < minX) minX = b.minX;
    if (b.minY < minY) minY = b.minY;
    if (b.maxX > maxX) maxX = b.maxX;
    if (b.maxY > maxY) maxY = b.maxY;
  }
  return {
    minX: minX - margin,
    minY: minY - margin,
    maxX: maxX + margin,
    maxY: maxY + margin,
  };
}

export function buildBoardSvgString(elements: readonly CRDTElement[], bounds?: Bounds): string {
  const live = elements.filter((e) => !e.deleted.value);
  const byId = new Map(live.map((e) => [e.id, e]));
  const b = bounds ?? computeExportBounds(live, 48);
  const width = Math.max(100, Math.round(b.maxX - b.minX));
  const height = Math.max(100, Math.round(b.maxY - b.minY));

  const parts: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${b.minX} ${b.minY} ${width} ${height}">`,
    `<rect x="${b.minX}" y="${b.minY}" width="${width}" height="${height}" fill="#ffffff"/>`,
  ];

  for (const el of live) {
    if (el.kind === 'arrow') {
      const props = getArrowProps(el);
      const r = resolveConnector(el, byId);
      const d =
        r.routing === 'curved' && r.c1 && r.c2
          ? `M${r.start.x} ${r.start.y} C${r.c1.x} ${r.c1.y} ${r.c2.x} ${r.c2.y} ${r.end.x} ${r.end.y}`
          : r.polyline.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x} ${p.y}`).join(' ');
      const dash = props.strokeStyle === 'dashed' || props.animated ? ' stroke-dasharray="7 6"' : '';
      parts.push(
        `<path d="${d}" fill="none" stroke="${escapeXml(props.stroke)}" stroke-width="${props.strokeWidth}" stroke-linecap="round"${dash}/>`,
      );
      if (props.endArrow) {
        const len = Math.max(10, props.strokeWidth * 4);
        const ax = r.end.x - len * Math.cos(r.endAngle - 0.45);
        const ay = r.end.y - len * Math.sin(r.endAngle - 0.45);
        const bx = r.end.x - len * Math.cos(r.endAngle + 0.45);
        const by = r.end.y - len * Math.sin(r.endAngle + 0.45);
        parts.push(`<polygon points="${r.end.x},${r.end.y} ${ax},${ay} ${bx},${by}" fill="${escapeXml(props.stroke)}"/>`);
      }
    } else if (el.kind === 'freehand') {
      const pts = getPoints(el);
      if (pts.length > 0) {
        const d = pts.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x} ${y}`).join(' ');
        const stroke = getProp<string>(el, 'stroke', '#1b1d4d');
        const sw = Number(getProp(el, 'strokeWidth', 3));
        const op = getProp<boolean>(el, 'isHighlighter', false) ? 0.34 : 1;
        parts.push(
          `<path d="${d}" fill="none" stroke="${escapeXml(stroke)}" stroke-width="${sw}" stroke-opacity="${op}" stroke-linecap="round" stroke-linejoin="round"/>`,
        );
      }
    } else if (el.kind === 'arch_node') {
      const r = getRect(el);
      const arch = getArchProps(el);
      const def = ARCH_NODE_MAP[arch.archKind] ?? ARCH_NODE_MAP.microservice;
      if (def.isContainer) {
        parts.push(
          `<rect x="${r.x}" y="${r.y}" width="${r.width}" height="${r.height}" rx="18" fill="${def.tintLight}" stroke="${escapeXml(arch.color)}" stroke-dasharray="7 5" stroke-width="1.5"/>`,
        );
      } else {
        parts.push(
          `<g><rect x="${r.x}" y="${r.y}" width="${r.width}" height="${r.height}" rx="14" fill="#ffffff" stroke="#d9dcea" stroke-width="1.5"/>` +
            `<rect x="${r.x + 12}" y="${r.y + 14}" width="40" height="40" rx="11" fill="${escapeXml(arch.color)}"/>` +
            `<text x="${r.x + 62}" y="${r.y + 30}" font-family="Bricolage Grotesque,sans-serif" font-size="13.5" font-weight="600" fill="#1b1d4d">${escapeXml(arch.label)}</text>` +
            `<text x="${r.x + 62}" y="${r.y + 47}" font-family="Bricolage Grotesque,sans-serif" font-size="11.5" fill="#5a5e8a">${escapeXml(`${arch.techTag} · ${arch.metric}`)}</text></g>`,
        );
      }
    } else if (el.kind === 'sticky') {
      const r = getRect(el);
      const noteColor = getProp<string>(el, 'noteColor', '#ffe45c');
      const text = getProp<string>(el, 'text', '');
      parts.push(
        `<g><rect x="${r.x}" y="${r.y}" width="${r.width}" height="${r.height}" rx="6" fill="${escapeXml(noteColor)}"/>` +
          `<text x="${r.x + 14}" y="${r.y + 28}" font-family="Bricolage Grotesque,sans-serif" font-size="13" fill="#2d2608">${escapeXml(text)}</text></g>`,
      );
    } else if (el.kind === 'text') {
      const r = getRect(el);
      const text = getProp<string>(el, 'text', '');
      const fs = Number(getProp(el, 'fontSize', 18));
      const color = getProp<string>(el, 'stroke', '#1b1d4d');
      parts.push(
        `<text x="${r.x + 4}" y="${r.y + fs}" font-family="Bricolage Grotesque,sans-serif" font-size="${fs}" font-weight="600" fill="${escapeXml(color)}">${escapeXml(text)}</text>`,
      );
    } else if (el.kind === 'ellipse') {
      const r = getRect(el);
      parts.push(
        `<ellipse cx="${r.x + r.width / 2}" cy="${r.y + r.height / 2}" rx="${r.width / 2}" ry="${r.height / 2}" fill="${escapeXml(getProp(el, 'fill', 'transparent'))}" stroke="${escapeXml(getProp(el, 'stroke', '#4438d6'))}" stroke-width="${Number(getProp(el, 'strokeWidth', 2))}"/>`,
      );
    } else if (el.kind === 'diamond') {
      const r = getRect(el);
      const pts = `${r.x + r.width / 2},${r.y} ${r.x + r.width},${r.y + r.height / 2} ${r.x + r.width / 2},${r.y + r.height} ${r.x},${r.y + r.height / 2}`;
      parts.push(
        `<polygon points="${pts}" fill="${escapeXml(getProp(el, 'fill', 'transparent'))}" stroke="${escapeXml(getProp(el, 'stroke', '#4438d6'))}" stroke-width="${Number(getProp(el, 'strokeWidth', 2))}"/>`,
      );
    } else if (el.kind === 'triangle') {
      const r = getRect(el);
      const pts = getTriangleVertices(r.x, r.y, r.width, r.height)
        .map((p) => `${p.x},${p.y}`)
        .join(' ');
      parts.push(
        `<polygon points="${pts}" fill="${escapeXml(getProp(el, 'fill', 'transparent'))}" stroke="${escapeXml(getProp(el, 'stroke', '#4438d6'))}" stroke-width="${Number(getProp(el, 'strokeWidth', 2))}"/>`,
      );
    } else if (el.kind === 'star') {
      const r = getRect(el);
      const pts = getStarVertices(r.x, r.y, r.width, r.height)
        .map((p) => `${p.x},${p.y}`)
        .join(' ');
      parts.push(
        `<polygon points="${pts}" fill="${escapeXml(getProp(el, 'fill', 'transparent'))}" stroke="${escapeXml(getProp(el, 'stroke', '#4438d6'))}" stroke-width="${Number(getProp(el, 'strokeWidth', 2))}"/>`,
      );
    } else if (el.kind === 'frame') {
      const r = getRect(el);
      parts.push(
        `<rect x="${r.x}" y="${r.y}" width="${r.width}" height="${r.height}" rx="12" fill="none" stroke="#d9dcea" stroke-width="1.5"/>`,
      );
    } else {
      const r = getRect(el);
      const cr = Number(getProp(el, 'cornerRadius', 0));
      parts.push(
        `<rect x="${r.x}" y="${r.y}" width="${r.width}" height="${r.height}" rx="${cr}" fill="${escapeXml(getProp(el, 'fill', 'transparent'))}" stroke="${escapeXml(getProp(el, 'stroke', '#4438d6'))}" stroke-width="${Number(getProp(el, 'strokeWidth', 2))}"/>`,
      );
    }
  }

  parts.push('</svg>');
  return parts.join('');
}

export function exportBoardAsSvg(elements: readonly CRDTElement[], title: string): void {
  const svg = buildBoardSvgString(elements);
  downloadBlob(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }), `${slugify(title)}.svg`);
}

async function exportRaster(
  elements: readonly CRDTElement[],
  title: string,
  mime: 'image/png' | 'image/jpeg',
  ext: 'png' | 'jpg',
): Promise<void> {
  const bounds = computeExportBounds(elements, 48);
  const width = Math.max(100, Math.round(bounds.maxX - bounds.minX));
  const height = Math.max(100, Math.round(bounds.maxY - bounds.minY));
  const svg = buildBoardSvgString(elements, bounds);
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }));

  try {
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('Failed to rasterize board SVG'));
      img.src = url;
    });

    const scale = 2;
    const canvas = document.createElement('canvas');
    canvas.width = width * scale;
    canvas.height = height * scale;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.scale(scale, scale);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, mime, mime === 'image/jpeg' ? 0.92 : undefined),
    );
    if (blob) {
      downloadBlob(blob, `${slugify(title)}.${ext}`);
    }
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function exportBoardAsPng(elements: readonly CRDTElement[], title: string): Promise<void> {
  return exportRaster(elements, title, 'image/png', 'png');
}

export function exportBoardAsJpg(elements: readonly CRDTElement[], title: string): Promise<void> {
  return exportRaster(elements, title, 'image/jpeg', 'jpg');
}

export interface SerializedBoardFile {
  app: 'SyncBoard';
  version: 1;
  title: string;
  code: string;
  exportedAt: string;
  elements: CRDTElement[];
}

export function serializeBoardJson(
  title: string,
  code: string,
  elements: readonly CRDTElement[],
): string {
  const payload: SerializedBoardFile = {
    app: 'SyncBoard',
    version: 1,
    title,
    code,
    exportedAt: new Date().toISOString(),
    elements: elements.map((el) => el),
  };
  return JSON.stringify(payload, null, 2);
}

export function exportBoardAsJson(
  title: string,
  code: string,
  elements: readonly CRDTElement[],
): void {
  const json = serializeBoardJson(title, code, elements);
  downloadBlob(
    new Blob([json], { type: 'application/json;charset=utf-8' }),
    `${slugify(title)}.syncboard.json`,
  );
}

export function importBoardFromJson(
  jsonText: string,
  store: CRDTStore,
): { title: string; count: number } {
  const parsed = JSON.parse(jsonText) as Partial<SerializedBoardFile>;
  if (!parsed || !Array.isArray(parsed.elements)) {
    throw new Error('Invalid SyncBoard JSON file: missing elements array.');
  }
  const elements = parsed.elements as CRDTElement[];
  for (const el of elements) {
    if (!el || typeof el.id !== 'string' || typeof el.kind !== 'string' || !el.deleted || !el.zIndex) {
      throw new Error('Invalid element structure in SyncBoard JSON file.');
    }
  }
  store.loadSnapshot(elements, { clearHistory: true });
  return {
    title: typeof parsed.title === 'string' && parsed.title.trim() ? parsed.title.trim() : 'Imported board',
    count: store.getElements().length,
  };
}
