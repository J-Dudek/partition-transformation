import { Component, effect, ElementRef, input, output, signal, viewChild } from '@angular/core';

/** Bouton d'une action irréversible : un premier clic demande confirmation, le second agit. */
@Component({
  selector: 'app-confirm-button',
  template: `
    @if (asking()) {
      <button #confirmButton type="button" class="j6n-btn j6n-btn--sm danger" (click)="confirm()">
        {{ confirmLabel() }}
      </button>
      <button type="button" class="j6n-btn j6n-btn--ghost j6n-btn--sm" (click)="asking.set(false)">
        Annuler
      </button>
    } @else {
      <button type="button" class="j6n-btn j6n-btn--ghost j6n-btn--sm" (click)="asking.set(true)">
        {{ label() }}
      </button>
    }
  `,
  styles: `
    :host {
      display: inline-flex;
      flex-wrap: wrap;
      gap: var(--j6n-space-2);
    }
    /* design-j6n n'a pas de bouton « danger » */
    .danger {
      background: var(--j6n-danger);
      border-color: var(--j6n-danger);
    }
  `,
})
export class ConfirmButton {
  readonly label = input.required<string>();
  readonly confirmLabel = input.required<string>();
  readonly confirmed = output<void>();

  protected readonly asking = signal(false);
  private readonly confirmButton = viewChild<ElementRef<HTMLButtonElement>>('confirmButton');

  constructor() {
    // au clavier, on arrive directement sur la confirmation
    effect(() => this.confirmButton()?.nativeElement.focus());
  }

  protected confirm(): void {
    this.asking.set(false);
    this.confirmed.emit();
  }
}
