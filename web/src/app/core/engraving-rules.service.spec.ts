import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { engravingRules } from '../../testing/fixtures';
import { EngravingRulesService } from './engraving-rules.service';

describe('EngravingRulesService', () => {
  let service: EngravingRulesService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(EngravingRulesService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('charge les règles une seule fois', async () => {
    const first = service.get();
    const second = service.get();
    http.expectOne('/api/engraving').flush(engravingRules());
    expect(await first).toEqual(engravingRules());
    expect(await second).toBe(await first);
  });

  it('réessaie après un échec', async () => {
    const failed = service.get();
    http.expectOne('/api/engraving').flush(null, { status: 503, statusText: '' });
    await expect(failed).rejects.toBeTruthy();

    const again = service.get();
    http.expectOne('/api/engraving').flush(engravingRules());
    expect((await again).staffMmPerUnit).toBe(0.8);
  });
});
