import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Assinatura, BillingApi } from '../core/api';
import { AuthService } from '../core/auth.service';
import { testI18n } from '../../testing/i18n';
import { SubscriptionPage } from './subscription-page';

const medidor = { usado: 1, limite: 50, percentual: 2, nivel: 'OK' as const };
const essencial = {
  codigo: 'ESSENCIAL', nome: 'Essencial', precoCentavos: 4900, clientesAtivos: 50, usuarios: 2, armazenamentoMb: 5120, precoComDescontoCentavos: null,
};
const profissional = {
  codigo: 'PROFISSIONAL', nome: 'Profissional', precoCentavos: 9900, clientesAtivos: 150, usuarios: 5, armazenamentoMb: 20480, precoComDescontoCentavos: null,
};

function assinatura(extra: Partial<Assinatura> = {}): Assinatura {
  return {
    status: 'TRIAL', liberada: true, plano: essencial, trialAte: '2026-11-02T15:00:00Z', diasDeTrial: 14, proximoVencimento: null,
    uso: { clientes: medidor, usuarios: medidor, armazenamento: medidor, competencia: '2026-10' }, planos: [essencial],
    eventos: [], temGateway: false, fundador: false, documentoCobranca: null, pagamentoDisponivel: true, desconto: null, ...extra,
  };
}

/** Um escritório fundador: 50% em qualquer plano, e a tela recebe o preço que ele paga ao lado do da tabela. */
function fundador(extra: Partial<Assinatura> = {}): Assinatura {
  const comDesconto = (p: typeof essencial) => ({ ...p, precoComDescontoCentavos: Math.round(p.precoCentavos / 2) });
  return assinatura({
    fundador: true, plano: comDesconto(essencial), planos: [comDesconto(essencial), comDesconto(profissional)],
    desconto: { percentual: 50, meses: 12, ate: null, vigente: true }, ...extra,
  });
}

/** Só os dígitos: o CurrencyPipe usa o formato do locale registrado, e nos testes ele não é o pt-BR do app. */
const digitos = (e: Element) => e.textContent!.replace(/\D/g, '');
/** Espaços normais: o Intl põe um espaço sem quebra entre "R$" e o valor. */
const limpo = (e: Element) => e.textContent!.replace(/\s+/g, ' ').trim();

