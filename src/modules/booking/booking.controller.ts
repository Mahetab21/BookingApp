import { Router } from 'express';
import { Authentication } from '../../middleware/Authentication';
import { hotelStaff, frontDesk } from '../../middleware/authorization';
import { checkIn, checkOut, noShow } from '../operations/operations.service';
import { Validation } from '../../middleware/validation';
import { propertyParams } from '../property/property.validation';
import { rateRange } from '../availability/availability.validation';
import * as schema from './booking.validation';
import * as service from './booking.service';

const router = Router();
const id = Validation(schema.bookingParams, 'params');
router.post('/bookings', Authentication, schema.requireKey, Validation(schema.create), service.createBooking);
router.get('/me/bookings', Authentication, service.list);
router.get('/me/bookings/:bookingId', Authentication, id, service.detail);
router.post('/me/bookings/:bookingId/reschedule', Authentication, id, schema.requireKey,
  Validation(schema.change), service.reschedule);
router.post('/me/bookings/:bookingId/cancel', Authentication, id, Validation(schema.cancel), service.cancel);

const staff = Router({ mergeParams: true });
const deskAccess = [Authentication, Validation(propertyParams, 'params'), hotelStaff, frontDesk];
staff.post('/', schema.requireKey, Validation(schema.createStaff), service.createBooking);
staff.get('/', Validation(schema.filters, 'query'), service.list);
staff.get('/:bookingId', id, service.detail);
staff.post('/:bookingId/reschedule', id, schema.requireKey, Validation(schema.change), service.reschedule);
staff.post('/:bookingId/cancel', id, Validation(schema.cancelStaff), service.cancel);
staff.post('/:bookingId/check-in', id, checkIn);
staff.post('/:bookingId/check-out', id, checkOut);
staff.post('/:bookingId/no-show', id, noShow);
router.use('/staff/properties/:propertyId/bookings', deskAccess, staff);
router.get('/staff/properties/:propertyId/calendar', deskAccess, Validation(rateRange, 'query'), service.calendar);
router.use(service.bookingError);
export = router;
