import type { Response, NextFunction } from 'express';
import type { ApiRequest } from '../../types/http';
import { isDatabaseError } from '../../DB/isDatabaseError';
import type { CreateRoom, UpdateRoom, CreateRoomType, UpdateRoomType } from './room.validation';
import * as types from '../../DB/repositories/roomType.repository';
import * as rooms from '../../DB/repositories/room.repository';

async function createType(req: ApiRequest<CreateRoomType>, res: Response) {
  const roomType = await types.create(req.params.propertyId, req.body);
  res.status(201).json({ roomType });
}

async function listTypes(req: ApiRequest, res: Response) {
  res.json({ roomTypes: await types.list(req.params.propertyId) });
}

async function updateType(req: ApiRequest<UpdateRoomType>, res: Response) {
  const roomType = await types.update(req.params.propertyId, req.params.typeId, req.body);
  if (!roomType) return res.status(404).json({ message: 'Room type not found.' });
  res.json({ roomType });
}

async function createRoom(req: ApiRequest<CreateRoom>, res: Response) {
  const room = await rooms.create(req.params.propertyId, req.body);
  if (!room) return res.status(404).json({ message: 'Hotel not found.' });
  res.status(201).json({ room });
}

async function listRooms(req: ApiRequest, res: Response) {
  res.json({ rooms: await rooms.list(req.params.propertyId) });
}

async function updateRoom(req: ApiRequest<UpdateRoom>, res: Response) {
  const room = await rooms.update(req.params.propertyId, req.params.roomId, req.body);
  if (!room) return res.status(404).json({ message: 'Room not found.' });
  res.json({ room });
}

function roomError(error: unknown, req: ApiRequest, res: Response, next: NextFunction) {
  if (!isDatabaseError(error)) return next(error);
  if (error.code === '23505') return res.status(409).json({ message: 'Room number already in use at this hotel.' });
  if (error.code === '23503') return res.status(404).json({ message: 'Hotel or room type not found at this hotel.' });
  if (error.constraint === 'rooms_sell_dates') return res.status(400).json({ message: 'sellUntil must be on or after sellFrom.' });
  next(error);
}

export { createType, listTypes, updateType, createRoom, listRooms, updateRoom, roomError };
