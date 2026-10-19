import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { AuthService } from '../core/auth.service';
import { AuthBrand, AuthPoints } from '../shared/auth-layout';

/** Tela do link enviado ao endereço NOVO: conclui a troca de e-mail (todas as sessões caem) e manda entrar com o endereço novo. */
@Component({
  selector: 'app-confirm-email-change-page',
  imports: [RouterLink, TranslocoPipe, AuthBrand, AuthPoints],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main class="auth-page">
      <app-auth-brand />
      <div class="an-card auth-card">
        <header class="auth-card__header">
          <h1>{{ 'minhaConta.trocaEmail.titulo' | transloco }}</h1>
        </header>
        @switch (estado()) {
          @case ('verificando') {
            <p class="text-muted">{{ 'comum.carregando' | transloco }}</p>
          }
          @case ('ok') {
            <p class="an-alert an-alert-success" role="status" data-email-trocado>{{ 'minhaConta.trocaEmail.ok' | transloco }}</p>
            <a class="an-btn an-btn-md an-btn-primary an-btn-block" routerLink="/entrar">{{ 'conta.redefinir.entrar' | transloco }}</a>
          }
          @default {
            <p class="an-alert an-alert-danger" role="alert" data-link-invalido>{{ erro() || ('minhaConta.trocaEmail.invalido' | transloco) }}</p>
            <a class="an-btn an-btn-md an-btn-secondary an-btn-block" routerLink="/entrar">{{ 'conta.verificar.voltar' | transloco }}</a>
          }
        }
      </div>
      <app-auth-points />
    </main>
  `,
})
export class ConfirmEmailChangePage implements OnInit {
  private readonly auth = inject(AuthService);
  private readonly route = inject(ActivatedRoute);

  protected readonly estado = signal<'verificando' | 'ok' | 'invalido'>('verificando');
  protected readonly erro = signal('');

  async ngOnInit(): Promise<void> {
    try {
      await this.auth.confirmEmailChange(this.route.snapshot.paramMap.get('token') ?? '');
      this.auth.expire(); // a troca derruba todas as sessões, inclusive esta, se existir
      this.estado.set('ok');
    } catch (error) {
      this.erro.set((error as { code?: string; detail?: string }).code === 'EMAIL_JA_CADASTRADO' ? ((error as { detail: string }).detail) : '');
      this.estado.set('invalido');
    }
  }
}
