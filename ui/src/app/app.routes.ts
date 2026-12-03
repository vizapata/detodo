import { Routes } from '@angular/router';
import { adminGuard, authGuard } from './core/guards';

export const routes: Routes = [
  { path: 'login', title: 'Sign in · detodo', loadComponent: () => import('./features/login/login').then((m) => m.LoginPage) },
  {
    path: 'dashboard',
    title: 'Dashboard · detodo',
    canActivate: [authGuard],
    loadComponent: () => import('./features/dashboard/dashboard').then((m) => m.DashboardPage),
  },
  {
    path: 'projects/:id',
    title: 'Project · detodo',
    canActivate: [authGuard],
    loadComponent: () => import('./features/project/project-detail').then((m) => m.ProjectDetailPage),
  },
  {
    path: 'admin',
    title: 'Admin · detodo',
    canActivate: [authGuard, adminGuard],
    loadComponent: () => import('./features/admin/admin').then((m) => m.AdminPage),
  },
  { path: '', pathMatch: 'full', redirectTo: 'dashboard' },
  { path: '**', redirectTo: 'dashboard' },
];
