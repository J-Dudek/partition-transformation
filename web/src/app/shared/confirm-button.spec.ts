import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ConfirmButton } from './confirm-button';

@Component({
  imports: [ConfirmButton],
  template: `<app-confirm-button
    label="Supprimer"
    confirmLabel="Confirmer la suppression"
    (confirmed)="confirmed = confirmed + 1"
  />`,
})
class Host {
  confirmed = 0;
}

describe('ConfirmButton', () => {
  async function open() {
    const fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    const button = (text: string) =>
      [...element.querySelectorAll('button')].find((b) => b.textContent?.trim() === text);
    const click = async (text: string) => {
      button(text)!.click();
      await fixture.whenStable();
    };
    return { fixture, button, click };
  }

  it('demande confirmation avant d’agir', async () => {
    const { fixture, button, click } = await open();
    expect(button('Confirmer la suppression')).toBeUndefined();

    await click('Supprimer');
    expect(button('Supprimer')).toBeUndefined();
    expect(fixture.componentInstance.confirmed).toBe(0);

    await click('Confirmer la suppression');
    expect(fixture.componentInstance.confirmed).toBe(1);
    expect(button('Supprimer')).toBeDefined();
  });

  it('se ravise', async () => {
    const { fixture, button, click } = await open();
    await click('Supprimer');
    await click('Annuler');
    expect(button('Supprimer')).toBeDefined();
    expect(fixture.componentInstance.confirmed).toBe(0);
  });
});
