import {
  bringToFront as nextFrontKey,
  compareFractionalKeys,
  moveBetween as nextBetweenKey,
  sendToBack as nextBackKey,
} from './fractionalIndex.js';
import { computeBoardHash } from './hash.js';
import { cloneHLC, compareCodeUnits, compareHLC, HybridLogicalClock, ZERO_HLC } from './hlc.js';
import type {
  ChangeSource,
  CRDTElement,
  CRDTOp,
  CRDTStoreOptions,
  CreateElementInput,
  ElementKind,
  LWWRegister,
  MutationOptions,
  ProjectedBoardState,
  StoreListener,
} from './types.js';

const FORBIDDEN_PROP_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const FIELD_DELETED = '$deleted';
const FIELD_Z_INDEX = '$zIndex';
const MAX_UNDO_STACK = 250;

interface InternalElement {
  id: string;
  kind: LWWRegister<ElementKind>;
  deleted: LWWRegister<boolean>;
  zIndex: LWWRegister<string>;
  props: Map<string, LWWRegister<unknown>>;
}

interface UndoFieldDelta {
  elementId: string;
  kind: ElementKind;
  field: string;
  prevExists: boolean;
  prevValue: unknown;
  nextValue: unknown;
}

interface UndoBatch {
  batchId: string;
  deltas: Map<string, UndoFieldDelta>;
}

function isSafePropKey(key: string): boolean {
  return key.length > 0 && !FORBIDDEN_PROP_KEYS.has(key);
}

function cloneValue<T>(value: T): T {
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => cloneValue(item)) as T;
  }
  const source = value as Record<string, unknown>;
  const target: Record<string, unknown> = {};
  for (const key of Object.keys(source)) {
    if (!isSafePropKey(key)) continue;
    target[key] = cloneValue(source[key]);
  }
  return target as T;
}

function cloneRegister<T>(reg: LWWRegister<T>): LWWRegister<T> {
  return {
    value: cloneValue(reg.value),
    hlc: cloneHLC(reg.hlc),
  };
}

function toPublicElement(internal: InternalElement): CRDTElement {
  const props: Record<string, LWWRegister<unknown>> = {};
  const sortedKeys = Array.from(internal.props.keys()).sort(compareCodeUnits);
  for (const key of sortedKeys) {
    const reg = internal.props.get(key);
    if (reg !== undefined) {
      props[key] = cloneRegister(reg);
    }
  }
  return {
    id: internal.id,
    kind: internal.kind.value,
    deleted: cloneRegister(internal.deleted),
    zIndex: cloneRegister(internal.zIndex),
    props,
  };
}

function createSkeletonElement(id: string, kind: ElementKind): InternalElement {
  return {
    id,
    kind: { value: kind, hlc: cloneHLC(ZERO_HLC) },
    deleted: { value: true, hlc: cloneHLC(ZERO_HLC) },
    zIndex: { value: 'a0', hlc: cloneHLC(ZERO_HLC) },
    props: new Map(),
  };
}

function loadElementIntoMap(target: Map<string, InternalElement>, el: CRDTElement): void {
  const internal: InternalElement = {
    id: el.id,
    kind: { value: el.kind, hlc: cloneHLC(el.deleted.hlc) },
    deleted: cloneRegister(el.deleted),
    zIndex: cloneRegister(el.zIndex),
    props: new Map(),
  };
  for (const key of Object.keys(el.props)) {
    if (!isSafePropKey(key)) continue;
    const reg = el.props[key];
    if (reg !== undefined) {
      internal.props.set(key, cloneRegister(reg));
    }
  }
  target.set(el.id, internal);
}