describe('SubscriptionPage', () => {
  beforeAll(() => {
    // o jsdom não implementa o <dialog> modal; o suficiente para abrir e fechar
    const dialogo = HTMLDialogElement.prototype;
    dialogo.showModal ??= function (this: HTMLDialogElement) {
      this.setAttribute('open', '');
    };
    dialogo.close ??= function (this: HTMLDialogElement) {
      this.removeAttribute('open');
      this.dispatchEvent(new Event('close'));
    };
  });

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
            changePlan: async (plano: string) => {
              chamadas.push('trocar:' + plano);
              return atual;
            },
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

  it('com os limites de usuários e armazenamento ligados, mostra os três medidores e os limites de cada plano (ADR 0040)', async () => {
    await abrir(assinatura({ planos: [essencial, profissional] }));

    expect(root().querySelectorAll('.usage').length).toBe(3);
    expect(root().textContent).toContain('Até 2 usuários');
    expect(root().textContent).toContain('5 GB de armazenamento');
    expect(root().textContent).not.toContain('sem limite');
  });

  it('sem esses limites (o padrão), mostra só o medidor de clientes e não fala de usuários nem de armazenamento nos planos (ADR 0040)', async () => {
    const semLimite = { codigo: 'ESSENCIAL', nome: 'Essencial', precoCentavos: 4900, clientesAtivos: 50, precoComDescontoCentavos: null };
    const outro = { codigo: 'PROFISSIONAL', nome: 'Profissional', precoCentavos: 9900, clientesAtivos: 150, precoComDescontoCentavos: null };
    await abrir(assinatura({ plano: semLimite, planos: [semLimite, outro], uso: { clientes: medidor, competencia: '2026-10' } }));

    expect(root().querySelectorAll('.usage').length).toBe(1);
    expect(root().textContent).not.toContain('Armazenamento');
    expect(root().textContent).not.toContain('GB de armazenamento');
    expect(root().querySelectorAll('.plan').length).toBe(2);
    expect(root().querySelectorAll('.plan__list').length).toBe(2);
    expect(root().textContent).not.toContain('sem limite'); // não promete nada: só deixa de mostrar
    expect(root().textContent).not.toContain('usuários');
    root().querySelectorAll('.plan__list').forEach((lista) => expect(lista.querySelectorAll('li').length).toBe(1)); // só o limite de clientes
  });

  it('mostra o selo de fundador', async () => {
    await abrir(assinatura({ fundador: true }));

    expect(q('[data-fundador]')).not.toBeNull();
  });

  it('quem não é fundador não vê aviso de desconto nem preço riscado', async () => {
    await abrir(assinatura({ planos: [essencial, profissional] }));

    expect(q('[data-desconto]')).toBeNull();
    expect(root().querySelectorAll('[data-preco-tabela]').length).toBe(0);
    expect(Array.from(root().querySelectorAll('[data-preco-final]')).map(digitos)).toEqual(['4900', '9900']);
  });

  it('fundador vê o aviso do desconto e, em cada plano, o preço de tabela riscado ao lado do que paga', async () => {
    await abrir(fundador());

    expect(q('[data-desconto]')!.textContent).toContain('Desconto de fundador: 50%');
    expect(q('[data-desconto]')!.textContent).toContain('12 meses, contados a partir da primeira cobrança');
    expect(Array.from(root().querySelectorAll('[data-preco-tabela]')).map(digitos)).toEqual(['4900', '9900']);
    expect(Array.from(root().querySelectorAll('[data-preco-final]')).map(digitos)).toEqual(['2450', '4950']);
  });

  it('com a primeira cobrança feita, o aviso diz até quando vale o desconto', async () => {
    await abrir(fundador({ desconto: { percentual: 50, meses: 12, ate: '2027-11-02T03:00:00Z', vigente: true } }));

    expect(q('[data-desconto]')!.textContent).toContain('até 02/11/2027');
  });

  it('desconto que acabou avisa que o preço voltou ao da tabela', async () => {
    await abrir(assinatura({ fundador: true, desconto: { percentual: 50, meses: 12, ate: '2027-11-02T03:00:00Z', vigente: false } }));

    expect(q('[data-desconto]')!.textContent).toContain('O desconto acabou em 02/11/2027');
  });

  it('"Escolher" abre a confirmação com o valor e só troca depois de confirmar', async () => {
    await abrir(fundador());

    const escolher = Array.from(root().querySelectorAll<HTMLButtonElement>('.plan button')).find((b) => b.textContent!.includes('Escolher'))!;
    escolher.click();
    await tick();

    expect(chamadas).toEqual([]); // nada trocou ainda
    expect(limpo(q('[data-troca-texto]')!)).toContain('R$ 49,50 por mês');
    expect(limpo(q('[data-troca-texto]')!)).toContain('nada é cobrado agora'); // ainda sem assinatura
    expect(limpo(q('[data-troca-desconto]')!)).toContain('50%');
    expect(limpo(q('[data-troca-desconto]')!)).toContain('R$ 99,00');

    q<HTMLButtonElement>('#confirmar-troca')!.click();
    await tick();

    expect(chamadas).toEqual(['trocar:PROFISSIONAL']);
    expect(q('#confirmar-troca')).toBeNull();
    expect(root().textContent).toContain('Plano trocado para Profissional');
  });

  it('já com assinatura a confirmação avisa que muda a cobrança; cancelar não troca nada', async () => {
    await abrir(fundador({ temGateway: true, documentoCobranca: '11.222.333/0001-81' }));

    Array.from(root().querySelectorAll<HTMLButtonElement>('.plan button')).find((b) => b.textContent!.includes('Escolher'))!.click();
    await tick();
    expect(q('[data-troca-texto]')!.textContent).toContain('a partir da próxima fatura');

    const cancelar = Array.from(root().querySelectorAll<HTMLButtonElement>('app-dialog button')).find((b) => b.textContent!.includes('Cancelar'))!;
    cancelar.click();
    await tick();

    expect(chamadas).toEqual([]);
    expect(q('#confirmar-troca')).toBeNull();
  });
});
