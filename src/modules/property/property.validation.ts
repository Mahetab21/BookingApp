import { z } from 'zod';

const id = z.string().uuid();
const propertyParams = z.object({ propertyId: id });
const assignmentParams = propertyParams.extend({ userId: id });

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:mm, for example 14:00.');
const timezone = z.string().trim().min(1).max(100).refine(value => {
  try {
    new Intl.DateTimeFormat('en', { timeZone: value });
    return !/^[+-]/.test(value);
  } catch {
    return false;
  }
}, 'Use a timezone such as Africa/Cairo.');

const hotelFields = z.object({
  slug: z.string().trim().toLowerCase().max(100).regex(/^[a-z0-9]+(-[a-z0-9]+)*$/),
  name: z.string().trim().min(1).max(150),
  city: z.string().trim().min(1).max(100),
  address: z.string().trim().min(1).max(300),
  timezone,
  checkInTime: time,
  checkOutTime: time
}).strict();

const updateProperty = hotelFields.extend({ published: z.boolean() }).partial()
  .refine(data => Object.keys(data).length > 0, 'Send at least one property field.');
const assignStaff = z.object({ role: z.enum(['manager', 'receptionist', 'housekeeper']) }).strict();
const cityFilter = z.object({ city: hotelFields.shape.city.optional() });

export { propertyParams, assignmentParams, hotelFields as createProperty, updateProperty, assignStaff, cityFilter };

export type CreateProperty = z.infer<typeof hotelFields>;
export type UpdateProperty = z.infer<typeof updateProperty>;
export type StaffAssignmentInput = z.infer<typeof assignStaff>;
export type CityFilter = z.infer<typeof cityFilter>;
