import { HttpClient } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { Observable, firstValueFrom } from 'rxjs';
import { ApiError, toApiError } from './api-error';

/** ANONIMO = sem sessão; os demais vêm da API (OK = login completo). */
export type AuthStatus = 'ANONIMO' | 'MFA_REQUIRED' | 'OK';

export interface Usuario {
  id: string;
  escritorioId: string;
  nome: string;
  email: string;
  papel: 'ADMIN' | 'COLAB';
  /** O dono confirmou o e-mail pelo link? Até lá o sistema não manda avisos para ele. */
  emailVerificado: boolean;
}

interface SessionResponse {
  status: Exclude<AuthStatus, 'ANONIMO'>;
  usuario: Usuario;
}

export interface TwoFactorSetup {
  segredo: string;
  otpauthUri: string;
}

/** Estado do 2FA da conta (tela de Segurança). */
export interface TwoFactorStatus {
  ativo: boolean;
  codigosRecuperacaoRestantes: number;
}

/** O perfil de quem está logado. */
export interface Perfil {
  nome: string;
  email: string;
  emailVerificado: boolean;
  papel: 'ADMIN' | 'COLAB';
}

export interface RegisterData {
  nomeEscritorio: string;
  nome: string;
  email: string;
  senha: string;
  /** Código de fundador (opcional): dá o teste grátis mais longo. */
  codigoFundador?: string;
}

const HOME_BY_STATUS: Record<AuthStatus, string> = {
  ANONIMO: '/entrar',
  MFA_REQUIRED: '/verificacao',
  OK: '/hoje',
};

/**
 * Estado de autenticação do painel. A sessão fica em cookie HttpOnly (o JavaScript nunca vê o
 * identificador); o token CSRF vem no cookie XSRF-TOKEN e o HttpClient o repassa no cabeçalho.
 */
