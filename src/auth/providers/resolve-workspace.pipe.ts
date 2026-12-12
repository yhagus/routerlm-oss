import {
  ForbiddenException,
  Injectable,
  NotFoundException,
  type PipeTransform,
} from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import type { Database } from '@/db/schemas/relations';
import { users } from '@/db/schemas';
import type { Workspace, WorkspaceRequest } from '@/auth/models/workspace';
import { type User, userColumns } from '@/users/models/user';

const userIdSchema = z.uuid();

@Injectable()
export class ResolveWorkspacePipe implements PipeTransform<WorkspaceRequest, Promise<Workspace>> {
  constructor(@InjectDrizzle() private readonly db: Database) {}

  async transform({ actor, targetUserId }: WorkspaceRequest): Promise<Workspace> {
    if (targetUserId === undefined) {
      return { owner: actor, actor };
    }
    if (actor.role !== 'maintainer') {
      throw new ForbiddenException("Only a Maintainer can open another User's workspace");
    }
    return { owner: await this.userWithId(targetUserId), actor };
  }

  private async userWithId(userId: string): Promise<User> {
    if (!userIdSchema.safeParse(userId).success) {
      throw new NotFoundException('User not found');
    }
    const [user] = await this.db.select(userColumns).from(users).where(eq(users.id, userId));
    if (!user) {
      throw new NotFoundException('User not found');
    }
    return user;
  }
}
