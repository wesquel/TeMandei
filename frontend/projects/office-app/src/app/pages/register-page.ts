import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { ApiError } from '../core/api-error';
import { PasswordInput } from '../shared/password-input';
import { senhasIguais } from '../shared/password-match';
import { AuthService } from '../core/auth.service';
import { AuthBrand, AuthPoints } from '../shared/auth-layout';
import { Icon } from '@design/icon';

type Campo = 'nomeEscritorio' | 'nome' | 'email' | 'senha' | 'codigoFundador';

@Component({
  selector: 'app-register-page',
  imports: [ReactiveFormsModule, RouterLink, TranslocoPipe, AuthBrand, AuthPoints, Icon, PasswordInput],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main class="auth-page">
      <app-auth-brand />
      <form class="an-card auth-card" [formGroup]="form" (ngSubmit)="criar()" novalidate>
        <header class="auth-card__header">
          <h1>{{ 'auth.cadastro.titulo' | transloco }}</h1>
          <p class="text-muted">{{ 'auth.cadastro.subtitulo' | transloco }}</p>
        </header>

        @if (exigeCodigo()) {
          <p class="an-alert an-alert-info" data-cadastro-fechado>
            <span>
              {{ 'auth.cadastro.fechado' | transloco }}
              <a href="https://temandei.com.br/#lista" target="_blank" rel="noopener">{{ 'auth.cadastro.pedirCodigo' | transloco }}</a>
            </span>
          </p>
        }
        @if (erro()) {
          <p class="an-alert an-alert-danger" role="alert">{{ erro() }}</p>
        }

        <div class="an-field" [class.an-field-error]="invalido('nomeEscritorio')">
          <label class="an-field-label" for="nomeEscritorio">{{ 'auth.cadastro.nomeEscritorio' | transloco }}</label>
          <input id="nomeEscritorio" class="an-input" type="text" formControlName="nomeEscritorio"
                 autocomplete="organization" autofocus />
          @if (invalido('nomeEscritorio')) {
            <span class="an-field-hint an-field-hint-error">{{ mensagem('nomeEscritorio', 'auth.cadastro.nomeEscritorioObrigatorio') }}</span>
          }
        </div>

        <div class="an-field" [class.an-field-error]="invalido('nome')">
          <label class="an-field-label" for="nome">{{ 'auth.cadastro.seuNome' | transloco }}</label>
          <input id="nome" class="an-input" type="text" formControlName="nome" autocomplete="name" />
          @if (invalido('nome')) {
            <span class="an-field-hint an-field-hint-error">{{ mensagem('nome', 'auth.cadastro.nomeObrigatorio') }}</span>
          }
        </div>

        <div class="an-field" [class.an-field-error]="invalido('email')">
          <label class="an-field-label" for="email">{{ 'auth.cadastro.email' | transloco }}</label>
          <div class="an-input-wrap">
            <app-icon name="mail" />
            <input id="email" class="an-input" type="email" formControlName="email"
                 autocomplete="username" inputmode="email" />
          </div>
          @if (invalido('email')) {
            <span class="an-field-hint an-field-hint-error">{{ mensagem('email', 'auth.cadastro.emailInvalido') }}</span>
          }
        </div>

        <div class="an-field" [class.an-field-error]="invalido('senha')">
          <label class="an-field-label" for="senha">{{ 'auth.cadastro.senha' | transloco }}</label>
          <span class="an-field-hint">{{ 'auth.cadastro.dicaSenha' | transloco }}</span>
          <app-password-input inputId="senha" formControlName="senha" autocomplete="new-password" [icon]="true" />
          @if (invalido('senha')) {
            <span class="an-field-hint an-field-hint-error">{{ mensagem('senha', 'auth.cadastro.senhaCurta') }}</span>
          }
        </div>

        <div class="an-field" [class.an-field-error]="diferentes()">
          <label class="an-field-label" for="repetir">{{ 'auth.cadastro.repetirSenha' | transloco }}</label>
          <app-password-input inputId="repetir" formControlName="repetir" autocomplete="new-password" [icon]="true" />
          @if (diferentes()) {
            <span class="an-field-hint an-field-hint-error" role="alert">{{ 'conta.senhasDiferentes' | transloco }}</span>
          }
        </div>

        @if (mostrarCodigo()) {
          <div class="an-field" [class.an-field-error]="invalido('codigoFundador')">
            <label class="an-field-label" for="codigoFundador">{{ 'auth.cadastro.codigoFundador' | transloco }}</label>
            <span class="an-field-hint">{{ 'auth.cadastro.codigoFundadorDica' | transloco }}</span>
            <input id="codigoFundador" class="an-input" type="text" formControlName="codigoFundador" autocomplete="off"
                   autocapitalize="characters" spellcheck="false" maxlength="60" />
            @if (invalido('codigoFundador')) {
              <span class="an-field-hint an-field-hint-error" role="alert">{{ mensagem('codigoFundador', form.controls.codigoFundador.value ? 'auth.cadastro.codigoFundadorInvalido' : 'auth.cadastro.codigoFundadorObrigatorio') }}</span>
            }
          </div>
        } @else {
          <button class="link-btn" type="button" id="tenho-codigo" (click)="mostrarCodigo.set(true)">{{ 'auth.cadastro.tenhoCodigo' | transloco }}</button>
        }

        <button class="an-btn an-btn-md an-btn-primary an-btn-block" type="submit" [disabled]="enviando()">
          {{ (enviando() ? 'auth.cadastro.criando' : 'auth.cadastro.criar') | transloco }}
        </button>

        <p class="text-sm text-muted">
          {{ 'auth.cadastro.jaTemConta' | transloco }}
          <a routerLink="/entrar">{{ 'auth.cadastro.entrar' | transloco }}</a>
        </p>
      </form>
      <app-auth-points />
    </main>
  `,
})
export class RegisterPage implements OnInit {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly i18n = inject(TranslocoService);
  private readonly route = inject(ActivatedRoute);

  /** O convite de fundador chega como `/cadastrar?fundador=CODIGO`: o campo já abre preenchido. */
  private readonly codigoDoLink = this.route.snapshot.queryParamMap.get('fundador') ?? '';
  protected readonly mostrarCodigo = signal(this.codigoDoLink !== '');
  /** O cadastro está fechado (só com código de fundador)? Quem decide é o servidor; a tela só acompanha. */
  protected readonly exigeCodigo = signal(false);

  protected readonly form = inject(NonNullableFormBuilder).group({
    nomeEscritorio: ['', [Validators.required, Validators.maxLength(120)]],
    nome: ['', [Validators.required, Validators.maxLength(120)]],
    email: ['', [Validators.required, Validators.email]],
    senha: ['', [Validators.required, Validators.minLength(10), Validators.maxLength(128)]],
    repetir: ['', Validators.required],
    codigoFundador: [this.codigoDoLink.slice(0, 60), [Validators.maxLength(60)]],
  }, { validators: senhasIguais });
  protected readonly erro = signal('');
  protected readonly enviando = signal(false);
  /** Mensagens por campo devolvidas pelo servidor (ex.: senha comum demais). */
  private readonly errosDoServidor = signal<Partial<Record<Campo, string>>>({});

  async ngOnInit(): Promise<void> {
    try {
      this.fecharSemCodigo((await this.auth.signupStatus()).exigeCodigoFundador);
    } catch {
      // sem a resposta, a tela fica como no cadastro aberto; o servidor recusa do mesmo jeito se o código faltar
    }
  }

  /** Com o cadastro fechado o campo do código aparece de cara e passa a ser obrigatório. */
  private fecharSemCodigo(fechado: boolean): void {
    this.exigeCodigo.set(fechado);
    const campo = this.form.controls.codigoFundador;
    if (fechado) {
      this.mostrarCodigo.set(true);
      campo.addValidators(Validators.required);
    } else {
      campo.removeValidators(Validators.required);
    }
    campo.updateValueAndValidity();
  }

  /** A confirmação só reclama depois de a pessoa passar por ela (ou de tentar enviar), e some assim que as senhas batem. */
  protected diferentes(): boolean {
    const repetir = this.form.controls.repetir;
    return repetir.touched && (repetir.invalid || this.form.hasError('senhasDiferentes'));
  }

  protected invalido(campo: Campo): boolean {
    const control = this.form.controls[campo];
    return (control.invalid && control.touched) || !!this.errosDoServidor()[campo];
  }

  /** O texto do servidor (já em português) tem prioridade sobre o texto padrão do campo. */
  protected mensagem(campo: Campo, chavePadrao: string): string {
    return this.errosDoServidor()[campo] ?? this.t(chavePadrao);
  }

  protected async criar(): Promise<void> {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    this.erro.set('');
    this.errosDoServidor.set({});
    this.enviando.set(true);
    try {
      const { codigoFundador, repetir, ...dados } = this.form.getRawValue();
      await this.auth.register(this.mostrarCodigo() && codigoFundador.trim() ? { ...dados, codigoFundador: codigoFundador.trim() } : dados);
      await this.router.navigateByUrl(this.auth.homeUrl());
    } catch (error) {
      const apiError = error as ApiError;
      if (apiError.code === 'SENHA_FRACA') {
        this.errosDoServidor.set({ senha: apiError.detail });
      } else if (apiError.code === 'CODIGO_FUNDADOR_INVALIDO' || apiError.code === 'CADASTRO_FECHADO') {
        if (apiError.code === 'CADASTRO_FECHADO') {
          this.fecharSemCodigo(true);
        }
        this.mostrarCodigo.set(true);
        this.errosDoServidor.set({ codigoFundador: apiError.detail });
      } else if (apiError.code === 'EMAIL_JA_CADASTRADO') {
        this.errosDoServidor.set({ email: apiError.detail });
      } else if (apiError.code === 'DADOS_INVALIDOS') {
        this.errosDoServidor.set(apiError.campos as Partial<Record<Campo, string>>);
      } else {
        this.erro.set(apiError.detail);
      }
    } finally {
      this.enviando.set(false);
    }
  }

  private t(key: string): string {
    return this.i18n.translate(key);
  }
}
