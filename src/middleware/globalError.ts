import type { Response, NextFunction } from 'express';
import type { ApiRequest } from '../types/http';
import { ApiError } from '../utils/apiError';
function globalError(err: unknown, req: ApiRequest, res: Response, next: NextFunction) {
  if (res.headersSent) return next(err);
  if (err instanceof ApiError) return res.status(err.status).json({ code: err.code, message: err.message });
  if (err instanceof Error && 'type' in err) {
    if (err.type === 'entity.parse.failed') return res.status(400).json({ message: 'Invalid JSON.' });
    if (err.type === 'entity.too.large') return res.status(413).json({ message: 'Request too large.' });
  }
  console.error('Request failed:', err instanceof Error ? ('code' in err ? err.code : err.name) : 'Unknown error');
  res.status(500).json({ message: 'Something went wrong.' });
}

export = globalError;
