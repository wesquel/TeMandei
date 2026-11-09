import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router } from '@angular/router';
import { Icon } from '@design/icon';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { ApiError } from '../core/api-error';
import { NoticePreferencesApi, PreferenciasAvisos, SessaoAtiva, SessionsApi } from '../core/api';
import { AuthService, Perfil, TwoFactorStatus } from '../core/auth.service';
import { CONTATO_EMAIL, contatoLink } from '../core/contato';
import { TemAlteracoes } from '../core/unsaved.guard';
import { Dialog } from '../shared/dialog';
import { ipAmigavel, tempoRelativo } from '../shared/formato';
import { PasswordInput } from '../shared/password-input';
import { SectionCard } from '../shared/section-card';
import { PassoDoTour } from '../shared/tour';
import { TourAjuda } from '../shared/tour-ajuda';

/** Passo a passo de Minha conta (abre sozinho no primeiro acesso e pelo botão de ajuda). */
const PASSOS_TOUR: PassoDoTour[] = [
  { alvo: '[data-cartao="perfil"]', titulo: 'tour.minhaConta.perfil.titulo', texto: 'tour.minhaConta.perfil.texto' },
  { alvo: '[data-cartao="doisFatores"]', titulo: 'tour.minhaConta.doisFatores.titulo', texto: 'tour.minhaConta.doisFatores.texto' },
  { alvo: '[data-cartao="avisos"]', titulo: 'tour.minhaConta.avisos.titulo', texto: 'tour.minhaConta.avisos.texto' },
  { alvo: '[data-cartao="aparelhos"]', titulo: 'tour.minhaConta.aparelhos.titulo', texto: 'tour.minhaConta.aparelhos.texto' },
  { alvo: '[data-tour="ajuda"]', forma: 'circulo', titulo: 'tour.ajudaPasso.titulo', texto: 'tour.ajudaPasso.texto' },
];

/**
 * Minha conta: tudo o que é da PESSOA, separado do que é do escritório (Configurações). Perfil (nome e e-mail), verificação em
 * duas etapas, senha, aparelhos conectados e avisos por e-mail. Cada cartão com formulário tem o próprio Salvar.
 */
