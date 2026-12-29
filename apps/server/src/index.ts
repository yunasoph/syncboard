import type { CRDTOp } from '@syncboard/crdt';

export type ServerSyncMarker = {
  op: CRDTOp;
};
