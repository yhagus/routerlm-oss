import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { z } from 'zod';
import type { Workspace } from './workspace';

export const USER_FILTER_HEADER = 'x-workspace-users';

export interface WorkspaceSelection {
  ids: string[] | 'all';
  deleted: boolean;
  unknown: boolean;
}

export function selectedWorkspaces(
  { actor, owner }: Workspace,
  filter?: string,
): WorkspaceSelection {
  if (filter === undefined) return { ids: [owner.id], deleted: false, unknown: false };
  if (actor.role !== 'maintainer' || owner.id !== actor.id) {
    throw new ForbiddenException('Only Maintainers on the main dashboard can filter Users');
  }
  if (filter === 'all') return { ids: 'all', deleted: true, unknown: true };
  const values = new Set(filter.split(','));
  const deleted = values.delete('deleted');
  const unknown = values.delete('unknown');
  values.delete('none');
  const ids = z.array(z.uuid()).safeParse([...values]);
  if (!ids.success) throw new BadRequestException('Invalid User filter');
  return { ids: ids.data, deleted, unknown };
}
