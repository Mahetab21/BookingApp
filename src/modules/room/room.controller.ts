import { Router } from 'express';
import * as service from './room.service';
import * as schema from './room.validation';
import { Authentication } from '../../middleware/Authentication';
import { hotelStaff, hotelManager } from '../../middleware/authorization';
import { Validation } from '../../middleware/validation';
import { ratesRouter } from '../availability/availability.controller';
import operationsRouter from '../operations/operations.controller';
import reportRouter from '../report/report.controller';

const router = Router({ mergeParams: true });
router.use(Authentication, Validation(schema.propertyParams, 'params'), hotelStaff);
router.use('/room-types/:typeId/rates', ratesRouter);

router.get('/room-types', service.listTypes);
router.post('/room-types', hotelManager, Validation(schema.createType), service.createType);
router.patch('/room-types/:typeId', hotelManager, Validation(schema.typeParams, 'params'),
  Validation(schema.updateType), service.updateType);

router.get('/rooms', service.listRooms);
router.post('/rooms', hotelManager, Validation(schema.createRoom), service.createRoom);
router.patch('/rooms/:roomId', hotelManager, Validation(schema.roomParams, 'params'),
  Validation(schema.updateRoom), service.updateRoom);

router.use(operationsRouter);
router.use(reportRouter);
router.use(service.roomError);
export = router;