@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly http = inject(HttpClient);

  readonly status = signal<AuthStatus>('ANONIMO');
  readonly usuario = signal<Usuario | null>(null);
  readonly homeUrl = computed(() => HOME_BY_STATUS[this.status()]);

  /** Chamado na inicialização: obtém o cookie CSRF e descobre se já existe sessão. */
  async bootstrap(): Promise<void> {
    try {
      await firstValueFrom(this.http.get('/api/auth/csrf', { responseType: 'text' }));
      this.apply(await firstValueFrom(this.http.get<SessionResponse>('/api/auth/me')));
    } catch {
      this.reset();
    }
  }

  /** Agora o cadastro é só para quem tem código de fundador? (Público: a tela de cadastro mostra o campo e o aviso certos.) */
  async signupStatus(): Promise<{ exigeCodigoFundador: boolean }> {
    return firstValueFrom(this.http.get<{ exigeCodigoFundador: boolean }>('/api/public/cadastro'));
  }

  async register(data: RegisterData): Promise<void> {
    this.apply(await this.call(this.http.post<SessionResponse>('/api/auth/register', data)));
  }

  async login(email: string, senha: string): Promise<void> {
    this.apply(await this.call(this.http.post<SessionResponse>('/api/auth/login', { email, senha })));
  }

  /** Aceita um convite: define nome e senha e já entra com a conta nova. */
  async acceptInvite(token: string, nome: string, senha: string): Promise<void> {
    this.apply(await this.call(this.http.post<SessionResponse>(`/api/convites/${token}/aceitar`, { nome, senha })));
  }

  // ------------------------------------------------------------------ senha e e-mail

  /** Sempre dá certo (a resposta é a mesma exista a conta ou não). */
  forgotPassword(email: string): Promise<void> {
    return this.call(this.http.post<void>('/api/auth/senha/esqueci', { email }));
  }

  checkResetToken(token: string): Promise<void> {
    return this.call(this.http.get<void>(`/api/auth/senha/redefinir/${token}`));
  }

  resetPassword(token: string, senha: string): Promise<void> {
    return this.call(this.http.post<void>(`/api/auth/senha/redefinir/${token}`, { senha }));
  }

  changePassword(senhaAtual: string, senhaNova: string): Promise<void> {
    return this.call(this.http.post<void>('/api/auth/senha/alterar', { senhaAtual, senhaNova }));
  }

  /** Confirma o e-mail; se a pessoa já está logada, atualiza o aviso do painel. */
  async verifyEmail(token: string): Promise<void> {
    await this.call(this.http.post<void>(`/api/auth/email/verificar/${token}`, {}));
    if (this.status() === 'OK') {
      await this.refresh();
    }
  }

  resendVerification(): Promise<void> {
    return this.call(this.http.post<void>('/api/auth/email/reenviar', {}));
  }

  profile(): Promise<Perfil> {
    return this.call(this.http.get<Perfil>('/api/conta/perfil'));
  }

  /** Muda o nome e atualiza o menu (a sessão em uso já leva o nome novo). */
  async updateProfile(nome: string): Promise<Perfil> {
    const perfil = await this.call(this.http.put<Perfil>('/api/conta/perfil', { nome }));
    await this.refresh();
    return perfil;
  }

  /** O link de confirmação vai para o endereço NOVO; o da conta só muda quando ele for aberto. */
  requestEmailChange(novoEmail: string, senha: string): Promise<void> {
    return this.call(this.http.post<void>('/api/conta/email', { novoEmail, senha }));
  }

  confirmEmailChange(token: string): Promise<void> {
    return this.call(this.http.post<void>(`/api/auth/email/trocar/${token}`, {}));
  }

  /** Relê a sessão no servidor (por exemplo, depois de confirmar o e-mail em outra aba). */
  async refresh(): Promise<void> {
    try {
      this.apply(await firstValueFrom(this.http.get<SessionResponse>('/api/auth/me')));
    } catch {
      // a sessão pode ter caído; o interceptor cuida disso na próxima chamada
    }
  }

  async verify(codigo: string): Promise<void> {
    this.apply(await this.call(this.http.post<SessionResponse>('/api/auth/2fa/verify', { codigo })));
  }

  twoFactorStatus(): Promise<TwoFactorStatus> {
    return this.call(this.http.get<TwoFactorStatus>('/api/auth/2fa/status'));
  }

  /** Desativar exige a senha e um código válido (do aplicativo ou de recuperação). */
  disableTwoFactor(senha: string, codigo: string): Promise<TwoFactorStatus> {
    return this.call(this.http.post<TwoFactorStatus>('/api/auth/2fa/disable', { senha, codigo }));
  }

  setupTwoFactor(): Promise<TwoFactorSetup> {
    return this.call(this.http.post<TwoFactorSetup>('/api/auth/2fa/setup', {}));
  }

  /** Confirma o 2FA e devolve os códigos de recuperação (mostrados uma única vez). */
  async confirmTwoFactor(codigo: string): Promise<string[]> {
    const response = await this.call(
      this.http.post<{ status: 'OK'; codigosRecuperacao: string[] }>('/api/auth/2fa/confirm', { codigo }),
    );
    return response.codigosRecuperacao;
  }

  async logout(): Promise<void> {
    try {
      await firstValueFrom(this.http.post('/api/auth/logout', {}));
    } finally {
      this.reset();
    }
  }

  /** Chamado pelo interceptor quando uma requisição volta 401 no meio do uso. */
  expire(): void {
    this.reset();
  }

  private apply(response: SessionResponse): void {
    this.usuario.set(response.usuario);
    this.status.set(response.status);
  }

  private reset(): void {
    this.usuario.set(null);
    this.status.set('ANONIMO');
  }

  private async call<T>(request: Observable<T>): Promise<T> {
    try {
      return await firstValueFrom(request);
    } catch (error) {
      throw toApiError(error) satisfies ApiError;
    }
  }
}
