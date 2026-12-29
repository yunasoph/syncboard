import { computeBoardHash, type CRDTElement } from '@syncboard/crdt';

export function benchmarkHashPlaceholder(elements: readonly CRDTElement[]): string {
  return computeBoardHash(elements);
}
