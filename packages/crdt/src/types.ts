export interface HLC {
  ts: number;
  counter: number;
  clientId: string;
}

export type ElementKind =
  | 'freehand'
  | 'rect'
  | 'ellipse'
  | 'triangle'
  | 'diamond'
  | 'star'
  | 'sticky'
  | 'text'
  | 'arrow'
  | 'frame'
  | 'arch_node';

export interface LWWRegister<T> {
  value: T;
  hlc: HLC;
}

export interface CRDTElement {
  id: string;
  kind: ElementKind;
  deleted: LWWRegister<boolean>;
  zIndex: LWWRegister<string>;
  props: Record<string, LWWRegister<unknown>>;
}

export type ReservedField = '$deleted' | '$zIndex';

export interface CRDTOp {
  opId: string;
  clientId: string;
  batchId: string;
  hlc: HLC;
  elementId: string;
  kind: ElementKind;
  field: string;
  value: unknown;
}

export type ChangeSource = 'local' | 'remote' | 'undo' | 'redo' | 'snapshot';

export type StoreListener = (ops: readonly CRDTOp[], source: ChangeSource) => void;

export interface ProjectedBoardState {
  opIndex: number;
  totalOps: number;
  elements: CRDTElement[];
  allElements: CRDTElement[];
  lastOp: CRDTOp | null;
  hash: string;
}

export interface CreateElementInput {
  id: string;
  kind: ElementKind;
  zIndex?: string;
  props?: Record<string, unknown>;
  batchId?: string;
  recordUndo?: boolean;
}

export interface MutationOptions {
  batchId?: string;
  recordUndo?: boolean;
}

export interface CRDTStoreOptions {
  now?: () => number;
  initialSnapshot?: readonly CRDTElement[];
}
