import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';

@Component({
  selector: 'app-not-found-page',
  imports: [RouterLink],
  template: `
    <section class="j6n-container narrow j6n-stack j6n-gap-4">
      <h1>Page introuvable</h1>
      <p class="j6n-muted">Cette adresse ne correspond à aucune page.</p>
      <a class="j6n-btn j6n-btn--secondary" routerLink="/catalogue">Retour au catalogue</a>
    </section>
  `,
})
export class NotFoundPage {}
