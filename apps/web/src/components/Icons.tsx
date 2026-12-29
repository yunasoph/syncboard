import React from 'react';

interface IconProps {
  paths: readonly string[];
  className?: string;
  size?: number;
}

export function SvgIcon({ paths, className = '', size = 18 }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.85}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      {paths.map((d, i) => (
        <path key={i} d={d} />
      ))}
    </svg>
  );
}

export const TOOL_ICONS = {
  select: ['M5 3l14 8-6 1.5L10 19z'],
  pan: ['M12 3v18', 'M3 12h18', 'M9 6l3-3 3 3', 'M9 18l3 3 3-3', 'M6 9l-3 3 3 3', 'M18 9l3 3-3 3'],
  pen: ['M4 20l4-1L19 8l-3-3L5 16z', 'M14 7l3 3'],
  highlighter: ['M9 11l-6 6v3h9l3-3', 'M22 12l-4.6 4.6a2 2 0 0 1-2.8 0l-5.2-5.2a2 2 0 0 1 0-2.8L14 4'],
  rect: ['M4 6h16v12H4z'],
  ellipse: ['M12 5c5 0 9 3.1 9 7s-4 7-9 7-9-3.1-9-7 4-7 9-7z'],
  diamond: ['M12 3l9 9-9 9-9-9z'],
  line: ['M5 19L19 5'],
  arrow: ['M5 19L19 5', 'M11 5h8v8'],
  sticky: ['M4 4h16v10l-6 6H4z', 'M14 20v-6h6'],
  text: ['M5 6V4h14v2', 'M12 4v16', 'M9 20h6'],
  frame: ['M5 3v18', 'M19 3v18', 'M3 5h18', 'M3 19h18'],
  eraser: ['M20 20H7L3 16c-.8-.8-.8-2 0-2.8L13.5 2.7a2 2 0 0 1 2.8 0l4.9 4.9a2 2 0 0 1 0 2.8L11.5 20'],
  arch_node: ['M4 4h6v6H4z', 'M14 4h6v6h-6z', 'M9 14h6v6H9z', 'M7 10v2h10v-2', 'M12 12v2'],
  undo: ['M9 14L4 9l5-5', 'M4 9h10a6 6 0 0 1 0 12h-3'],
  redo: ['M15 14l5-5-5-5', 'M20 9H10a6 6 0 0 0 0 12h3'],
  sun: ['M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z', 'M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4'],
  moon: ['M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z'],
  help: ['M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20z', 'M9.1 9a3 3 0 0 1 5.8 1c0 2-3 2.5-3 4', 'M12 17h.01'],
  sparkles: ['M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z', 'M19 3v3M20.5 4.5h-3'],
  trash: ['M3 6h18', 'M8 6V4h8v2', 'M6 6l1 14h10l1-14'],
  copy: ['M9 9h11v11H9z', 'M5 15H4V4h11v1'],
  front: ['M12 19V5', 'M6 11l6-6 6 6', 'M5 20h14'],
  back: ['M12 5v14', 'M6 13l6 6 6-6', 'M5 4h14'],
  download: ['M12 3v12', 'M7 10l5 5 5-5', 'M5 20h14'],
  search: ['M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14z', 'M20 20l-4-4'],
  close: ['M6 6l12 12', 'M18 6L6 18'],
  chevronDown: ['M6 9l6 6 6-6'],
} as const;
