import type { Response } from 'express';
import type { ApiRequest } from '../../types/http';
import * as reports from '../../DB/repositories/report.repository';
import type { ReportRange, AuditFilters } from './report.validation';

export async function occupancy(req: ApiRequest<unknown, ReportRange>, res: Response) {
  res.json(await reports.occupancy(req.params.propertyId, req.query));
}

export async function revenue(req: ApiRequest<unknown, ReportRange>, res: Response) {
  res.json(await reports.revenue(req.params.propertyId, req.query));
}

export async function auditEvents(req: ApiRequest<unknown, AuditFilters>, res: Response) {
  res.json({ events: await reports.auditEvents(req.params.propertyId, req.query) });
}
