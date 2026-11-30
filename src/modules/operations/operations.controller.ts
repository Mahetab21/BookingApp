import { Router } from 'express';
import { frontDesk, hotelManager, housekeepingStaff } from '../../middleware/authorization';
import { Validation } from '../../middleware/validation';
import * as service from './operations.service';
import * as schema from './operations.validation';

const router = Router({ mergeParams: true });
router.get('/today', frontDesk, service.today);
router.get('/housekeeping', service.listTasks);
router.post('/housekeeping/:taskId/complete', housekeepingStaff, Validation(schema.taskParams, 'params'), service.completeTask);
router.get('/maintenance', service.listMaintenance);
router.post('/maintenance', hotelManager, Validation(schema.maintenance), service.blockRoom);
router.delete('/maintenance/:blockId', hotelManager, Validation(schema.blockParams, 'params'), service.releaseBlock);

export = router;