@Component({
  selector: 'app-account-page',
  imports: [ReactiveFormsModule, TranslocoPipe, Icon, Dialog, PasswordInput, SectionCard, TourAjuda],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="page">
      <header class="page-header">
        <div class="page-header__text">
          <h1>{{ 'minhaConta.titulo' | transloco }}</h1>
          <p class="text-muted">{{ 'minhaConta.subtitulo' | transloco }}</p>
        </div>
        <app-tour-ajuda tourId="minha-conta" [passos]="passosTour" [pronto]="carregado()" />
      </header>

      @if (erro()) {
        <p class="an-alert an-alert-danger" role="alert">{{ erro() }}</p>
      }
      @if (aviso()) {
        <p class="an-alert an-alert-success" role="status">{{ aviso() }}</p>
      }

      <div class="cards-grid">
        <div class="cards-col">
          <!-- Perfil -->
          <app-section-card cartao="perfil" [title]="'minhaConta.perfil.titulo' | transloco" [description]="'minhaConta.perfil.dica' | transloco"
                            [dirty]="nomeMudou()" [saving]="salvandoNome()" (save)="salvarNome()">
            <div class="an-field">
              <label class="an-field-label" for="conta-nome">{{ 'minhaConta.perfil.nome' | transloco }}</label>
              <input id="conta-nome" class="an-input" maxlength="120" autocomplete="name" [disabled]="!perfil()" [value]="nome()" (input)="nome.set($any($event.target).value)" />
            </div>
            <div class="an-field">
              <span class="an-field-label">{{ 'minhaConta.perfil.email' | transloco }}</span>
              <div class="profile-email">
                <span data-perfil-email>{{ perfil()?.email }}</span>
                @if (perfil(); as p) {
                  <span class="an-badge an-badge-dotted" [class.an-badge-success]="p.emailVerificado" [class.an-badge-warning]="!p.emailVerificado"
                        data-email-estado>
                    {{ (p.emailVerificado ? 'minhaConta.perfil.confirmado' : 'minhaConta.perfil.pendente') | transloco }}
                  </span>
                }
              </div>
              <div class="actions">
                @if (perfil() && !perfil()!.emailVerificado) {
                  <button class="an-btn an-btn-sm an-btn-secondary" type="button" [disabled]="reenviando()" (click)="reenviarConfirmacao()">
                    {{ 'minhaConta.perfil.reenviar' | transloco }}
                  </button>
                }
                <button class="an-btn an-btn-sm an-btn-secondary" type="button" data-trocar-email (click)="abrirTrocaEmail()">
                  {{ 'minhaConta.perfil.trocarEmail' | transloco }}
                </button>
              </div>
            </div>
          </app-section-card>

          <!-- Senha -->
          <app-section-card cartao="senha" [title]="'conta.trocar.titulo' | transloco" [description]="'conta.trocar.dica' | transloco" [editavel]="false">
            <div class="actions">
              <button class="an-btn an-btn-sm an-btn-secondary" type="button" data-trocar-senha (click)="abrirTrocaSenha()">
                {{ 'conta.trocar.titulo' | transloco }}
              </button>
            </div>
          </app-section-card>
        </div>
        <div class="cards-col">
          <!-- Verificação em duas etapas -->
          <app-section-card cartao="doisFatores" [title]="'minhaConta.doisFatores.titulo' | transloco" [editavel]="false">
            <span cardBadge>
              @if (status(); as s) {
                <span class="an-badge an-badge-dotted" [class.an-badge-success]="s.ativo" [class.an-badge-warning]="!s.ativo" data-2fa-estado>
                  {{ (s.ativo ? 'minhaConta.doisFatores.ligada' : 'minhaConta.doisFatores.desligada') | transloco }}
                </span>
              }
            </span>
            @if (status(); as s) {
              @if (s.ativo) {
                <p class="text-muted">{{ 'seguranca.ativada' | transloco: { n: s.codigosRecuperacaoRestantes } }}</p>
                <div class="actions">
                  <button class="an-btn an-btn-sm an-btn-secondary" type="button" data-desativar-2fa (click)="abrirDesativar()">
                    {{ 'seguranca.desativarTitulo' | transloco }}
                  </button>
                </div>
              } @else {
                <p class="text-muted">{{ 'seguranca.desativada' | transloco }}</p>
                <div class="actions">
                  <button class="an-btn an-btn-md an-btn-primary" type="button" data-ativar-2fa (click)="ativar()">{{ 'seguranca.ativar' | transloco }}</button>
                </div>
              }
            }
          </app-section-card>

          <!-- Avisos por e-mail -->
          <app-section-card cartao="avisos" [title]="'seguranca.avisosTitulo' | transloco" [description]="'seguranca.avisosDica' | transloco"
                            [dirty]="avisosMudaram()" [saving]="salvandoAvisos()" (save)="salvarAvisos()">
            @if (avisos(); as p) {
              <label class="check--inline">
                <input type="checkbox" [checked]="p.avisarConclusao" (change)="mudarAviso('avisarConclusao', $any($event.target).checked)" />
                {{ 'seguranca.avisarConclusao' | transloco }}
              </label>
              <label class="check--inline">
                <input type="checkbox" [checked]="p.resumoDiario" (change)="mudarAviso('resumoDiario', $any($event.target).checked)" />
                {{ 'seguranca.resumoDiario' | transloco }}
              </label>
              <label class="check--inline">
                <input type="checkbox" [checked]="p.dicasInicio" (change)="mudarAviso('dicasInicio', $any($event.target).checked)" />
                {{ 'seguranca.dicasInicio' | transloco }}
              </label>
            }
          </app-section-card>
        </div>

        <!-- Aparelhos -->
        <app-section-card class="cards-grid__wide" cartao="aparelhos" [title]="'conta.sessoes.titulo' | transloco" [description]="'conta.sessoes.dica' | transloco"
                          [editavel]="false">
          @if (sessoesErro()) {
            <p class="an-alert an-alert-danger" role="alert">{{ sessoesErro() }}</p>
          }
          <ul class="device-list" data-sessoes>
            @for (s of sessoes(); track s.id) {
              <li class="device" [attr.data-sessao]="s.atual ? 'atual' : 'outra'">
                <app-icon name="devices" [size]="20" />
                <span class="device__main">
                  <span class="device__title">
                    {{ s.dispositivo }}
                    @if (s.atual) {
                      <span class="an-badge an-badge-success">{{ 'conta.sessoes.esta' | transloco }}</span>
                    }
                  </span>
                  <span class="text-sm text-muted">{{ detalhe(s) }}</span>
                </span>
                @if (!s.atual) {
                  <button class="an-btn an-btn-sm an-btn-secondary" type="button" (click)="encerrar(s)">{{ 'conta.sessoes.encerrar' | transloco }}</button>
                }
              </li>
            }
          </ul>
          @if (sessoes().length > 1) {
            <div class="actions">
              <button class="an-btn an-btn-sm an-btn-secondary" type="button" (click)="encerrarOutras()">{{ 'conta.sessoes.encerrarOutras' | transloco }}</button>
            </div>
          }
        </app-section-card>
      </div>

      @if (dialogo() === 'senha') {
        <app-dialog [title]="'conta.trocar.titulo' | transloco" (closed)="fechar()">
          <form class="stack" [formGroup]="senhaForm" (ngSubmit)="trocarSenha()" novalidate data-form-senha>
            @if (dialogoErro()) {
              <p class="an-alert an-alert-danger" role="alert">{{ dialogoErro() }}</p>
            }
            <div class="an-field">
              <label class="an-field-label" for="senha-atual">{{ 'conta.senhaAtual' | transloco }}</label>
              <app-password-input inputId="senha-atual" formControlName="atual" autocomplete="current-password" />
            </div>
            <div class="an-field">
              <label class="an-field-label" for="senha-nova">{{ 'conta.senhaNova' | transloco }}</label>
              <app-password-input inputId="senha-nova" formControlName="nova" autocomplete="new-password" />
              <span class="an-field-hint">{{ 'conta.dicaSenha' | transloco }}</span>
            </div>
            <div class="an-field" [class.an-field-error]="repetidaDiferente()">
              <label class="an-field-label" for="senha-repetir">{{ 'conta.senhaRepetir' | transloco }}</label>
              <app-password-input inputId="senha-repetir" formControlName="repetir" autocomplete="new-password" />
              @if (repetidaDiferente()) {
                <span class="an-field-hint an-field-hint-error">{{ 'conta.senhasDiferentes' | transloco }}</span>
              }
            </div>
            <div class="actions dlg__inline-actions">
              <button class="an-btn an-btn-md an-btn-ghost" type="button" (click)="fechar()">{{ 'comum.cancelar' | transloco }}</button>
              <button class="an-btn an-btn-md an-btn-primary" type="submit" [disabled]="ocupado()">
                {{ (ocupado() ? 'conta.trocar.trocando' : 'conta.trocar.trocar') | transloco }}
              </button>
            </div>
          </form>
        </app-dialog>
      }

      @if (dialogo() === 'email') {
        <app-dialog [title]="'minhaConta.perfil.trocarEmail' | transloco" (closed)="fechar()">
          <form class="stack" [formGroup]="emailForm" (ngSubmit)="trocarEmail()" novalidate data-form-email>
            <p class="text-muted">{{ 'minhaConta.perfil.trocarDica' | transloco }}</p>
            @if (dialogoErro()) {
              <p class="an-alert an-alert-danger" role="alert">{{ dialogoErro() }}</p>
            }
            <div class="an-field">
              <label class="an-field-label" for="email-novo">{{ 'minhaConta.perfil.emailNovo' | transloco }}</label>
              <input id="email-novo" class="an-input" type="email" formControlName="novo" autocomplete="off" inputmode="email" />
            </div>
            <div class="an-field">
              <label class="an-field-label" for="email-senha">{{ 'seguranca.senha' | transloco }}</label>
              <app-password-input inputId="email-senha" formControlName="senha" autocomplete="current-password" />
            </div>
            <div class="actions dlg__inline-actions">
              <button class="an-btn an-btn-md an-btn-ghost" type="button" (click)="fechar()">{{ 'comum.cancelar' | transloco }}</button>
              <button class="an-btn an-btn-md an-btn-primary" type="submit" [disabled]="ocupado()">{{ 'minhaConta.perfil.enviarLink' | transloco }}</button>
            </div>
          </form>
        </app-dialog>
      }

      @if (dialogo() === '2fa') {
        <app-dialog [title]="'seguranca.desativarTitulo' | transloco" (closed)="fechar()">
          <form class="stack" [formGroup]="doisFatoresForm" (ngSubmit)="desativar()" novalidate data-form-2fa>
            <p class="text-muted">{{ 'seguranca.desativarDica' | transloco }}</p>
            @if (dialogoErro()) {
              <p class="an-alert an-alert-danger" role="alert">{{ dialogoErro() }}</p>
            }
            <div class="an-field">
              <label class="an-field-label" for="senha">{{ 'seguranca.senha' | transloco }}</label>
              <app-password-input inputId="senha" formControlName="senha" autocomplete="current-password" />
            </div>
            <div class="an-field">
              <label class="an-field-label" for="codigo">{{ 'seguranca.codigo' | transloco }}</label>
              <input id="codigo" class="an-input" type="text" formControlName="codigo" autocomplete="off"
                     [placeholder]="'seguranca.placeholderCodigo' | transloco" />
            </div>
            <div class="actions dlg__inline-actions">
              <button class="an-btn an-btn-md an-btn-ghost" type="button" (click)="fechar()">{{ 'comum.cancelar' | transloco }}</button>
              <button class="an-btn an-btn-md an-btn-primary" type="submit" [disabled]="ocupado()">
                {{ (ocupado() ? 'seguranca.desativando' : 'seguranca.desativar') | transloco }}
              </button>
            </div>
          </form>
        </app-dialog>
      }

      <p class="text-sm text-muted" data-contato>{{ 'minhaConta.ajuda' | transloco }} <a [href]="contatoHref()">{{ contatoEmail }}</a>.</p>
    </section>
  `,
})
export class AccountPage implements OnInit, TemAlteracoes {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly i18n = inject(TranslocoService);
  protected readonly contatoEmail = CONTATO_EMAIL;

  protected contatoHref(): string {
    return contatoLink(this.i18n.translate('contato.assunto'));
  }
  private readonly noticesApi = inject(NoticePreferencesApi);
  private readonly sessionsApi = inject(SessionsApi);
  private readonly fb = inject(NonNullableFormBuilder);

  protected readonly passosTour = PASSOS_TOUR;
  /** Perfil, duas etapas, aparelhos e avisos já chegaram (ou falharam): os cartões estão na tela. */
  protected readonly carregado = signal(false);
  protected readonly perfil = signal<Perfil | null>(null);
  protected readonly nome = signal('');
  protected readonly status = signal<TwoFactorStatus | null>(null);
  protected readonly sessoes = signal<SessaoAtiva[]>([]);
  protected readonly avisos = signal<PreferenciasAvisos | null>(null);
  private readonly avisosGravados = signal<PreferenciasAvisos | null>(null);
  protected readonly erro = signal('');
  protected readonly aviso = signal('');
  protected readonly sessoesErro = signal('');
  protected readonly salvandoNome = signal(false);
  protected readonly salvandoAvisos = signal(false);
  protected readonly reenviando = signal(false);
  protected readonly ocupado = signal(false);
  protected readonly dialogo = signal<'' | 'senha' | 'email' | '2fa'>('');
  protected readonly dialogoErro = signal('');

  protected readonly senhaForm = this.fb.group({
    atual: ['', Validators.required],
    nova: ['', [Validators.required, Validators.minLength(10)]],
    repetir: ['', Validators.required],
  });
  protected readonly emailForm = this.fb.group({
    novo: ['', [Validators.required, Validators.email]],
    senha: ['', Validators.required],
  });
  protected readonly doisFatoresForm = this.fb.group({
    senha: ['', Validators.required],
    codigo: ['', [Validators.required, Validators.maxLength(32)]],
  });

  protected readonly nomeMudou = computed(() => !!this.perfil() && this.nome().trim() !== this.perfil()!.nome && this.nome().trim().length > 0);
  protected readonly avisosMudaram = computed(() => {
    const a = this.avisos();
    const g = this.avisosGravados();
    return !!a && !!g && (a.avisarConclusao !== g.avisarConclusao || a.resumoDiario !== g.resumoDiario || a.dicasInicio !== g.dicasInicio);
  });

  async ngOnInit(): Promise<void> {
    await Promise.all([this.carregarPerfil(), this.carregarDoisFatores(), this.carregarSessoes(), this.carregarAvisos()]);
    this.carregado.set(true);
  }

  temAlteracoes(): boolean {
    return this.nomeMudou() || this.avisosMudaram();
  }

  // ------------------------------------------------------------------------------------------ perfil

  private async carregarPerfil(): Promise<void> {
    try {
      const perfil = await this.auth.profile();
      this.perfil.set(perfil);
      this.nome.set(perfil.nome);
    } catch (error) {
      this.erro.set((error as ApiError).detail);
    }
  }

  protected async salvarNome(): Promise<void> {
    this.erro.set('');
    this.aviso.set('');
    this.salvandoNome.set(true);
    try {
      const perfil = await this.auth.updateProfile(this.nome().trim());
      this.perfil.set(perfil);
      this.nome.set(perfil.nome);
      this.aviso.set(this.i18n.translate('minhaConta.perfil.salvo'));
    } catch (error) {
      this.erro.set((error as ApiError).detail);
    } finally {
      this.salvandoNome.set(false);
    }
  }

  protected async reenviarConfirmacao(): Promise<void> {
    this.erro.set('');
    this.aviso.set('');
    this.reenviando.set(true);
    try {
      await this.auth.resendVerification();
      this.aviso.set(this.i18n.translate('conta.banner.reenviado'));
    } catch (error) {
      this.erro.set((error as ApiError).detail);
    } finally {
      this.reenviando.set(false);
    }
  }

  // --------------------------------------------------------------------------------------- diálogos

  protected fechar(): void {
    this.dialogo.set('');
    this.dialogoErro.set('');
  }

  protected abrirTrocaSenha(): void {
    this.senhaForm.reset();
    this.dialogoErro.set('');
    this.dialogo.set('senha');
  }

  protected abrirTrocaEmail(): void {
    this.emailForm.reset();
    this.dialogoErro.set('');
    this.dialogo.set('email');
  }

  protected abrirDesativar(): void {
    this.doisFatoresForm.reset();
    this.dialogoErro.set('');
    this.dialogo.set('2fa');
  }

  protected repetidaDiferente(): boolean {
    const { nova, repetir } = this.senhaForm.getRawValue();
    return this.senhaForm.controls.repetir.touched && repetir !== nova;
  }

  protected async trocarSenha(): Promise<void> {
    const { atual, nova, repetir } = this.senhaForm.getRawValue();
    if (this.senhaForm.invalid || nova !== repetir) {
      this.senhaForm.markAllAsTouched();
      this.dialogoErro.set(this.i18n.translate(nova !== repetir ? 'conta.senhasDiferentes' : 'conta.dicaSenha'));
      return;
    }
    await this.noDialogo(async () => {
      await this.auth.changePassword(atual, nova);
      this.fechar();
      this.aviso.set(this.i18n.translate('conta.trocar.pronta'));
      await this.carregarSessoes();
    });
  }

  protected async trocarEmail(): Promise<void> {
    if (this.emailForm.invalid) {
      this.emailForm.markAllAsTouched();
      this.dialogoErro.set(this.i18n.translate('auth.login.emailInvalido'));
      return;
    }
    const { novo, senha } = this.emailForm.getRawValue();
    await this.noDialogo(async () => {
      await this.auth.requestEmailChange(novo.trim(), senha);
      this.fechar();
      this.aviso.set(this.i18n.translate('minhaConta.perfil.linkEnviado', { email: novo.trim() }));
    });
  }

  protected async desativar(): Promise<void> {
    if (this.doisFatoresForm.invalid) {
      this.doisFatoresForm.markAllAsTouched();
      this.dialogoErro.set(this.i18n.translate('seguranca.informe'));
      return;
    }
    const { senha, codigo } = this.doisFatoresForm.getRawValue();
    await this.noDialogo(async () => {
      this.status.set(await this.auth.disableTwoFactor(senha, codigo));
      this.fechar();
      this.aviso.set(this.i18n.translate('seguranca.desativadaAviso'));
    });
  }

  private async noDialogo(acao: () => Promise<void>): Promise<void> {
    this.dialogoErro.set('');
    this.aviso.set('');
    this.ocupado.set(true);
    try {
      await acao();
    } catch (error) {
      this.dialogoErro.set((error as ApiError).detail);
    } finally {
      this.ocupado.set(false);
    }
  }

  protected async ativar(): Promise<void> {
    await this.router.navigateByUrl('/minha-conta/ativar-2fa');
  }

  private async carregarDoisFatores(): Promise<void> {
    try {
      this.status.set(await this.auth.twoFactorStatus());
    } catch (error) {
      this.erro.set((error as ApiError).detail);
    }
  }

  // --------------------------------------------------------------------------------------- aparelhos

  protected detalhe(sessao: SessaoAtiva): string {
    const ip = ipAmigavel(sessao.ip);
    const quando = sessao.atual ? this.i18n.translate('conta.sessoes.agora') : tempoRelativo(sessao.ultimoAcesso);
    return ip ? `${ip} · ${quando}` : quando;
  }

  private async carregarSessoes(): Promise<void> {
    try {
      this.sessoes.set(await this.sessionsApi.list());
    } catch (error) {
      this.sessoesErro.set((error as ApiError).detail);
    }
  }

  protected async encerrar(sessao: SessaoAtiva): Promise<void> {
    this.sessoesErro.set('');
    try {
      await this.sessionsApi.end(sessao.id);
      await this.carregarSessoes();
    } catch (error) {
      this.sessoesErro.set((error as ApiError).detail);
    }
  }

  protected async encerrarOutras(): Promise<void> {
    this.sessoesErro.set('');
    try {
      await this.sessionsApi.endOthers();
      await this.carregarSessoes();
    } catch (error) {
      this.sessoesErro.set((error as ApiError).detail);
    }
  }

  // ----------------------------------------------------------------------------------------- avisos

  private async carregarAvisos(): Promise<void> {
    try {
      const p = await this.noticesApi.get();
      this.avisos.set(p);
      this.avisosGravados.set(p);
    } catch {
      // sem as preferências o cartão fica vazio e a tela segue
    }
  }

  protected mudarAviso(campo: keyof PreferenciasAvisos, valor: boolean): void {
    this.aviso.set('');
    const atual = this.avisos();
    if (atual) {
      this.avisos.set({ ...atual, [campo]: valor });
    }
  }

  protected async salvarAvisos(): Promise<void> {
    const atual = this.avisos();
    if (!atual) {
      return;
    }
    this.erro.set('');
    this.aviso.set('');
    this.salvandoAvisos.set(true);
    try {
      const gravado = await this.noticesApi.save(atual);
      this.avisos.set(gravado);
      this.avisosGravados.set(gravado);
      this.aviso.set(this.i18n.translate('seguranca.avisosSalvos'));
    } catch (error) {
      this.erro.set((error as ApiError).detail);
    } finally {
      this.salvandoAvisos.set(false);
    }
  }
}
