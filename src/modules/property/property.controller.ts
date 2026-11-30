import { Router } from 'express';
import * as propertyService from './property.service';
import * as schema from './property.validation';
import { Validation } from '../../middleware/validation';
import { Authentication } from '../../middleware/Authentication';
import { requireGroupAdmin } from '../../middleware/authorization';

const propertyRouter = Router();
const propertyId = Validation(schema.propertyParams, 'params');
const assignmentIds = Validation(schema.assignmentParams, 'params');

propertyRouter.post('/admin/properties', Authentication, requireGroupAdmin,
  Validation(schema.createProperty), propertyService.create);
propertyRouter.put('/admin/properties/:propertyId/staff/:userId', Authentication, requireGroupAdmin,
  assignmentIds, Validation(schema.assignStaff), propertyService.assignStaff);
propertyRouter.delete('/admin/properties/:propertyId/staff/:userId', Authentication, requireGroupAdmin,
  assignmentIds, propertyService.removeStaff);

propertyRouter.get('/staff/properties', Authentication, propertyService.myHotels);
propertyRouter.get('/staff/properties/:propertyId/staff', Authentication, propertyId, propertyService.listStaff);
propertyRouter.patch('/staff/properties/:propertyId', Authentication, propertyId,
  Validation(schema.updateProperty), propertyService.update);

propertyRouter.get('/properties', Validation(schema.cityFilter, 'query'), propertyService.listPublished);
propertyRouter.get('/properties/:propertyId', propertyId, propertyService.details);

export = propertyRouter;