function applyOpToMap(elements: Map<string, InternalElement>, op: CRDTOp): boolean {
  let el = elements.get(op.elementId);
  if (!el) {
    el = createSkeletonElement(op.elementId, op.kind);
    elements.set(op.elementId, el);
  }

  let won = false;
  if (compareHLC(op.hlc, el.kind.hlc) > 0) {
    el.kind = { value: op.kind, hlc: cloneHLC(op.hlc) };
  }

  if (op.field === FIELD_DELETED) {
    if (compareHLC(op.hlc, el.deleted.hlc) > 0) {
      el.deleted = { value: Boolean(op.value), hlc: cloneHLC(op.hlc) };
      won = true;
    }
  } else if (op.field === FIELD_Z_INDEX) {
    if (typeof op.value === 'string' && compareHLC(op.hlc, el.zIndex.hlc) > 0) {
      el.zIndex = { value: op.value, hlc: cloneHLC(op.hlc) };
      won = true;
    }
  } else if (isSafePropKey(op.field)) {
    const existing = el.props.get(op.field);
    if (!existing || compareHLC(op.hlc, existing.hlc) > 0) {
      el.props.set(op.field, { value: cloneValue(op.value), hlc: cloneHLC(op.hlc) });
      won = true;
    }
  }

  return won;
}

function sortInternalElements(elements: InternalElement[]): InternalElement[] {
  return elements.sort((a, b) => {
    const byZ = compareFractionalKeys(a.zIndex.value, b.zIndex.value);
    if (byZ !== 0) return byZ;
    const byHlc = compareHLC(a.zIndex.hlc, b.zIndex.hlc);
    if (byHlc !== 0) return byHlc;
    return compareCodeUnits(a.id, b.id);
  });
}

function deltaKey(elementId: string, field: string): string {
  return `${elementId}\0${field}`;
}

/**
 * Pure read-only Time-Travel projection over an ordered slice of operations.
 * Never mutates the source arrays or any live CRDTStore.
 */
export function projectOpsAt(
  ops: readonly CRDTOp[],
  opIndex: number,
  baseSnapshot?: readonly CRDTElement[],
): ProjectedBoardState {
  const clamped = Math.max(0, Math.min(Math.floor(opIndex), ops.length));
  const map = new Map<string, InternalElement>();

  if (baseSnapshot) {
    for (const el of baseSnapshot) {
      loadElementIntoMap(map, el);
    }
  }

  const seen = new Set<string>();
  let lastOp: CRDTOp | null = null;
  for (let i = 0; i < clamped; i += 1) {
    const op = ops[i]!;
    if (seen.has(op.opId)) continue;
    seen.add(op.opId);
    applyOpToMap(map, op);
    lastOp = op;
  }

  const allInternal = Array.from(map.values());
  const allElements = allInternal
    .slice()
    .sort((a, b) => compareCodeUnits(a.id, b.id))
    .map(toPublicElement);
  const liveElements = sortInternalElements(allInternal.filter((el) => !el.deleted.value)).map(
    toPublicElement,
  );

  return {
    opIndex: clamped,
    totalOps: ops.length,
    elements: liveElements,
    allElements,
    lastOp: lastOp ? { ...lastOp, hlc: cloneHLC(lastOp.hlc), value: cloneValue(lastOp.value) } : null,
    hash: computeBoardHash(liveElements),
  };
}

/**
 * Per-property Last-Write-Wins Element Map CRDT store with:
 * - Hybrid Logical Clock total ordering
 * - Fractional indexing Z-order helpers
 * - Idempotent out-of-order op application
 * - Per-user inverse-patch undo/redo emitting fresh HLC ops
 * - Read-only Time-Travel projection
 */
export class CRDTStore {
  readonly clientId: string;

  private readonly clock: HybridLogicalClock;
  private readonly elements = new Map<string, InternalElement>();
  private readonly seenOpIds = new Set<string>();
  private readonly opLog: CRDTOp[] = [];
  private readonly baseSnapshot: CRDTElement[] = [];
  private readonly listeners = new Set<StoreListener>();

  private readonly undoStack: UndoBatch[] = [];
  private readonly redoStack: UndoBatch[] = [];
  private readonly recordedUndoBatchIds = new Set<string>();

  private opSeq = 0;
  private batchSeq = 0;

  constructor(clientId: string, options: CRDTStoreOptions = {}) {
    if (!clientId) {
      throw new Error('CRDTStore requires a non-empty clientId');
    }
    this.clientId = clientId;
    this.clock = new HybridLogicalClock(clientId, options.now);

    if (options.initialSnapshot) {
      this.loadSnapshot(options.initialSnapshot, { clearHistory: true });
    }
  }

