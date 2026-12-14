import {
  type CallHandler,
  type ExecutionContext,
  type NestInterceptor,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-node';
import { MAX_LOGO_BYTES } from '@/users/schemas/profile.schema';

interface LogoUpload {
  file?: { buffer: Buffer; mimetype: string };
  body: Record<string, unknown>;
}

class AttachLogo implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler) {
    const { file, body } = context.switchToHttp().getRequest<LogoUpload>();
    if (file) {
      body.brandLogo = 'data:' + file.mimetype + ';base64,' + file.buffer.toString('base64');
      if (body.cancelInvitation === 'true' || body.cancelInvitation === 'false')
        body.cancelInvitation = body.cancelInvitation === 'true';
    }
    return next.handle();
  }
}

export const BrandLogoUpload = () =>
  UseInterceptors(
    FileInterceptor('brandLogo', {
      limits: { files: 1, fields: 10, fileSize: MAX_LOGO_BYTES, fieldSize: 8192 },
    }),
    AttachLogo,
  );
