import { Router } from 'express';
import { z } from 'zod';
import { Authentication } from '../../middleware/Authentication';
import { frontDesk, hotelStaff } from '../../middleware/authorization';
import { Validation } from '../../middleware/validation';
import { propertyParams } from '../property/property.validation';
import { bookingParams } from '../booking/booking.validation';
import * as service from './payment.service';

const router = Router();
const id = Validation(bookingParams, 'params');
const guest = '/me/bookings/:bookingId';
const desk = '/staff/properties/:propertyId';
const staffBooking = desk + '/bookings/:bookingId';
const access = [Authentication, id, hotelStaff, frontDesk];
router.post(guest + '/checkout-session', Authentication, id, service.checkoutSession);
router.get(guest + '/payments', Authentication, id, service.payments);
router.get(guest + '/receipt', Authentication, id, service.receipt);
router.post(staffBooking + '/cash-payment', access, service.cash);
router.get(staffBooking + '/receipt', access, service.receipt);
router.post(desk + '/refunds/:refundId/confirm-cash', Authentication,
  Validation(propertyParams.extend({ refundId: z.string().uuid().toLowerCase() }), 'params'), hotelStaff, frontDesk, service.confirmCash);
router.get('/payments/return', (_req, res) => res.type('text').send('Return to your booking to check the payment status and receipt.'));
export = router;
