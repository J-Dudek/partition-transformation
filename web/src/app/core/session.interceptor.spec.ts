import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { AuthService } from './auth.service';
import { sessionInterceptor } from './session.interceptor';

describe('sessionInterceptor', () => {
  let http: HttpClient;
  let backend: HttpTestingController;
  let router: Router;
  const auth = { sessionLost: vi.fn() };

  beforeEach(() => {
    auth.sessionLost.mockClear();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(withInterceptors([sessionInterceptor])),
        provideHttpClientTesting(),
        { provide: AuthService, useValue: auth },
      ],
    });
    http = TestBed.inject(HttpClient);
    backend = TestBed.inject(HttpTestingController);
    router = TestBed.inject(Router);
    vi.spyOn(router, 'navigate').mockResolvedValue(true);
  });

  it('renvoie à la connexion quand la session expire', async () => {
    const call = firstValueFrom(http.get('/api/jobs'));
    backend.expectOne('/api/jobs').flush({}, { status: 401, statusText: '' });
    await expect(call).rejects.toBeTruthy();
    expect(auth.sessionLost).toHaveBeenCalled();
    expect(router.navigate).toHaveBeenCalledWith(['/connexion'], {
      queryParams: { retour: '/', expire: 1 },
    });
  });

  it('ignore les 401 attendus des appels de connexion', async () => {
    const call = firstValueFrom(http.get('/api/me'));
    backend.expectOne('/api/me').flush({}, { status: 401, statusText: '' });
    await expect(call).rejects.toBeTruthy();
    expect(auth.sessionLost).not.toHaveBeenCalled();
  });

  it('laisse passer les autres erreurs', async () => {
    const call = firstValueFrom(http.get('/api/jobs'));
    backend.expectOne('/api/jobs').flush({}, { status: 500, statusText: '' });
    await expect(call).rejects.toBeTruthy();
    expect(auth.sessionLost).not.toHaveBeenCalled();
  });
});
