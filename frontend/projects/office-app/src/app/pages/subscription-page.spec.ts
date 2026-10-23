import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Assinatura, BillingApi } from '../core/api';
import { AuthService } from '../core/auth.service';
import { testI18n } from '../../testing/i18n';
import { SubscriptionPage } from './subscription-page';

const medidor = { usado: 1, limite: 50, percentual: 2, nivel: 'OK' as const };
const essencial = { codigo: 'ESSENCIAL', nome: 'Essencial', precoCentavos: 4900, clientesAtivos: 50, usuarios: 2, armazenamentoMb: 5120 };

function assinatura(extra: Partial<Assinatura> = {}): Assinatura {
  return {
    status: 'TRIAL', liberada: true, plano: essencial, trialAte: '2026-11-02T15:00:00Z', diasDeTrial: 14, proximoVencimento: null,
    uso: { clientes: medidor, usuarios: medidor, armazenamento: medidor, competencia: '2026-10' }, planos: [essencial],
    eventos: [], temGateway: false, fundador: false, documentoCobranca: null, pagamentoDisponivel: true, ...extra,
  };
}

describe('SubscriptionPage', () => {
  let fixture: ComponentFixture<SubscriptionPage>;
  let atual: Assinatura;
  const chamadas: string[] = [];

  const root = () => fixture.nativeElement as HTMLElement;
  const q = <T extends HTMLElement>(selector: string) => root().querySelector<T>(selector);
  const tick = async () => {
    await fixture.whenStable();
    fixture.detectChanges();
  };

  async function abrir(a: Assinatura, papel: 'ADMIN' | 'COLAB' = 'ADMIN'): Promise<void> {
    atual = a;
    TestBed.configureTestingModule({
      imports: [SubscriptionPage, testI18n()],
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: { usuario: signal({ papel }) } },
        {
          provide: BillingApi,
          useValue: {
            get: async () => atual,
            saveBillingData: async (documento: string) => {
              chamadas.push('documento:' + documento);
              atual = { ...atual, documentoCobranca: documento };
              return atual;
            },
            subscribe: async (plano: string) => {
              chamadas.push('assinar:' + plano);
              atual = { ...atual, temGateway: true };
              return atual;
            },
            refresh: async () => {
              chamadas.push('atualizar');
              atual = { ...atual, status: 'ATIVA' };
              return atual;
            },
            invoiceUrl: async () => ({ url: 'https://sandbox.asaas.com/i/abc' }),
            changePlan: async () => atual,
            resubscribe: async () => atual,
          },
        },
      ],
    });
    fixture = TestBed.createComponent(SubscriptionPage);
    fixture.detectChanges();
    await tick();
  }

  beforeEach(() => {
    chamadas.length = 0;
  });

  it('no teste grátis pede o CPF/CNPJ antes de oferecer o botão de assinar', async () => {
    await abrir(assinatura());

    expect(q('[data-pagamento="dados"]')).not.toBeNull();
    expect(q('#assinar')).toBeNull();

    const campo = q<HTMLInputElement>('#documento')!;
    campo.value = '11.222.333/0001-81';
    campo.dispatchEvent(new Event('input'));
    await tick();
    q<HTMLButtonElement>('[data-pagamento="dados"] button[type="submit"]')!.click();
    await tick();

    expect(chamadas).toEqual(['documento:11.222.333/0001-81']);
    expect(q('#assinar')!.textContent).toContain('Essencial');
    expect(q('[data-pagamento="dados"]')!.textContent).toContain('02/11/2026');
  });

  it('assinar cria a assinatura e troca o cartão pelos botões da fatura', async () => {
    await abrir(assinatura({ documentoCobranca: '11.222.333/0001-81' }));

    q<HTMLButtonElement>('#assinar')!.click();
    await tick();

    expect(chamadas).toEqual(['assinar:ESSENCIAL']);
    expect(q('[data-pagamento="fatura"]')).not.toBeNull();
    expect(q('#abrir-fatura')).not.toBeNull();
    expect(q('#ja-paguei')).not.toBeNull();
  });

  it('"já paguei" consulta o Asaas e mostra a assinatura ativa', async () => {
    await abrir(assinatura({ status: 'ATRASADA', liberada: false, temGateway: true, documentoCobranca: '11.222.333/0001-81' }));
    expect(q('.an-alert-warning')!.textContent).toContain('Pagamento em atraso');
    expect(q('#abrir-fatura')!.className).toContain('an-btn-primary');

    q<HTMLButtonElement>('#ja-paguei')!.click();
    await tick();

    expect(chamadas).toEqual(['atualizar']);
    expect(root().textContent).toContain('Ativa');
  });

  it('o teste que acabou sem assinatura tem aviso próprio e pede os dados para assinar', async () => {
    await abrir(assinatura({ status: 'ATRASADA', liberada: false, trialAte: '2026-10-05T15:00:00Z', diasDeTrial: null }));

    expect(q('.an-alert-warning')!.textContent).toContain('O teste grátis terminou');
    expect(q('[data-pagamento="dados"]')).not.toBeNull();
  });

  it('cancelada: pede o CPF/CNPJ e manda escolher o plano; sem botão de assinar do cartão', async () => {
    await abrir(assinatura({ status: 'CANCELADA', liberada: false, temGateway: true, documentoCobranca: '11.222.333/0001-81' }));

    expect(q('[data-pagamento="dados"]')).not.toBeNull();
    expect(q('#assinar')).toBeNull();
    expect(q('[data-pagamento="dados"]')!.textContent).toContain('escolha um plano abaixo');
  });

  it('sem a chave do Asaas avisa que o pagamento não está disponível neste ambiente', async () => {
    await abrir(assinatura({ pagamentoDisponivel: false }));

    expect(q('[data-pagamento="indisponivel"]')).not.toBeNull();
    expect(q('#documento')).toBeNull();
  });

  it('quem não é administrador só consulta: nenhum cartão de pagamento', async () => {
    await abrir(assinatura(), 'COLAB');

    expect(q('[data-pagamento]')).toBeNull();
    expect(root().textContent).toContain('Só administradores trocam de plano');
  });

  it('mostra o selo de fundador', async () => {
    await abrir(assinatura({ fundador: true }));

    expect(q('[data-fundador]')).not.toBeNull();
  });
});
