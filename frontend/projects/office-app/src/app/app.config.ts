import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { ApplicationConfig, inject, provideAppInitializer, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideRouter } from '@angular/router';
import { routes } from './app.routes';
import { sessionExpiredInterceptor } from './core/auth.guards';
import { AuthService } from './core/auth.service';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(routes),
    // O XSRF (cookie XSRF-TOKEN -> cabeçalho X-XSRF-TOKEN) já vem ativo por padrão no HttpClient.
    provideHttpClient(withInterceptors([sessionExpiredInterceptor])),
    provideAppInitializer(() => inject(AuthService).bootstrap()),
  ],
};
