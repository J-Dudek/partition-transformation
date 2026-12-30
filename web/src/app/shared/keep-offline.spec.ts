import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { keepable } from '../../testing/offline';
import { OfflineService } from '../core/offline.service';
import { KeepOffline } from './keep-offline';

describe('KeepOffline', () => {
  const kept = signal(false);
  const offline = { supported: true, isKept: () => kept(), keep: vi.fn() };

  async function render() {
    TestBed.configureTestingModule({
      providers: [provideRouter([]), { provide: OfflineService, useValue: offline }],
    });
    const fixture = TestBed.createComponent(KeepOffline);
    fixture.componentRef.setInput('item', keepable('p1'));
    await fixture.whenStable();
    return { fixture, element: fixture.nativeElement as HTMLElement };
  }

  beforeEach(() => {
    kept.set(false);
    offline.supported = true;
    offline.keep.mockReset().mockImplementation(async () => kept.set(true));
  });

  it('garde la partition, puis mène à celles de l’appareil', async () => {
    const { fixture, element } = await render();
    element.querySelector('button')!.click();
    await fixture.whenStable();
    expect(offline.keep).toHaveBeenCalledWith(keepable('p1'));
    expect(element.querySelector('button')).toBeNull();
    expect(element.querySelector('a')!.getAttribute('href')).toBe('/hors-ligne');
  });

  it('signale une copie impossible', async () => {
    offline.keep.mockRejectedValue(new Error('réseau'));
    const { fixture, element } = await render();
    element.querySelector('button')!.click();
    await fixture.whenStable();
    expect(element.querySelector('[role=status]')!.textContent).toContain('Copie impossible');
    expect(element.querySelector('button')!.disabled).toBe(false);
  });

  it('n’apparaît pas si le navigateur ne sait pas garder de fichiers', async () => {
    offline.supported = false;
    const { element } = await render();
    expect(element.textContent!.trim()).toBe('');
  });
});
