import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { ApplicationConfig, inject, provideAppInitializer, provideBrowserGlobalErrorListeners } from '@angular/core';
import { TitleStrategy, provideRouter } from '@angular/router';
import { routes } from './app.routes';
import { sessionExpiredInterceptor } from './core/auth.guards';
import { AuthService } from './core/auth.service';
import { provideI18n } from './core/i18n';
import { TranslatedTitleStrategy } from './core/title';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(routes),
    { provide: TitleStrategy, useClass: TranslatedTitleStrategy },
    // O XSRF (cookie XSRF-TOKEN -> cabeçalho X-XSRF-TOKEN) já vem ativo por padrão no HttpClient.
    provideHttpClient(withInterceptors([sessionExpiredInterceptor])),
    provideI18n(),
    provideAppInitializer(() => inject(AuthService).bootstrap()),
  ],
};
