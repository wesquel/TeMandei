import { HttpClient } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { Observable, firstValueFrom } from 'rxjs';
import { ApiError, toApiError } from './api-error';

/** ANONIMO = sem sessão; os demais vêm da API (OK = login completo). */
export type AuthStatus = 'ANONIMO' | 'MFA_REQUIRED' | 'MFA_SETUP_REQUIRED' | 'OK';

export interface Usuario {
  id: string;
  escritorioId: string;
  nome: string;
  email: string;
  papel: 'ADMIN' | 'COLAB';
}

interface SessionResponse {
  status: Exclude<AuthStatus, 'ANONIMO'>;
  usuario: Usuario;
}

export interface TwoFactorSetup {
  segredo: string;
  otpauthUri: string;
}

export interface RegisterData {
  nomeEscritorio: string;
  nome: string;
  email: string;
  senha: string;
}

const HOME_BY_STATUS: Record<AuthStatus, string> = {
  ANONIMO: '/entrar',
  MFA_REQUIRED: '/verificacao',
  MFA_SETUP_REQUIRED: '/ativar-2fa',
  OK: '/',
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

  async register(data: RegisterData): Promise<void> {
    this.apply(await this.call(this.http.post<SessionResponse>('/api/auth/register', data)));
  }

  async login(email: string, senha: string): Promise<void> {
    this.apply(await this.call(this.http.post<SessionResponse>('/api/auth/login', { email, senha })));
  }

  async verify(codigo: string): Promise<void> {
    this.apply(await this.call(this.http.post<SessionResponse>('/api/auth/2fa/verify', { codigo })));
  }

  setupTwoFactor(): Promise<TwoFactorSetup> {
    return this.call(this.http.post<TwoFactorSetup>('/api/auth/2fa/setup', {}));
  }

  /** Confirma o 2FA e devolve os códigos de recuperação (mostrados uma única vez). */
  async confirmTwoFactor(codigo: string): Promise<string[]> {
    const response = await this.call(
      this.http.post<{ status: 'OK'; codigosRecuperacao: string[] }>('/api/auth/2fa/confirm', { codigo }),
    );
    // Só marca a sessão como completa; a tela decide quando seguir, depois de mostrar os códigos.
    this.status.set(response.status);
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
