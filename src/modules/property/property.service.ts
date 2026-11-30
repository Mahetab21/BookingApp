import type { Response } from 'express';
import type { ApiRequest } from '../../types/http';
import { isDatabaseError } from '../../DB/isDatabaseError';
import type { CreateProperty, UpdateProperty, StaffAssignmentInput, CityFilter } from './property.validation';
import * as properties from '../../DB/repositories/property.repository';
import * as assignments from '../../DB/repositories/staffAssignment.repository';

async function create(req: ApiRequest<CreateProperty>, res: Response) {
  const property = await properties.create(req.body);
  if (!property) return res.status(409).json({ message: 'Hotel slug already in use.' });
  res.status(201).json({ property });
}

async function assignStaff(req: ApiRequest<StaffAssignmentInput>, res: Response) {
  const { propertyId, userId } = req.params;
  try {
    const assignment = await assignments.assign(propertyId, userId, req.body.role);
    res.json({ assignment });
  } catch (error) {
    if (isDatabaseError(error) && error.code === '23503') return res.status(404).json({ message: 'Hotel or user not found.' });
    throw error;
  }
}

async function removeStaff(req: ApiRequest, res: Response) {
  await assignments.remove(req.params.propertyId, req.params.userId);
  res.sendStatus(204);
}

async function listStaff(req: ApiRequest, res: Response) {
  const staff = await assignments.listForCoworker(req.params.propertyId, req.user!.id);
  if (!staff.length) return res.status(403).json({ message: 'Hotel staff access required.' });
  res.json({ staff });
}

async function myHotels(req: ApiRequest, res: Response) {
  res.json({ properties: await properties.listForEmployee(req.user!.id) });
}

async function update(req: ApiRequest<UpdateProperty>, res: Response) {
  try {
    const property = await properties.updateAsManager(req.params.propertyId, req.user!.id, req.body);
    if (!property) return res.status(403).json({ message: 'Hotel manager access required.' });
    res.json({ property });
  } catch (error) {
    if (isDatabaseError(error) && error.code === '23505') return res.status(409).json({ message: 'Hotel slug already in use.' });
    throw error;
  }
}

async function listPublished(req: ApiRequest<unknown, CityFilter>, res: Response) {
  res.json({ properties: await properties.listPublished(req.query.city) });
}

async function details(req: ApiRequest, res: Response) {
  const property = await properties.findPublished(req.params.propertyId);
  if (!property) return res.status(404).json({ message: 'Hotel not found.' });
  res.json({ property });
}

export { create, assignStaff, removeStaff, listStaff, myHotels, update, listPublished, details };
