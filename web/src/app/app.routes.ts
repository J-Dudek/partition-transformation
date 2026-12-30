import { Routes } from '@angular/router';
import { adminGuard, guestGuard, memberGuard } from './core/auth.guard';

export const routes: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'catalogue' },
  {
    path: 'connexion',
    title: 'Connexion · Partitions',
    canActivate: [guestGuard],
    loadComponent: () => import('./pages/login.page').then((m) => m.LoginPage),
  },
  {
    path: 'invitation',
    title: 'Invitation · Partitions',
    loadComponent: () => import('./pages/invitation.page').then((m) => m.InvitationPage),
  },
  {
    path: 'hors-ligne',
    title: 'Hors ligne · Partitions',
    loadComponent: () => import('./pages/offline.page').then((m) => m.OfflinePage),
  },
  {
    path: 'essai',
    title: 'Essai sans compte · Partitions',
    data: { trial: true },
    loadComponent: () => import('./pages/submit.page').then((m) => m.SubmitPage),
  },
  {
    path: 'essai/:token',
    title: 'Essai sans compte · Partitions',
    loadComponent: () => import('./pages/trial.page').then((m) => m.TrialPage),
  },
  {
    path: '',
    canActivateChild: [memberGuard],
    children: [
      {
        path: 'catalogue',
        title: 'Catalogue · Partitions',
        loadComponent: () => import('./pages/catalogue.page').then((m) => m.CataloguePage),
      },
      {
        path: 'catalogue/:id',
        title: 'Morceau · Partitions',
        loadComponent: () => import('./pages/piece.page').then((m) => m.PiecePage),
      },
      {
        path: 'programmes',
        title: 'Programmes · Partitions',
        loadComponent: () => import('./pages/programmes.page').then((m) => m.ProgrammesPage),
      },
      {
        path: 'programmes/nouveau',
        title: 'Nouveau programme · Partitions',
        loadComponent: () =>
          import('./pages/programme-editor.page').then((m) => m.ProgrammeEditorPage),
      },
      {
        path: 'programmes/:id',
        title: 'Programme · Partitions',
        loadComponent: () => import('./pages/programme.page').then((m) => m.ProgrammePage),
      },
      {
        path: 'programmes/:id/modifier',
        title: 'Modifier un programme · Partitions',
        loadComponent: () =>
          import('./pages/programme-editor.page').then((m) => m.ProgrammeEditorPage),
      },
      {
        path: 'depots',
        title: 'Dépôts · Partitions',
        loadComponent: () => import('./pages/jobs.page').then((m) => m.JobsPage),
      },
      {
        path: 'depots/nouveau',
        title: 'Nouveau dépôt · Partitions',
        loadComponent: () => import('./pages/submit.page').then((m) => m.SubmitPage),
      },
      {
        path: 'depots/:id',
        title: 'Dépôt · Partitions',
        loadComponent: () => import('./pages/job.page').then((m) => m.JobPage),
      },
      {
        path: 'profil',
        title: 'Mon profil · Partitions',
        loadComponent: () => import('./pages/profile.page').then((m) => m.ProfilePage),
      },
      {
        path: 'admin',
        title: 'Administration · Partitions',
        canActivate: [adminGuard],
        loadComponent: () => import('./pages/admin.page').then((m) => m.AdminPage),
      },
    ],
  },
  {
    path: '**',
    title: 'Page introuvable · Partitions',
    loadComponent: () => import('./pages/not-found.page').then((m) => m.NotFoundPage),
  },
];
