import { z } from 'zod';
import { propertyParams } from '../property/property.validation';

const uuid = z.string().uuid();
const roomParams = propertyParams.extend({ roomId: uuid });
const typeParams = propertyParams.extend({ typeId: uuid });
const integer = z.number().int().max(2147483647);
const day = z.string().date().refine(value => !value.startsWith('0000'), 'Use a valid year.');
const fields = z.object({
  name: z.string().trim().min(1).max(150),
  description: z.string().trim().max(2000),
  capacity: integer.positive(),
  basePriceMinor: integer.nonnegative(),
  amenities: z.array(z.string().trim().min(1).max(100)).max(100),
  imageUrl: z.string().url().max(2048).nullable(),
  active: z.boolean()
}).strict();
const createType = fields.partial({ description: true, amenities: true, imageUrl: true, active: true });
const hasChanges = (data: object) => Object.keys(data).length > 0;
const updateType = fields.partial().refine(hasChanges, 'Send at least one room type field.');

const roomFields = z.object({
  number: z.union([z.string().trim().min(1).max(30), integer.nonnegative().transform(String)]),
  roomTypeId: uuid,
  housekeepingStatus: z.enum(['clean', 'dirty']),
  sellFrom: day,
  sellUntil: day.nullable(),
  active: z.boolean()
}).strict();
const createRoom = roomFields.partial({ housekeepingStatus: true, sellFrom: true, sellUntil: true, active: true });
const updateRoom = roomFields.partial().refine(hasChanges, 'Send at least one room field.');

export { day, integer, propertyParams, typeParams, roomParams, createType, updateType, createRoom, updateRoom };

export type CreateRoom = z.infer<typeof createRoom>;
export type UpdateRoom = z.infer<typeof updateRoom>;
export type CreateRoomType = z.infer<typeof createType>;
export type UpdateRoomType = z.infer<typeof updateType>;
