import { text } from 'node:stream/consumers';
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { CommandBus } from '@nestjs/cqrs';
import { AppModule } from '@/app.module';
import { ResetPasswordCommand } from '@/users/commands/impl/reset-password.command';
import { passwordSchema } from '@/users/schemas/password.schema';

const email = process.argv[2];
if (!email || process.stdin.isTTY)
  throw new Error('Supply a User email and pipe the new password through stdin');
const password = passwordSchema.parse((await text(process.stdin)).replace(/\r?\n$/, ''));
const app = await NestFactory.createApplicationContext(AppModule.forRole('admin'), {
  logger: ['warn', 'error'],
});
try {
  await app
    .get(CommandBus)
    .execute(new ResetPasswordCommand({ kind: 'operator', email, password }));
} finally {
  await app.close();
}
