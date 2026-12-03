export class HttpError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'HttpError';
  }
}

export const badRequest = (message: string, fields?: Record<string, string>) =>
  new HttpError(400, 'VALIDATION', message, fields ? { fields } : undefined);
export const unauthenticated = (message = 'Authentication required') =>
  new HttpError(401, 'UNAUTHENTICATED', message);
export const invalidCredentials = () =>
  new HttpError(401, 'INVALID_CREDENTIALS', 'Invalid username/email or password');
export const accountBlocked = () =>
  new HttpError(403, 'ACCOUNT_BLOCKED', 'This account is blocked. Contact the administrator.');
export const forbidden = (message = 'You do not have access to this resource') =>
  new HttpError(403, 'FORBIDDEN', message);
export const notFound = (what = 'Resource') => new HttpError(404, 'NOT_FOUND', `${what} not found`);
/** State changed on the server since the client last looked. Nothing was saved. */
export const conflict = (message: string) => new HttpError(409, 'CONFLICT', message);
export const duplicateTitle = () =>
  new HttpError(409, 'DUPLICATE_TITLE', 'A project with this title already exists in the scope', {
    fields: { title: 'A project with this title already exists in the scope' },
  });
export const duplicate = (message: string, field?: string) =>
  new HttpError(409, 'DUPLICATE', message, field ? { fields: { [field]: message } } : undefined);
