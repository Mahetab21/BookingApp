import type { Request } from 'express';
import type { UserProfile } from '../DB/repositories/user.repository';
import type { StaffAssignmentInput } from '../modules/property/property.validation';

declare global {
  namespace Express {
    interface Request {
      user?: UserProfile;
      hotelRole?: StaffAssignmentInput['role'];
      idempotencyKey?: string;
    }
  }
}

// Route schemas validate and normalize these values before the corresponding handler runs.
export type ApiRequest<Body = unknown, Query = unknown, Params = Record<string, string>> =
  Request<Params, unknown, Body, Query>;
