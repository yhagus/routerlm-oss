import { z } from 'zod';

export const MAX_LOGO_BYTES = 2 * 1024 * 1024;
function validLogo(value: string) {
  const match = /^data:image\/(png|jpeg|webp);base64,([a-zA-Z0-9+/]+={0,2})$/.exec(value);
  if (!match) return false;
  const data = Buffer.from(match[2], 'base64');
  if (data.length > MAX_LOGO_BYTES || data.toString('base64') !== match[2]) return false;
  switch (match[1]) {
    case 'png':
      return (
        data.subarray(0, 8).toString('hex') === '89504e470d0a1a0a' &&
        data.toString('ascii', 12, 16) === 'IHDR'
      );
    case 'jpeg':
      return (
        data.subarray(0, 3).toString('hex') === 'ffd8ff' &&
        data.subarray(-2).toString('hex') === 'ffd9'
      );
    case 'webp':
      return data.toString('ascii', 0, 4) === 'RIFF' && data.toString('ascii', 8, 15) === 'WEBPVP8';
    default:
      return false;
  }
}
export const companySchema = z.object({
  brandName: z.string().trim().min(1).max(254),
  brandLogo: z
    .string()
    .max(4 * Math.ceil(MAX_LOGO_BYTES / 3) + 32)
    .refine(validLogo, 'Expected a PNG, JPEG or WebP up to 2 MB')
    .nullish(),
});
export const profileSchema = companySchema.extend({ language: z.enum(['en', 'id']).optional() });
export type CompanyInput = z.infer<typeof companySchema>;
export type ProfileInput = z.infer<typeof profileSchema>;
