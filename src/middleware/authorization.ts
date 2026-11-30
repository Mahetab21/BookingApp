import type { Response, NextFunction } from 'express';
import type { ApiRequest } from '../types/http';
import * as assignments from '../DB/repositories/staffAssignment.repository';

function requireGroupAdmin(req: ApiRequest, res: Response, next: NextFunction) {
  if (!req.user!.isGroupAdmin) return res.status(403).json({ message: 'Group admin access required.' });
  next();
}

async function hotelStaff(req: ApiRequest, res: Response, next: NextFunction) {
  req.hotelRole = await assignments.getRole(req.params.propertyId, req.user!.id);
  if (!req.hotelRole) return res.status(403).json({ message: 'Hotel staff access required.' });
  next();
}

function hotelManager(req: ApiRequest, res: Response, next: NextFunction) {
  if (req.hotelRole !== 'manager') return res.status(403).json({ message: 'Hotel manager access required.' });
  next();
}

function frontDesk(req: ApiRequest, res: Response, next: NextFunction) {
  if (req.hotelRole !== 'manager' && req.hotelRole !== 'receptionist') return res.status(403).json({ message: 'Front-desk access required.' });
  next();
}

function housekeepingStaff(req: ApiRequest, res: Response, next: NextFunction) {
  if (req.hotelRole !== 'manager' && req.hotelRole !== 'housekeeper') return res.status(403).json({ message: 'Housekeeping access required.' });
  next();
}

export { requireGroupAdmin, hotelStaff, hotelManager, frontDesk, housekeepingStaff };