  subscribe(listener: StoreListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(ops: readonly CRDTOp[], source: ChangeSource): void {
    if (this.listeners.size === 0) return;
    for (const listener of this.listeners) {
      listener(ops, source);
    }
  }

  private nextOpId(): string {
    this.opSeq += 1;
    return `${this.clientId}:${this.opSeq}`;
  }

  private nextBatchId(explicit?: string): string {
    if (explicit && explicit.length > 0) return explicit;
    this.batchSeq += 1;
    return `${this.clientId}:b${this.batchSeq}`;
  }

  private makeOp(elementId: string, kind: ElementKind, field: string, value: unknown, batchId: string): CRDTOp {
    return {
      opId: this.nextOpId(),
      clientId: this.clientId,
      batchId,
      hlc: this.clock.tick(),
      elementId,
      kind,
      field,
      value: cloneValue(value),
    };
  }

  private captureFieldState(elementId: string, field: string): { exists: boolean; value: unknown } {
    const el = this.elements.get(elementId);
    if (!el) {
      if (field === FIELD_DELETED) return { exists: false, value: true };
      if (field === FIELD_Z_INDEX) return { exists: false, value: 'a0' };
      return { exists: false, value: undefined };
    }
    if (field === FIELD_DELETED) return { exists: true, value: el.deleted.value };
    if (field === FIELD_Z_INDEX) return { exists: true, value: el.zIndex.value };
    const reg = el.props.get(field);
    if (!reg) return { exists: false, value: undefined };
    return { exists: true, value: cloneValue(reg.value) };
  }

  private recordUndoDeltas(batchId: string, deltas: UndoFieldDelta[]): void {
    if (deltas.length === 0) return;
    this.redoStack.length = 0;

    const top = this.undoStack[this.undoStack.length - 1];
    const targetBatch: UndoBatch =
      top && top.batchId === batchId ? top : { batchId, deltas: new Map() };

    for (const delta of deltas) {
      const key = deltaKey(delta.elementId, delta.field);
      const existing = targetBatch.deltas.get(key);
      if (existing) {
        existing.nextValue = cloneValue(delta.nextValue);
      } else {
        targetBatch.deltas.set(key, {
          elementId: delta.elementId,
          kind: delta.kind,
          field: delta.field,
          prevExists: delta.prevExists,
          prevValue: cloneValue(delta.prevValue),
          nextValue: cloneValue(delta.nextValue),
        });
      }
    }

    if (targetBatch !== top) {
      this.undoStack.push(targetBatch);
      if (this.undoStack.length > MAX_UNDO_STACK) {
        this.undoStack.shift();
      }
    }
  }

  private commitLocalOps(
    ops: CRDTOp[],
    deltas: UndoFieldDelta[],
    batchId: string,
    recordUndo: boolean,
  ): CRDTOp[] {
    if (ops.length === 0) return [];
    for (const op of ops) {
      this.seenOpIds.add(op.opId);
      this.opLog.push(op);
      applyOpToMap(this.elements, op);
    }
    if (recordUndo) {
      this.recordUndoDeltas(batchId, deltas);
    }
    this.notify(ops, 'local');
    return ops;
  }

  private getLiveZKeys(excludeId?: string): string[] {
    const keys: string[] = [];
    for (const el of this.elements.values()) {
      if (el.deleted.value) continue;
      if (excludeId !== undefined && el.id === excludeId) continue;
      keys.push(el.zIndex.value);
    }
    return keys;
  }

  /**
   * Applies a single operation idempotently (safe for duplicate/out-of-order delivery).
   * Returns true if the operation was new and applied to internal state.
   */
  applyOp(op: CRDTOp): boolean {
    if (this.seenOpIds.has(op.opId)) {
      return false;
    }
    this.seenOpIds.add(op.opId);
    if (op.clientId !== this.clientId) {
      this.clock.receive(op.hlc);
    }
    const storedOp: CRDTOp = {
      ...op,
      hlc: cloneHLC(op.hlc),
      value: cloneValue(op.value),
    };
    this.opLog.push(storedOp);
    const won = applyOpToMap(this.elements, storedOp);
    this.notify([storedOp], op.clientId === this.clientId ? 'local' : 'remote');
    return won;
  }

  /**
   * Applies a batch of operations idempotently and notifies subscribers once.
   * Returns the number of operations that won a register update.
   */
  applyBatch(ops: readonly CRDTOp[]): number {
    if (ops.length === 0) return 0;
    let wonCount = 0;
    const appliedOps: CRDTOp[] = [];

    for (const op of ops) {
      if (this.seenOpIds.has(op.opId)) continue;
      this.seenOpIds.add(op.opId);
      if (op.clientId !== this.clientId) {
        this.clock.receive(op.hlc);
      }
      const storedOp: CRDTOp = {
        ...op,
        hlc: cloneHLC(op.hlc),
        value: cloneValue(op.value),
      };
      this.opLog.push(storedOp);
      if (applyOpToMap(this.elements, storedOp)) {
        wonCount += 1;
      }
      appliedOps.push(storedOp);
    }

    if (appliedOps.length > 0) {
      this.notify(appliedOps, 'remote');
    }
    return wonCount;
  }

  /**
   * Applies an external server-generated batch of creation ops (e.g. an AI
   * diagram committed atomically by the server) idempotently and records it as
   * a single undoable batch on this client's undo stack. Emits 'remote' so the
   * sync adapter does not re-broadcast ops the server already fanned out.
   */
  applyExternalUndoableBatch(ops: readonly CRDTOp[], batchId?: string): number {
    if (ops.length === 0) return 0;
    let wonCount = 0;
    const appliedOps: CRDTOp[] = [];

    for (const op of ops) {
      if (this.seenOpIds.has(op.opId)) continue;
      this.seenOpIds.add(op.opId);
      if (op.clientId !== this.clientId) {
        this.clock.receive(op.hlc);
      }
      const storedOp: CRDTOp = {
        ...op,
        hlc: cloneHLC(op.hlc),
        value: cloneValue(op.value),
      };
      this.opLog.push(storedOp);
      if (applyOpToMap(this.elements, storedOp)) {
        wonCount += 1;
      }
      appliedOps.push(storedOp);
    }

    const effectiveBatchId = batchId ?? ops[0]!.batchId;
    const recordedNewUndo = !this.recordedUndoBatchIds.has(effectiveBatchId);
    if (recordedNewUndo) {
      this.recordedUndoBatchIds.add(effectiveBatchId);
      const deltas = new Map<string, UndoFieldDelta>();
      for (const op of ops) {
        const key = deltaKey(op.elementId, op.field);
        if (op.field === FIELD_DELETED) {
          deltas.set(key, {
            elementId: op.elementId,
            kind: op.kind,
            field: op.field,
            prevExists: false,
            prevValue: true,
            nextValue: cloneValue(op.value),
          });
        } else {
          deltas.set(key, {
            elementId: op.elementId,
            kind: op.kind,
            field: op.field,
            prevExists: false,
            prevValue: undefined,
            nextValue: cloneValue(op.value),
          });
        }
      }
      this.undoStack.push({ batchId: effectiveBatchId, deltas });
      this.redoStack.length = 0;
    }

    if (appliedOps.length > 0 || recordedNewUndo) {
      this.notify(appliedOps, 'remote');
    }
    return wonCount;
  }

  createElement(input: CreateElementInput): CRDTOp[] {
    const batchId = this.nextBatchId(input.batchId);
    const recordUndo = input.recordUndo ?? true;
    const zIndex = input.zIndex ?? nextFrontKey(this.getLiveZKeys());
    const ops: CRDTOp[] = [];
    const deltas: UndoFieldDelta[] = [];

    const pushField = (field: string, value: unknown): void => {
      const before = this.captureFieldState(input.id, field);
      ops.push(this.makeOp(input.id, input.kind, field, value, batchId));
      deltas.push({
        elementId: input.id,
        kind: input.kind,
        field,
        prevExists: before.exists,
        prevValue: before.value,
        nextValue: value,
      });
    };

    pushField(FIELD_DELETED, false);
    pushField(FIELD_Z_INDEX, zIndex);

    if (input.props) {
      const propKeys = Object.keys(input.props).sort(compareCodeUnits);
      for (const key of propKeys) {
        if (!isSafePropKey(key)) continue;
        const val = input.props[key];
        if (val === undefined) continue;
        pushField(key, val);
      }
    }

    return this.commitLocalOps(ops, deltas, batchId, recordUndo);
  }

  updateElementProps(
    elementId: string,
    patch: Record<string, unknown>,
    options: MutationOptions = {},
  ): CRDTOp[] {
    const el = this.elements.get(elementId);
    if (!el) return [];

    const batchId = this.nextBatchId(options.batchId);
    const recordUndo = options.recordUndo ?? true;
    const kind = el.kind.value;
    const ops: CRDTOp[] = [];
    const deltas: UndoFieldDelta[] = [];

    const keys = Object.keys(patch).sort(compareCodeUnits);
    for (const key of keys) {
      if (!isSafePropKey(key)) continue;
      const nextVal = patch[key];
      const before = this.captureFieldState(elementId, key);
      ops.push(this.makeOp(elementId, kind, key, nextVal, batchId));
      deltas.push({
        elementId,
        kind,
        field: key,
        prevExists: before.exists,
        prevValue: before.value,
        nextValue: nextVal,
      });
    }

    return this.commitLocalOps(ops, deltas, batchId, recordUndo);
  }

  setElementZIndex(
    elementId: string,
    zIndex: string,
    options: MutationOptions = {},
  ): CRDTOp[] {
    const el = this.elements.get(elementId);
    if (!el) return [];

    const batchId = this.nextBatchId(options.batchId);
    const recordUndo = options.recordUndo ?? true;
    const before = this.captureFieldState(elementId, FIELD_Z_INDEX);
    const op = this.makeOp(elementId, el.kind.value, FIELD_Z_INDEX, zIndex, batchId);
    return this.commitLocalOps(
      [op],
      [
        {
          elementId,
          kind: el.kind.value,
          field: FIELD_Z_INDEX,
          prevExists: before.exists,
          prevValue: before.value,
          nextValue: zIndex,
        },
      ],
      batchId,
      recordUndo,
    );
  }

  bringToFront(elementId: string, options: MutationOptions = {}): CRDTOp[] {
    if (!this.elements.has(elementId)) return [];
    const nextKey = nextFrontKey(this.getLiveZKeys(elementId));
    return this.setElementZIndex(elementId, nextKey, options);
  }

  sendToBack(elementId: string, options: MutationOptions = {}): CRDTOp[] {
    if (!this.elements.has(elementId)) return [];
    const nextKey = nextBackKey(this.getLiveZKeys(elementId));
    return this.setElementZIndex(elementId, nextKey, options);
  }

  moveElementBetween(
    elementId: string,
    lowerElementId: string | null,
    upperElementId: string | null,
    options: MutationOptions = {},
  ): CRDTOp[] {
    if (!this.elements.has(elementId)) return [];
    const lowerKey = lowerElementId ? (this.elements.get(lowerElementId)?.zIndex.value ?? null) : null;
    const upperKey = upperElementId ? (this.elements.get(upperElementId)?.zIndex.value ?? null) : null;
    const nextKey = nextBetweenKey(lowerKey, upperKey);
    return this.setElementZIndex(elementId, nextKey, options);
  }

  deleteElements(elementIds: readonly string[], options: MutationOptions = {}): CRDTOp[] {
    const batchId = this.nextBatchId(options.batchId);
    const recordUndo = options.recordUndo ?? true;
    const ops: CRDTOp[] = [];
    const deltas: UndoFieldDelta[] = [];

    for (const id of elementIds) {
      const el = this.elements.get(id);
      if (!el || el.deleted.value) continue;
      const before = this.captureFieldState(id, FIELD_DELETED);
      ops.push(this.makeOp(id, el.kind.value, FIELD_DELETED, true, batchId));
      deltas.push({
        elementId: id,
        kind: el.kind.value,
        field: FIELD_DELETED,
        prevExists: before.exists,
        prevValue: before.value,
        nextValue: true,
      });
    }

    return this.commitLocalOps(ops, deltas, batchId, recordUndo);
  }

  canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  /**
   * Reverts only this user's latest local batch by emitting fresh HLC inverse ops.
   * Concurrent remote edits on untouched fields survive untouched.
   */
  undo(): CRDTOp[] {
    const batch = this.undoStack.pop();
    if (!batch) return [];

    const inverseBatchId = this.nextBatchId();
    const ops: CRDTOp[] = [];

    for (const delta of batch.deltas.values()) {
      const isCreationUndo = delta.field !== FIELD_DELETED && !delta.prevExists && delta.prevValue === undefined;
      if (isCreationUndo) {
        // Check if this batch also created the element (prevExists=false for $deleted).
        const deletedDelta = batch.deltas.get(deltaKey(delta.elementId, FIELD_DELETED));
        if (deletedDelta && !deletedDelta.prevExists && deletedDelta.prevValue === true) {
          continue;
        }
      }
      if (delta.field === FIELD_Z_INDEX && !delta.prevExists) {
        const deletedDelta = batch.deltas.get(deltaKey(delta.elementId, FIELD_DELETED));
        if (deletedDelta && !deletedDelta.prevExists && deletedDelta.prevValue === true) {
          continue;
        }
      }
      ops.push(this.makeOp(delta.elementId, delta.kind, delta.field, delta.prevValue, inverseBatchId));
    }

    for (const op of ops) {
      this.seenOpIds.add(op.opId);
      this.opLog.push(op);
      applyOpToMap(this.elements, op);
    }

    this.redoStack.push(batch);
    if (ops.length > 0) {
      this.notify(ops, 'undo');
    }
    return ops;
  }

  /**
   * Re-applies the latest undone local batch by emitting fresh HLC forward ops.
   */
  redo(): CRDTOp[] {
    const batch = this.redoStack.pop();
    if (!batch) return [];

    const redoBatchId = this.nextBatchId();
    const ops: CRDTOp[] = [];

    for (const delta of batch.deltas.values()) {
      ops.push(this.makeOp(delta.elementId, delta.kind, delta.field, delta.nextValue, redoBatchId));
    }

    for (const op of ops) {
      this.seenOpIds.add(op.opId);
      this.opLog.push(op);
      applyOpToMap(this.elements, op);
    }

    this.undoStack.push(batch);
    if (ops.length > 0) {
      this.notify(ops, 'redo');
    }
    return ops;
  }

  getElement(id: string): CRDTElement | undefined {
    const internal = this.elements.get(id);
    if (!internal) return undefined;
    return toPublicElement(internal);
  }

  getElements(options: { includeDeleted?: boolean } = {}): CRDTElement[] {
    const includeDeleted = options.includeDeleted ?? false;
    const list: InternalElement[] = [];
    for (const el of this.elements.values()) {
      if (!includeDeleted && el.deleted.value) continue;
      list.push(el);
    }
    return sortInternalElements(list).map(toPublicElement);
  }

  getSnapshot(): CRDTElement[] {
    return Array.from(this.elements.values())
      .sort((a, b) => compareCodeUnits(a.id, b.id))
      .map(toPublicElement);
  }

  loadSnapshot(
    elements: readonly CRDTElement[],
    options: { clearHistory?: boolean } = {},
  ): void {
    this.elements.clear();
    this.baseSnapshot.length = 0;

    for (const el of elements) {
      loadElementIntoMap(this.elements, el);
      this.baseSnapshot.push(toPublicElement(this.elements.get(el.id)!));
      this.clock.receive(el.deleted.hlc);
      this.clock.receive(el.zIndex.hlc);
      for (const key of Object.keys(el.props)) {
        const reg = el.props[key];
        if (reg) this.clock.receive(reg.hlc);
      }
    }

    if (options.clearHistory) {
      this.opLog.length = 0;
      this.seenOpIds.clear();
      this.undoStack.length = 0;
      this.redoStack.length = 0;
    }

    this.notify([], 'snapshot');
  }

  getBoardHash(): string {
    return computeBoardHash(this.getElements({ includeDeleted: true }));
  }

  getOpLog(): readonly CRDTOp[] {
    return this.opLog;
  }

  getOpCount(): number {
    return this.opLog.length;
  }

  getClock() {
    return this.clock.current();
  }

  /**
   * Read-only Time-Travel projection at `0 <= opIndex <= opLog.length`.
   * Leaves live store state, HLC, undo/redo stacks, and subscribers untouched.
   */
  projectAt(opIndex: number): ProjectedBoardState {
    return projectOpsAt(this.opLog, opIndex, this.baseSnapshot);
  }
}
