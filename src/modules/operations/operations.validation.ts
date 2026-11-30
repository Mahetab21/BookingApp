import { z } from 'zod';
import { propertyParams } from '../property/property.validation';
import { day } from '../room/room.validation';

const id = z.string().uuid();
export const taskParams = propertyParams.extend({ taskId: id });
export const blockParams = propertyParams.extend({ blockId: id });
export const maintenance = z.object({
  roomId: id, startDate: day, endDate: day, reason: z.string().trim().min(1).max(500)
}).strict().refine(block => block.endDate > block.startDate, 'endDate must be after startDate.');

export type MaintenanceInput = z.infer<typeof maintenance>;
