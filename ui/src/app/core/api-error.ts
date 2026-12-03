import { HttpErrorResponse } from '@angular/common/http';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly fields: Record<string, string> = {},
  ) {
    super(message);
    this.name = 'ApiError';
  }

  get isConflict(): boolean {
    return this.status === 409 && this.code === 'CONFLICT';
  }
}

interface ErrorBody {
  code?: unknown;
  message?: unknown;
  details?: { fields?: unknown };
}

export function toApiError(err: HttpErrorResponse): ApiError {
  if (err.status === 0) {
    return new ApiError(0, 'NETWORK', 'Cannot reach the server. Check your connection and try again.');
  }
  const body = (typeof err.error === 'object' && err.error !== null ? err.error : {}) as ErrorBody;
  const code = typeof body.code === 'string' ? body.code : 'ERROR';
  const message = typeof body.message === 'string' ? body.message : `Request failed (${err.status}).`;
  const fields: Record<string, string> = {};
  const rawFields = body.details?.fields;
  if (typeof rawFields === 'object' && rawFields !== null) {
    for (const [key, value] of Object.entries(rawFields)) {
      if (typeof value === 'string') fields[key] = value;
    }
  }
  return new ApiError(err.status, code, message, fields);
}

export function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : 'Something went wrong.';
}
