import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { catchError, throwError } from 'rxjs';
import { toApiError } from './api-error';
import { AuthService } from './auth.service';
import { ToastService } from '../ui/toast.service';

/** Normalises HTTP errors to ApiError and ends the session on 401 UNAUTHENTICATED. */
export const apiInterceptor: HttpInterceptorFn = (req, next) => {
  const auth = inject(AuthService);
  const toast = inject(ToastService);
  return next(req).pipe(
    catchError((err: unknown) => {
      if (!(err instanceof HttpErrorResponse)) return throwError(() => err);
      const apiError = toApiError(err);
      const isLogin = req.url.endsWith('/auth/login');
      const isMe = req.url.endsWith('/auth/me');
      if (err.status === 401 && apiError.code !== 'INVALID_CREDENTIALS' && !isLogin && !isMe) {
        if (auth.me() !== null) toast.info('Your session ended. Please sign in again.');
        auth.handleUnauthorized();
      }
      return throwError(() => apiError);
    }),
  );
};
