import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { createPoller } from './poller';

@Component({ selector: 'app-host', template: '' })
class Host {
  ticks = 0;
  results: (boolean | Error)[] = [];
  readonly poller = createPoller(async () => {
    const next = this.results[this.ticks++] ?? false;
    if (next instanceof Error) {
      throw next;
    }
    return next;
  }, 1000);
}

describe('createPoller', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("relance tant que l'appel le demande, puis s'arrête", async () => {
    const host = TestBed.createComponent(Host).componentInstance;
    host.results = [true, true, false];
    host.poller.schedule();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(host.ticks).toBe(3);
  });

  it('continue après une panne passagère', async () => {
    const host = TestBed.createComponent(Host).componentInstance;
    host.results = [new Error('réseau'), false];
    host.poller.schedule();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(host.ticks).toBe(2);
  });

  it('s’arrête à la destruction du composant', async () => {
    const fixture = TestBed.createComponent(Host);
    const host = fixture.componentInstance;
    host.results = [true, true, true, true];
    host.poller.schedule();
    await vi.advanceTimersByTimeAsync(1_000);
    fixture.destroy();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(host.ticks).toBe(1);
  });
});
