import type { ErrorRequestHandler, RequestHandler } from 'express';
import type { Logger } from 'pino';
import { HttpError } from '../errors.js';

export const notFoundHandler: RequestHandler = (_req, res) => {
  res.status(404).json({ code: 'NOT_FOUND', message: 'Endpoint not found' });
};

export function errorHandler(logger: Logger): ErrorRequestHandler {
  return (err, req, res, _next) => {
    if (err instanceof HttpError) {
      res.status(err.status).json({ code: err.code, message: err.message, details: err.details });
      return;
    }
    // Malformed JSON bodies and oversized payloads from body-parser.
    const status = (err as { status?: number }).status;
    if (status === 400 || status === 413) {
      res.status(status).json({
        code: 'VALIDATION',
        message: status === 413 ? 'Request body too large' : 'Malformed request body',
      });
      return;
    }
    logger.error({ err, path: req.path }, 'Unhandled error');
    res.status(500).json({ code: 'INTERNAL', message: 'Unexpected server error' });
  };
}
