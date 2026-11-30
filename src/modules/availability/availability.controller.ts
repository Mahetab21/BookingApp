import { Router, type Response, type NextFunction } from 'express';
import type { ApiRequest } from '../../types/http';
import { Validation } from '../../middleware/validation';
import { hotelManager } from '../../middleware/authorization';
import { typeParams } from '../room/room.validation';
import * as schema from './availability.validation';
import * as service from './availability.service';
import { Authentication } from '../../middleware/Authentication';
import { authorizeChangeQuote, bookingError } from '../booking/booking.service';

const publicRouter = Router();
publicRouter.get('/availability', Validation(schema.search, 'query'), service.search);
// An ordinary quote is public. Only an authorized guest or employee can
// exclude the original booking's allocation when requesting replacement dates.
publicRouter.post('/quotes', Validation(schema.quote),
  (req: ApiRequest<schema.QuoteInput>, res: Response, next: NextFunction) =>
    req.body.bookingId ? next() : service.quote(req, res),
  Authentication, authorizeChangeQuote, service.quote);
publicRouter.use(bookingError);

// Mounted inside the authenticated, property-scoped room router.
const ratesRouter = Router({ mergeParams: true });
ratesRouter.get('/', Validation(typeParams, 'params'), Validation(schema.rateRange, 'query'), service.listRates);
ratesRouter.put('/:date', hotelManager, Validation(schema.rateParams, 'params'), Validation(schema.rate), service.setRate);
ratesRouter.delete('/:date', hotelManager, Validation(schema.rateParams, 'params'), service.removeRate);

export { publicRouter, ratesRouter };
