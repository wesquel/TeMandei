import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslocoPipe } from '@jsverse/transloco';
import { ApiError } from '../core/api-error';
import { ConviteCriado, ConvitePendente, MembroEquipe, Papel, TeamApi } from '../core/api';

/** Equipe do escritório (só administradores): quem tem acesso, convites pendentes e novos convites. */
@Component({
  selector: 'app-team-page',
  imports: [ReactiveFormsModule, TranslocoPipe, DatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="page">
      <header class="page-header">
        <div class="page-header__text">
          <h1>{{ 'equipe.titulo' | transloco }}</h1>
          <p class="text-muted">{{ 'equipe.subtitulo' | transloco }}</p>
        </div>
      </header>

      @if (erro()) {
        <p class="an-alert an-alert-danger" role="alert">{{ erro() }}</p>
      }

      <form class="an-card stack" [formGroup]="form" (ngSubmit)="convidar()" novalidate>
        <h2>{{ 'equipe.convidar' | transloco }}</h2>
        <div class="toolbar">
          <div class="an-field an-field--grow" [class.an-field-error]="form.controls.email.invalid && form.controls.email.touched">
            <label class="an-field-label" for="email">{{ 'equipe.email' | transloco }}</label>
            <input id="email" class="an-input" type="email" formControlName="email" autocomplete="off" />
          </div>
          <div class="an-field">
            <label class="an-field-label" for="papel">{{ 'equipe.papel' | transloco }}</label>
            <select id="papel" class="an-input" formControlName="papel">
              <option value="COLAB">{{ 'equipe.papelColab' | transloco }}</option>
              <option value="ADMIN">{{ 'equipe.papelAdmin' | transloco }}</option>
            </select>
          </div>
          <button class="an-btn an-btn-md an-btn-primary" type="submit" [disabled]="enviando()">
            {{ (enviando() ? 'equipe.enviando' : 'equipe.enviar') | transloco }}
          </button>
        </div>
        @if (form.controls.email.invalid && form.controls.email.touched) {
          <span class="an-field-hint an-field-hint-error">{{ 'equipe.emailInvalido' | transloco }}</span>
        }

        @if (criado(); as c) {
          <div class="stack-sm">
            <p class="an-alert" [class.an-alert-success]="c.emailEnviado" [class.an-alert-warning]="!c.emailEnviado" role="status">
              {{ (c.emailEnviado ? 'equipe.conviteEnviado' : 'equipe.conviteSemEmail') | transloco: { email: c.email } }}
            </p>
            <div class="copy-box">
              <code>{{ c.link }}</code>
              <button class="an-btn an-btn-sm an-btn-secondary" type="button" (click)="copiar(c.link)">
                {{ (copiado() ? 'comum.copiado' : 'comum.copiar') | transloco }}
              </button>
            </div>
          </div>
        }
      </form>

      <h2>{{ 'equipe.pessoas' | transloco }}</h2>
      <div class="an-card an-card-flush an-table-wrap">
        <table class="an-table">
          <thead>
            <tr>
              <th>{{ 'equipe.colNome' | transloco }}</th>
              <th>{{ 'equipe.colPapel' | transloco }}</th>
              <th>{{ 'equipe.colDoisFatores' | transloco }}</th>
              <th>{{ 'equipe.colUltimoAcesso' | transloco }}</th>
            </tr>
          </thead>
          <tbody>
            @for (u of usuarios(); track u.id) {
              <tr>
                <td>
                  <strong>{{ u.nome }}</strong><br />
                  <span class="text-muted text-sm">{{ u.email }}</span>
                </td>
                <td>{{ (u.papel === 'ADMIN' ? 'equipe.papelAdmin' : 'equipe.papelColab') | transloco }}</td>
                <td>
                  <span class="an-badge an-badge-dotted an-badge-neutral" [class.an-badge-success]="u.doisFatoresAtivo">
                    {{ (u.doisFatoresAtivo ? 'equipe.doisFatoresSim' : 'equipe.doisFatoresNao') | transloco }}
                  </span>
                </td>
                <td class="text-sm">{{ u.ultimoAcesso ? (u.ultimoAcesso | date: 'dd/MM/yyyy HH:mm') : '—' }}</td>
              </tr>
            }
          </tbody>
        </table>
      </div>

      <h2>{{ 'equipe.convitesPendentes' | transloco }}</h2>
      <div class="an-card an-card-flush an-table-wrap">
        @if (convites().length === 0) {
          <p class="empty">{{ 'equipe.semConvites' | transloco }}</p>
        } @else {
          <table class="an-table">
            <thead>
              <tr>
                <th>{{ 'equipe.email' | transloco }}</th>
                <th>{{ 'equipe.colPapel' | transloco }}</th>
                <th>{{ 'equipe.colExpira' | transloco }}</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              @for (c of convites(); track c.id) {
                <tr>
                  <td>{{ c.email }}</td>
                  <td>{{ (c.papel === 'ADMIN' ? 'equipe.papelAdmin' : 'equipe.papelColab') | transloco }}</td>
                  <td class="text-sm">{{ c.expiraEm | date: 'dd/MM/yyyy' }}</td>
                  <td>
                    <button class="an-btn an-btn-sm an-btn-danger" type="button" (click)="revogar(c)">{{ 'equipe.revogar' | transloco }}</button>
                  </td>
                </tr>
              }
            </tbody>
          </table>
        }
      </div>
    </section>
  `,
})
export class TeamPage implements OnInit {
  private readonly api = inject(TeamApi);

  protected readonly form = inject(NonNullableFormBuilder).group({
    email: ['', [Validators.required, Validators.email]],
    papel: ['COLAB' as Papel],
  });
  protected readonly usuarios = signal<MembroEquipe[]>([]);
  protected readonly convites = signal<ConvitePendente[]>([]);
  protected readonly criado = signal<ConviteCriado | null>(null);
  protected readonly copiado = signal(false);
  protected readonly enviando = signal(false);
  protected readonly erro = signal('');

  async ngOnInit(): Promise<void> {
    await this.carregar();
  }

  protected async convidar(): Promise<void> {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    this.erro.set('');
    this.criado.set(null);
    this.copiado.set(false);
    this.enviando.set(true);
    try {
      const { email, papel } = this.form.getRawValue();
      this.criado.set(await this.api.invite(email, papel));
      this.form.reset({ email: '', papel });
      await this.carregar();
    } catch (error) {
      this.erro.set((error as ApiError).detail);
    } finally {
      this.enviando.set(false);
    }
  }

  protected async revogar(convite: ConvitePendente): Promise<void> {
    this.erro.set('');
    try {
      await this.api.revoke(convite.id);
      await this.carregar();
    } catch (error) {
      this.erro.set((error as ApiError).detail);
    }
  }

  protected async copiar(link: string): Promise<void> {
    await navigator.clipboard.writeText(link);
    this.copiado.set(true);
  }

  private async carregar(): Promise<void> {
    try {
      const equipe = await this.api.team();
      this.usuarios.set(equipe.usuarios);
      this.convites.set(equipe.convites);
    } catch (error) {
      this.erro.set((error as ApiError).detail);
    }
  }
}
