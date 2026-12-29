export type AnchorPort = 'n' | 'e' | 's' | 'w';

export type ConnectorRouting = 'straight' | 'curved' | 'elbow';

export type StrokeStyle = 'solid' | 'dashed';

export type ArchNodeKind =
  | 'client'
  | 'cdn'
  | 'load_balancer'
  | 'api_gateway'
  | 'microservice'
  | 'sql_db'
  | 'nosql_db'
  | 'redis_cache'
  | 'message_queue'
  | 'object_storage'
  | 'worker_gpu'
  | 'vpc_group';

export type ToolId =
  | 'select'
  | 'pan'
  | 'pen'
  | 'highlighter'
  | 'eraser'
  | 'line'
  | 'arrow'
  | 'rect'
  | 'round'
  | 'ellipse'
  | 'triangle'
  | 'diamond'
  | 'star'
  | 'text'
  | 'sticky'
  | 'frame'
  | 'arch_node';

export type ThemeMode = 'light' | 'dark';

export interface Point {
  x: number;
  y: number;
}

export interface Bounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface Camera {
  offsetX: number;
  offsetY: number;
  zoom: number;
}

export interface RenderTelemetry {
  fps: number;
  visibleCount: number;
  totalCount: number;
  frameTimeMs: number;
}

export interface ActiveTextEdit {
  elementId: string;
  field: 'text' | 'label' | 'title';
  initialValue: string;
}

export interface SnapTarget {
  elementId: string;
  port: AnchorPort;
  position: Point;
}
