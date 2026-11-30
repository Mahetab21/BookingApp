import type { RequestHandler } from 'express';
import type { ZodTypeAny } from 'zod';

function Validation(schema: ZodTypeAny, source: 'body' | 'params' | 'query' = 'body'): RequestHandler<Record<string, string>, unknown, unknown, unknown> {
  return (req, res, next) => {
    const result = schema.safeParse(req[source] ?? {});
    if (!result.success) {
      return res.status(400).json({ message: result.error.issues[0].message });
    }
    Object.defineProperty(req, source, { value: result.data, writable: true, configurable: true, enumerable: true });
    next();
  };
}

export { Validation };
