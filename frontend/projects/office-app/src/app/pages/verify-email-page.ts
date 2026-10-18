import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { AuthService } from '../core/auth.service';
import { AuthBrand, AuthPoints } from '../shared/auth-layout';

/** Tela do link de confirmação de e-mail: confirma ao abrir (o token é a credencial) e diz o resultado. */
@Component({
  selector: 'app-verify-email-page',
  imports: [RouterLink, TranslocoPipe, AuthBrand, AuthPoints],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main class="auth-page">
      <app-auth-brand />
      <div class="an-card auth-card">
        <header class="auth-card__header">
          <h1>{{ 'conta.verificar.titulo' | transloco }}</h1>
        </header>
        @switch (estado()) {
          @case ('verificando') {
            <p class="text-muted">{{ 'comum.carregando' | transloco }}</p>
          }
          @case ('ok') {
            <p class="an-alert an-alert-success" role="status" data-email-confirmado>{{ 'conta.verificar.ok' | transloco }}</p>
            <a class="an-btn an-btn-md an-btn-primary an-btn-block" [routerLink]="auth.status() === 'OK' ? '/hoje' : '/entrar'">
              {{ (auth.status() === 'OK' ? 'conta.verificar.irPainel' : 'conta.redefinir.entrar') | transloco }}
            </a>
          }
          @default {
            <p class="an-alert an-alert-danger" role="alert" data-link-invalido>{{ 'conta.verificar.invalido' | transloco }}</p>
            <a class="an-btn an-btn-md an-btn-secondary an-btn-block" [routerLink]="auth.status() === 'OK' ? '/hoje' : '/entrar'">
              {{ 'conta.verificar.voltar' | transloco }}
            </a>
          }
        }
      </div>
      <app-auth-points />
    </main>
  `,
})
export class VerifyEmailPage implements OnInit {
  protected readonly auth = inject(AuthService);
  private readonly route = inject(ActivatedRoute);

  protected readonly estado = signal<'verificando' | 'ok' | 'invalido'>('verificando');

  async ngOnInit(): Promise<void> {
    try {
      await this.auth.verifyEmail(this.route.snapshot.paramMap.get('token') ?? '');
      this.estado.set('ok');
    } catch {
      this.estado.set('invalido');
    }
  }
}
