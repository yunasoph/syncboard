import type { BoardDoc, BoardRole } from '../db/types.js';
import type { AccessTokenPayload } from './jwt.js';

export function resolveBoardRole(
  board: BoardDoc,
  user: AccessTokenPayload | null,
): BoardRole | null {
  if (user) {
    if (board.ownerId === user.sub) return 'OWNER';
    const member = board.members.find((m) => m.userId === user.sub);
    if (member) return member.role;
  }
  if (board.visibility === 'PUBLIC_EDIT') return 'EDITOR';
  if (board.visibility === 'PUBLIC_VIEW') return 'VIEWER';
  return null;
}

export function canEditBoard(role: BoardRole | null): boolean {
  return role === 'OWNER' || role === 'EDITOR';
}

export function isBoardOwner(role: BoardRole | null): boolean {
  return role === 'OWNER';
}
