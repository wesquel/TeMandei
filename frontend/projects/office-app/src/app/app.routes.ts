import { Routes } from '@angular/router';
import { requireStatus } from './core/auth.guards';

export const routes: Routes = [
  {
    path: 'entrar',
    canActivate: [requireStatus('ANONIMO')],
    loadComponent: () => import('./pages/login-page').then((m) => m.LoginPage),
    title: 'Entrar · Coleta',
  },
  {
    path: 'cadastrar',
    canActivate: [requireStatus('ANONIMO')],
    loadComponent: () => import('./pages/register-page').then((m) => m.RegisterPage),
    title: 'Criar conta · Coleta',
  },
  {
    path: 'verificacao',
    canActivate: [requireStatus('MFA_REQUIRED')],
    loadComponent: () => import('./pages/verify-page').then((m) => m.VerifyPage),
    title: 'Verificação em duas etapas · Coleta',
  },
  {
    path: 'seguranca',
    canActivate: [requireStatus('OK')],
    loadComponent: () => import('./pages/security-page').then((m) => m.SecurityPage),
    title: 'Segurança · Coleta',
  },
  {
    path: 'seguranca/ativar-2fa',
    canActivate: [requireStatus('OK')],
    loadComponent: () => import('./pages/setup-two-factor-page').then((m) => m.SetupTwoFactorPage),
    title: 'Ativar verificação em duas etapas · Coleta',
  },
  {
    path: '',
    pathMatch: 'full',
    canActivate: [requireStatus('OK')],
    loadComponent: () => import('./pages/home-page').then((m) => m.HomePage),
    title: 'Hoje · Coleta',
  },
  { path: '**', redirectTo: '' },
];
