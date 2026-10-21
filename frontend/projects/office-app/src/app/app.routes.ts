import { Routes } from '@angular/router';
import { requireAdmin, requireStatus } from './core/auth.guards';
import { semAlteracoesPerdidas } from './core/unsaved.guard';
import { Shell } from './layout/shell';

/** Os `title` são chaves de tradução (ver `TranslatedTitleStrategy`). */
export const routes: Routes = [
  // ----- sem menu lateral: entrada no sistema
  {
    path: 'entrar',
    canActivate: [requireStatus('ANONIMO')],
    loadComponent: () => import('./pages/login-page').then((m) => m.LoginPage),
    title: 'titulos.entrar',
  },
  {
    path: 'cadastrar',
    canActivate: [requireStatus('ANONIMO')],
    loadComponent: () => import('./pages/register-page').then((m) => m.RegisterPage),
    title: 'titulos.cadastrar',
  },
  {
    path: 'esqueci-senha',
    loadComponent: () => import('./pages/forgot-password-page').then((m) => m.ForgotPasswordPage),
    title: 'titulos.esqueciSenha',
  },
  {
    path: 'redefinir-senha/:token',
    loadComponent: () => import('./pages/reset-password-page').then((m) => m.ResetPasswordPage),
    title: 'titulos.redefinirSenha',
  },
  {
    path: 'confirmar-novo-email/:token',
    loadComponent: () => import('./pages/confirm-email-change-page').then((m) => m.ConfirmEmailChangePage),
    title: 'titulos.confirmarNovoEmail',
  },
  {
    path: 'verificar-email/:token',
    loadComponent: () => import('./pages/verify-email-page').then((m) => m.VerifyEmailPage),
    title: 'titulos.verificarEmail',
  },
  {
    path: 'verificacao',
    canActivate: [requireStatus('MFA_REQUIRED')],
    loadComponent: () => import('./pages/verify-page').then((m) => m.VerifyPage),
    title: 'titulos.verificacao',
  },
  {
    path: 'convite/:token',
    loadComponent: () => import('./pages/accept-invite-page').then((m) => m.AcceptInvitePage),
    title: 'titulos.convite',
  },

  // ----- sem login: documentos legais e painel do operador (que tem token proprio)
  {
    path: 'legal/:doc',
    loadComponent: () => import('./pages/legal-page').then((m) => m.LegalPage),
    title: 'titulos.legal',
  },
  {
    path: 'operador',
    loadComponent: () => import('./pages/operator-page').then((m) => m.OperatorPage),
    title: 'titulos.operador',
  },

  // ----- painel do contador (login completo), com o menu lateral
  {
    path: '',
    component: Shell,
    canActivate: [requireStatus('OK')],
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'hoje' },
      {
        // Endereço próprio do painel "Hoje": a raiz do site é a landing page, então quem já tem sessão é mandado para cá.
        path: 'hoje',
        loadComponent: () => import('./pages/home-page').then((m) => m.HomePage),
        title: 'titulos.inicio',
      },
      {
        path: 'solicitacoes',
        loadComponent: () => import('./pages/requests-list-page').then((m) => m.RequestsListPage),
        title: 'titulos.solicitacoes',
      },
      {
        path: 'solicitacoes/nova',
        loadComponent: () => import('./pages/request-new-page').then((m) => m.RequestNewPage),
        title: 'titulos.solicitacaoNova',
      },
      {
        path: 'solicitacoes/:id',
        loadComponent: () => import('./pages/request-detail-page').then((m) => m.RequestDetailPage),
        title: 'titulos.solicitacao',
      },
      {
        path: 'clientes',
        loadComponent: () => import('./pages/clients-list-page').then((m) => m.ClientsListPage),
        title: 'titulos.clientes',
      },
      {
        path: 'clientes/novo',
        loadComponent: () => import('./pages/client-form-page').then((m) => m.ClientFormPage),
        canDeactivate: [semAlteracoesPerdidas],
        title: 'titulos.clienteNovo',
      },
      {
        path: 'clientes/importar',
        loadComponent: () => import('./pages/client-import-page').then((m) => m.ClientImportPage),
        title: 'titulos.clientesImportar',
      },
      {
        path: 'clientes/:id',
        loadComponent: () => import('./pages/client-form-page').then((m) => m.ClientFormPage),
        canDeactivate: [semAlteracoesPerdidas],
        title: 'titulos.cliente',
      },
      {
        path: 'modelos',
        loadComponent: () => import('./pages/templates-list-page').then((m) => m.TemplatesListPage),
        title: 'titulos.modelos',
      },
      {
        path: 'assinatura',
        loadComponent: () => import('./pages/subscription-page').then((m) => m.SubscriptionPage),
        title: 'titulos.assinatura',
      },
      {
        path: 'simulacao',
        canActivate: [requireAdmin],
        loadComponent: () => import('./pages/simulation-page').then((m) => m.SimulationPage),
        title: 'titulos.simulacao',
      },
      {
        path: 'configuracoes',
        loadComponent: () => import('./pages/settings-page').then((m) => m.SettingsPage),
        canDeactivate: [semAlteracoesPerdidas],
        title: 'titulos.configuracoes',
      },
      {
        path: 'recorrencias',
        loadComponent: () => import('./pages/recurrences-page').then((m) => m.RecurrencesPage),
        title: 'titulos.recorrencias',
      },
      {
        path: 'modelos/novo',
        loadComponent: () => import('./pages/template-edit-page').then((m) => m.TemplateEditPage),
        canDeactivate: [semAlteracoesPerdidas],
        title: 'titulos.modeloNovo',
      },
      {
        path: 'modelos/:id',
        loadComponent: () => import('./pages/template-edit-page').then((m) => m.TemplateEditPage),
        canDeactivate: [semAlteracoesPerdidas],
        title: 'titulos.modelo',
      },
      {
        path: 'equipe',
        canActivate: [requireAdmin],
        loadComponent: () => import('./pages/team-page').then((m) => m.TeamPage),
        title: 'titulos.equipe',
      },
      {
        path: 'minha-conta',
        loadComponent: () => import('./pages/account-page').then((m) => m.AccountPage),
        canDeactivate: [semAlteracoesPerdidas],
        title: 'titulos.minhaConta',
      },
      {
        path: 'minha-conta/ativar-2fa',
        loadComponent: () => import('./pages/setup-two-factor-page').then((m) => m.SetupTwoFactorPage),
        title: 'titulos.ativar2fa',
      },
      // os enderecos antigos (links de e-mails e favoritos) continuam funcionando
      { path: 'seguranca', pathMatch: 'full', redirectTo: 'minha-conta' },
      { path: 'seguranca/ativar-2fa', pathMatch: 'full', redirectTo: 'minha-conta/ativar-2fa' },
    ],
  },
  { path: '**', redirectTo: '' },
];
