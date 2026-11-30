import type { Response } from 'express';
import type { ApiRequest } from '../../types/http';
import type { QuoteInput, AvailabilitySearch, RateInput, RateRange, RateParams } from './availability.validation';
import * as inventory from '../../DB/repositories/availability.repository';
import { signQuote } from '../../utils/quoteToken';

async function search(req: ApiRequest<unknown, AvailabilitySearch>, res: Response) {
  res.json({ roomTypes: await inventory.search(req.query) });
}

async function quote(req: ApiRequest<QuoteInput>, res: Response) {
  const nights = await inventory.quoteNights(req.body);
  if (!nights.length) {
    return res.status(409).json({ code: 'SOLD_OUT', message: 'No room is available for the whole stay.' });
  }
  const totalMinor = nights.reduce((total, night) => total + night.priceMinor, 0);
  res.json({ ...req.body, currency: 'EGP', nights, totalMinor, ...signQuote(req.body, nights, totalMinor) });
}

function typeNotFound(res: Response) {
  return res.status(404).json({ message: 'Room type not found at this hotel.' });
}

async function listRates(req: ApiRequest<unknown, RateRange>, res: Response) {
  const { propertyId, typeId } = req.params;
  const rates = await inventory.listRates(propertyId, typeId, req.query);
  if (!rates.length) return typeNotFound(res);
  res.json({ rates });
}

async function setRate(req: ApiRequest<RateInput, unknown, RateParams>, res: Response) {
  const rate = await inventory.setRate(req.params, req.body.priceMinor);
  if (!rate) return typeNotFound(res);
  res.json({ rate });
}

async function removeRate(req: ApiRequest<unknown, unknown, RateParams>, res: Response) {
  if (!await inventory.removeRate(req.params)) return typeNotFound(res);
  res.sendStatus(204);
}

export { search, quote, listRates, setRate, removeRate };
