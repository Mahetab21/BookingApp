import { Router } from 'express';
import { frontDesk, hotelManager } from '../../middleware/authorization';
import { Validation } from '../../middleware/validation';
import { reportRange, auditFilters } from './report.validation';
import * as service from './report.service';

const router = Router({ mergeParams: true });
router.get('/reports/occupancy', frontDesk, Validation(reportRange, 'query'), service.occupancy);
router.get('/reports/revenue', hotelManager, Validation(reportRange, 'query'), service.revenue);
router.get('/audit-events', hotelManager, Validation(auditFilters, 'query'), service.auditEvents);
export = router;
