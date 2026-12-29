import type { CRDTElement } from '@syncboard/crdt';
import { ARCH_NODE_MAP } from '../nodes/catalog';
import { resolveConnector } from './connectors';
import { getArchProps, getArrowProps, getPoints, getProp, getRect } from './elementModels';
import { getElementWorldBounds } from './spatialIndex';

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

function getContainedElements(
  frame: CRDTElement,
  allElements: readonly CRDTElement[],
): CRDTElement[] {
  const fb = getRect(frame);
  const byId = new Map(allElements.map((e) => [e.id, e]));
  return allElements.filter((el) => {
    if (el.id === frame.id || el.deleted.value) return false;
    const b = getElementWorldBounds(el, byId);
    const cx = (b.minX + b.maxX) / 2;
    const cy = (b.minY + b.maxY) / 2;
    return cx >= fb.x && cx <= fb.x + fb.width && cy >= fb.y && cy <= fb.y + fb.height;
  });
}

function sanitizeFilename(title: string): string {
  return (title.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'frame');
}

export function buildFrameSvgString(
  frame: CRDTElement,
  allElements: readonly CRDTElement[],
): string {
  const fb = getRect(frame);
  const byId = new Map(allElements.map((e) => [e.id, e]));
  const contained = getContainedElements(frame, allElements);
  const parts: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${fb.width}" height="${fb.height}" viewBox="${fb.x} ${fb.y} ${fb.width} ${fb.height}">`,
    `<rect x="${fb.x}" y="${fb.y}" width="${fb.width}" height="${fb.height}" rx="12" fill="#ffffff" stroke="#dce0f1" stroke-width="1.5"/>`,
  ];

  for (const el of contained) {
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
    } else if (el.kind === 'freehand') {
      const pts = getPoints(el);
      if (pts.length > 0) {
        const d = pts.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x} ${y}`).join(' ');
        const stroke = getProp<string>(el, 'stroke', '#4655f5');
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
          `<g><rect x="${r.x}" y="${r.y}" width="${r.width}" height="${r.height}" rx="14" fill="#ffffff" stroke="#dce0f1" stroke-width="1.5"/>` +
            `<rect x="${r.x + 12}" y="${r.y + 14}" width="40" height="40" rx="11" fill="${escapeXml(arch.color)}"/>` +
            `<text x="${r.x + 62}" y="${r.y + 30}" font-family="Figtree,sans-serif" font-size="13.5" font-weight="600" fill="#1b2150">${escapeXml(arch.label)}</text>` +
            `<text x="${r.x + 62}" y="${r.y + 47}" font-family="Figtree,sans-serif" font-size="11.5" fill="#656b92">${escapeXml(`${arch.techTag} · ${arch.metric}`)}</text></g>`,
        );
      }
    } else if (el.kind === 'sticky') {
      const r = getRect(el);
      const noteColor = getProp<string>(el, 'noteColor', '#ffe58a');
      const text = getProp<string>(el, 'text', '');
      parts.push(
        `<g><rect x="${r.x}" y="${r.y}" width="${r.width}" height="${r.height}" rx="6" fill="${escapeXml(noteColor)}"/>` +
          `<text x="${r.x + 14}" y="${r.y + 28}" font-family="Figtree,sans-serif" font-size="13" fill="#2d2608">${escapeXml(text)}</text></g>`,
      );
    } else if (el.kind === 'text') {
      const r = getRect(el);
      const text = getProp<string>(el, 'text', '');
      const fs = Number(getProp(el, 'fontSize', 18));
      const color = getProp<string>(el, 'stroke', '#1b2150');
      parts.push(
        `<text x="${r.x + 4}" y="${r.y + fs}" font-family="Figtree,sans-serif" font-size="${fs}" font-weight="600" fill="${escapeXml(color)}">${escapeXml(text)}</text>`,
      );
    } else if (el.kind === 'ellipse') {
      const r = getRect(el);
      parts.push(
        `<ellipse cx="${r.x + r.width / 2}" cy="${r.y + r.height / 2}" rx="${r.width / 2}" ry="${r.height / 2}" fill="${escapeXml(getProp(el, 'fill', 'transparent'))}" stroke="${escapeXml(getProp(el, 'stroke', '#4655f5'))}" stroke-width="${Number(getProp(el, 'strokeWidth', 2))}"/>`,
      );
    } else if (el.kind === 'diamond') {
      const r = getRect(el);
      const pts = `${r.x + r.width / 2},${r.y} ${r.x + r.width},${r.y + r.height / 2} ${r.x + r.width / 2},${r.y + r.height} ${r.x},${r.y + r.height / 2}`;
      parts.push(
        `<polygon points="${pts}" fill="${escapeXml(getProp(el, 'fill', 'transparent'))}" stroke="${escapeXml(getProp(el, 'stroke', '#4655f5'))}" stroke-width="${Number(getProp(el, 'strokeWidth', 2))}"/>`,
      );
    } else {
      const r = getRect(el);
      parts.push(
        `<rect x="${r.x}" y="${r.y}" width="${r.width}" height="${r.height}" rx="10" fill="${escapeXml(getProp(el, 'fill', 'transparent'))}" stroke="${escapeXml(getProp(el, 'stroke', '#4655f5'))}" stroke-width="${Number(getProp(el, 'strokeWidth', 2))}"/>`,
      );
    }
  }

  parts.push('</svg>');
  return parts.join('');
}

export function exportFrameAsSvg(
  frame: CRDTElement,
  allElements: readonly CRDTElement[],
): void {
  const title = getProp<string>(frame, 'title', 'frame');
  const svg = buildFrameSvgString(frame, allElements);
  downloadBlob(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }), `${sanitizeFilename(title)}.svg`);
}

export async function exportFrameAsPng(
  frame: CRDTElement,
  allElements: readonly CRDTElement[],
): Promise<void> {
  const fb = getRect(frame);
  const title = getProp<string>(frame, 'title', 'frame');
  const svg = buildFrameSvgString(frame, allElements);
  const svgBlob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(svgBlob);

  try {
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('Failed to rasterize SVG frame'));
      img.src = url;
    });

    const scale = 2;
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(fb.width * scale);
    canvas.height = Math.round(fb.height * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.scale(scale, scale);
    ctx.drawImage(img, 0, 0, fb.width, fb.height);

    const pngBlob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/png'),
    );
    if (pngBlob) {
      downloadBlob(pngBlob, `${sanitizeFilename(title)}.png`);
    }
  } finally {
    URL.revokeObjectURL(url);
  }
}
