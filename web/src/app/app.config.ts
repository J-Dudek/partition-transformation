import { provideHttpClient, withFetch, withInterceptors } from '@angular/common/http';
import {
  ApplicationConfig,
  inject,
  isDevMode,
  provideAppInitializer,
  provideBrowserGlobalErrorListeners,
} from '@angular/core';
import { provideRouter, withComponentInputBinding } from '@angular/router';
import { provideServiceWorker } from '@angular/service-worker';
import { routes } from './app.routes';
import { AuthService } from './core/auth.service';
import { sessionInterceptor } from './core/session.interceptor';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    // Le jeton CSRF (cookie XSRF-TOKEN → en-tête X-XSRF-TOKEN) est géré par HttpClient.
    provideHttpClient(withFetch(), withInterceptors([sessionInterceptor])),
    provideRouter(routes, withComponentInputBinding()),
    // La session est lue avant la première navigation, pour que les gardes sachent qui est là.
    provideAppInitializer(() => inject(AuthService).restore()),
    // L'application s'ouvre sans réseau, avec les partitions gardées sur l'appareil.
    provideServiceWorker('sw.js', { enabled: !isDevMode() }),
  ],
};
