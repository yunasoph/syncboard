import type { CRDTElement, ElementKind } from '@syncboard/crdt';

export type WebWorkspaceMarker = {
  element: CRDTElement;
  kind: ElementKind;
};
