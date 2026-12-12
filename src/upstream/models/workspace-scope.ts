import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { and, eq, isNull, or, type SQL } from 'drizzle-orm';
import { providerAccounts, providers, upstreamModels } from '@/db/schemas';
import type { Workspace } from '@/auth/models/workspace';

export function providerVisibleTo(userId: string): SQL | undefined {
  return or(isNull(providers.userId), eq(providers.userId, userId));
}

export function upstreamModelVisibleTo(userId: string): SQL | undefined {
  return or(isNull(upstreamModels.userId), eq(upstreamModels.userId, userId));
}

export function providerAccountOwnedBy(providerAccountId: string, userId: string): SQL | undefined {
  return and(eq(providerAccounts.id, providerAccountId), eq(providerAccounts.userId, userId));
}

export function ownerOfNewEntry({ owner }: Workspace): string | null {
  return owner.role === 'maintainer' ? null : owner.id;
}

export function assertMayChange(
  ownerId: string | null,
  { owner, actor }: Workspace,
  entry: 'Provider' | 'Upstream Model',
): void {
  if (ownerId !== null && ownerId !== owner.id) {
    throw new NotFoundException(`${entry} not found`);
  }
  if (ownerId === null && actor.role !== 'maintainer') {
    throw new ForbiddenException(`Only a Maintainer can change a global ${entry}`);
  }
}
