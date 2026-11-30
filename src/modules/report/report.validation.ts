import { z } from 'zod';
import { day } from '../room/room.validation';

export const reportRange = z.object({ from: day, to: day }).strict()
  .refine(range => range.from < range.to, 'to must be after from.');

export const auditFilters = z.object({
  from: day.optional(),
  to: day.optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).max(2147483647).default(0)
}).strict().refine(range => !range.from || !range.to || range.from < range.to, 'to must be after from.');

export type ReportRange = z.infer<typeof reportRange>;
export type AuditFilters = z.infer<typeof auditFilters>;
