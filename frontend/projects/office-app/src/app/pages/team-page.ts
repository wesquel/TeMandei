import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslocoPipe } from '@jsverse/transloco';
import { ApiError } from '../core/api-error';
import { ConviteCriado, ConvitePendente, MembroEquipe, Papel, TeamApi } from '../core/api';
import { AuthService } from '../core/auth.service';
import { Dialog } from '../shared/dialog';
import { PassoDoTour } from '../shared/tour';
import { TourAjuda } from '../shared/tour-ajuda';

/** Passo a passo da equipe (abre sozinho no primeiro acesso e pelo botão de ajuda). */
const PASSOS_TOUR: PassoDoTour[] = [
  { alvo: '[data-tour="equipe-convidar"]', titulo: 'tour.equipe.convidar.titulo', texto: 'tour.equipe.convidar.texto' },
  { alvo: '[data-tour="equipe-pessoas"]', titulo: 'tour.equipe.pessoas.titulo', texto: 'tour.equipe.pessoas.texto' },
  { alvo: '[data-tour="equipe-convites"]', titulo: 'tour.equipe.convites.titulo', texto: 'tour.equipe.convites.texto' },
  { alvo: '[data-tour="ajuda"]', forma: 'circulo', titulo: 'tour.ajudaPasso.titulo', texto: 'tour.ajudaPasso.texto' },
];

/** Equipe do escritório (só administradores): quem tem acesso, convites pendentes e novos convites. */
@Component({
  selector: 'app-team-page',
  imports: [ReactiveFormsModule, TranslocoPipe, DatePipe, Dialog, TourAjuda],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="page">
      <header class="page-header">
        <div class="page-header__text">
          <h1>{{ 'equipe.titulo' | transloco }}</h1>
          <p class="text-muted">{{ 'equipe.subtitulo' | transloco }}</p>
        </div>
        <app-tour-ajuda tourId="equipe" [passos]="passosTour" [pronto]="carregado()" />
      </header>

      @if (erro()) {
        <p class="an-alert an-alert-danger" role="alert">{{ erro() }}</p>
      }

      <form class="an-card stack" data-tour="equipe-convidar" [formGroup]="form" (ngSubmit)="convidar()" novalidate>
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
      <div class="an-card an-card-flush an-table-wrap" data-tour="equipe-pessoas">
        <table class="an-table an-table--stack">
          <thead>
            <tr>
              <th>{{ 'equipe.colNome' | transloco }}</th>
              <th>{{ 'equipe.colPapel' | transloco }}</th>
              <th>{{ 'equipe.colDoisFatores' | transloco }}</th>
              <th>{{ 'equipe.colUltimoAcesso' | transloco }}</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            @for (u of usuarios(); track u.id) {
              <tr [class.row--off]="!u.ativo" [attr.data-usuario]="u.email">
                <td>
                  <strong>{{ u.nome }}</strong>
                  @if (!u.ativo) {
                    <span class="an-badge an-badge-neutral">{{ 'equipe.desativado' | transloco }}</span>
                  } @else if (!u.emailVerificado) {
                    <span class="an-badge an-badge-warning">{{ 'equipe.emailPendente' | transloco }}</span>
                  }
                  <br />
                  <span class="text-muted text-sm">{{ u.email }}</span>
                </td>
                <td [attr.data-label]="'equipe.colPapel' | transloco">{{ (u.papel === 'ADMIN' ? 'equipe.papelAdmin' : 'equipe.papelColab') | transloco }}</td>
                <td [attr.data-label]="'equipe.colDoisFatores' | transloco">
                  <span class="an-badge an-badge-dotted an-badge-neutral" [class.an-badge-success]="u.doisFatoresAtivo">
                    {{ (u.doisFatoresAtivo ? 'equipe.doisFatoresSim' : 'equipe.doisFatoresNao') | transloco }}
                  </span>
                </td>
                <td class="text-sm" [attr.data-label]="'equipe.colUltimoAcesso' | transloco">{{ u.ultimoAcesso ? (u.ultimoAcesso | date: 'dd/MM/yyyy HH:mm') : '—' }}</td>
                <td>
                  @if (u.id !== eu()) {
                    @if (u.ativo) {
                      <button class="an-btn an-btn-sm an-btn-secondary" type="button" (click)="pedirDesativar(u)">{{ 'equipe.desativar' | transloco }}</button>
                    } @else {
                      <button class="an-btn an-btn-sm an-btn-secondary" type="button" (click)="reativar(u)">{{ 'equipe.reativar' | transloco }}</button>
                    }
                  }
                </td>
              </tr>
            }
          </tbody>
        </table>
      </div>

      <h2>{{ 'equipe.convitesPendentes' | transloco }}</h2>
      <div class="an-card an-card-flush an-table-wrap" data-tour="equipe-convites">
        @if (convites().length === 0) {
          <p class="empty">{{ 'equipe.semConvites' | transloco }}</p>
        } @else {
          <table class="an-table an-table--stack">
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
                  <td [attr.data-label]="'equipe.colPapel' | transloco">{{ (c.papel === 'ADMIN' ? 'equipe.papelAdmin' : 'equipe.papelColab') | transloco }}</td>
                  <td class="text-sm" [attr.data-label]="'equipe.colExpira' | transloco">{{ c.expiraEm | date: 'dd/MM/yyyy' }}</td>
                  <td>
                    <button class="an-btn an-btn-sm an-btn-danger" type="button" (click)="revogar(c)">{{ 'equipe.revogar' | transloco }}</button>
                  </td>
                </tr>
              }
            </tbody>
          </table>
        }
      </div>

      @if (alvo(); as u) {
        <app-dialog [title]="'equipe.desativarTitulo' | transloco" (closed)="alvo.set(null)">
          <p>{{ 'equipe.desativarTexto' | transloco: { nome: u.nome } }}</p>
          <div dialogActions>
            <button class="an-btn an-btn-md an-btn-ghost" type="button" (click)="alvo.set(null)">{{ 'comum.cancelar' | transloco }}</button>
            <span class="dlg__spacer"></span>
            <button class="an-btn an-btn-md an-btn-danger" type="button" (click)="desativar(u)">{{ 'equipe.desativarConfirmar' | transloco }}</button>
          </div>
        </app-dialog>
      }
    </section>
  `,
})
export class TeamPage implements OnInit {
  private readonly api = inject(TeamApi);
  private readonly auth = inject(AuthService);
  protected readonly eu = computed(() => this.auth.usuario()?.id);
  protected readonly alvo = signal<MembroEquipe | null>(null);

  protected readonly form = inject(NonNullableFormBuilder).group({
    email: ['', [Validators.required, Validators.email]],
    papel: ['COLAB' as Papel],
  });
  protected readonly passosTour = PASSOS_TOUR;
  /** A equipe já chegou (ou falhou): é quando o passo a passo tem o que destacar. */
  protected readonly carregado = signal(false);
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

  protected pedirDesativar(usuario: MembroEquipe): void {
    this.alvo.set(usuario);
  }

  protected async desativar(usuario: MembroEquipe): Promise<void> {
    this.alvo.set(null);
    await this.mudar(() => this.api.deactivate(usuario.id));
  }

  protected async reativar(usuario: MembroEquipe): Promise<void> {
    await this.mudar(() => this.api.reactivate(usuario.id));
  }

  private async mudar(acao: () => Promise<void>): Promise<void> {
    this.erro.set('');
    try {
      await acao();
      await this.carregar();
    } catch (error) {
      this.erro.set((error as ApiError).detail);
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
    } finally {
      this.carregado.set(true);
    }
  }
}
