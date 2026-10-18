import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { catchError, throwError } from 'rxjs';
import { AuthService, AuthStatus } from './auth.service';

/** Só deixa entrar quem está exatamente neste estágio; os demais vão para a tela do estágio deles. */
export const requireStatus =
  (required: AuthStatus): CanActivateFn =>
  () => {
    const auth = inject(AuthService);
    return auth.status() === required ? true : inject(Router).parseUrl(auth.homeUrl());
  };

/** Telas só de administradores (equipe). O servidor também recusa; isto só evita mostrar a tela. */
export const requireAdmin: CanActivateFn = () =>
  inject(AuthService).usuario()?.papel === 'ADMIN' ? true : inject(Router).parseUrl('/hoje');

/** 401 no meio do uso (sessão expirada ou encerrada em outro lugar): volta para o login. */
export const sessionExpiredInterceptor: HttpInterceptorFn = (request, next) => {
  const auth = inject(AuthService);
  const router = inject(Router);
  return next(request).pipe(
    catchError((error: unknown) => {
      const isAuthCall = request.url.startsWith('/api/auth/') || request.url.startsWith('/api/operador/');
      // senha errada numa confirmação (por exemplo, cancelar o escritório) também volta 401, mas a sessão continua valendo
      const wrongPassword = error instanceof HttpErrorResponse && (error.error as { code?: string } | null)?.code === 'SENHA_INCORRETA';
      if (error instanceof HttpErrorResponse && error.status === 401 && !isAuthCall && !wrongPassword && auth.status() !== 'ANONIMO') {
        auth.expire();
        void router.navigateByUrl('/entrar');
      }
      return throwError(() => error);
    }),
  );
};
