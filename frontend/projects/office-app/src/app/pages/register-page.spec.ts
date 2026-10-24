import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { AuthService, RegisterData } from '../core/auth.service';
import { testI18n } from '../../testing/i18n';
import { RegisterPage } from './register-page';

describe('RegisterPage', () => {
  let fixture: ComponentFixture<RegisterPage>;
  const enviados: RegisterData[] = [];

  const root = () => fixture.nativeElement as HTMLElement;
  const q = <T extends HTMLElement>(selector: string) => root().querySelector<T>(selector);
  const tick = async () => {
    await fixture.whenStable();
    fixture.detectChanges();
  };
  const digitar = async (selector: string, valor: string) => {
    const el = q<HTMLInputElement>(selector)!;
    el.value = valor;
    el.dispatchEvent(new Event('input'));
    await tick();
  };
  const preencher = async () => {
    await digitar('#nomeEscritorio', 'Escritório Silva');
    await digitar('#nome', 'Ana Silva');
    await digitar('#email', 'ana@silva.com');
    await digitar('#senha', 'Cafe-com-leite-2026');
    await digitar('#repetir', 'Cafe-com-leite-2026');
  };

  async function abrir(exigeCodigoFundador: boolean | 'falha', fundador = ''): Promise<void> {
    TestBed.configureTestingModule({
      imports: [RegisterPage, testI18n()],
      providers: [
        provideRouter([]),
        { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: convertToParamMap(fundador ? { fundador } : {}) } } },
        {
          provide: AuthService,
          useValue: {
            signupStatus: async () => {
              if (exigeCodigoFundador === 'falha') {
                throw new Error('sem resposta');
              }
              return { exigeCodigoFundador };
            },
            register: async (dados: RegisterData) => {
              enviados.push(dados);
            },
            homeUrl: () => '/hoje',
          },
        },
      ],
    });
    fixture = TestBed.createComponent(RegisterPage);
    fixture.detectChanges();
    await tick();
  }

  beforeEach(() => {
    enviados.length = 0;
  });

  it('cadastro aberto: o código de fundador fica atrás de um atalho e nada é obrigatório', async () => {
    await abrir(false);

    expect(q('[data-cadastro-fechado]')).toBeNull();
    expect(q('#codigoFundador')).toBeNull();
    expect(q('#tenho-codigo')).not.toBeNull();

    await preencher();
    q<HTMLButtonElement>('button[type="submit"]')!.click();
    await tick();

    expect(enviados).toHaveLength(1);
    expect(enviados[0].codigoFundador).toBeUndefined();
  });

  it('cadastro fechado: avisa, mostra o campo do código de cara e não deixa enviar sem ele', async () => {
    await abrir(true);

    expect(q('[data-cadastro-fechado]')!.textContent).toContain('só para quem recebeu um código de fundador');
    expect(q('[data-cadastro-fechado] a')!.getAttribute('href')).toContain('#lista');
    expect(q('#codigoFundador')).not.toBeNull();
    expect(q('#tenho-codigo')).toBeNull();

    await preencher();
    q<HTMLButtonElement>('button[type="submit"]')!.click();
    await tick();

    expect(enviados).toHaveLength(0);
    expect(root().textContent).toContain('Informe o seu código de fundador');
  });

  it('cadastro fechado com o código: envia o código aparado junto com os dados', async () => {
    await abrir(true);

    await preencher();
    await digitar('#codigoFundador', '  FUNDADOR-123  ');
    q<HTMLButtonElement>('button[type="submit"]')!.click();
    await tick();

    expect(enviados).toHaveLength(1);
    expect(enviados[0].codigoFundador).toBe('FUNDADOR-123');
  });

  it('o link de convite (?fundador=) já abre o campo preenchido', async () => {
    await abrir(false, 'ABC-999');

    expect(q<HTMLInputElement>('#codigoFundador')!.value).toBe('ABC-999');
  });

  it('se a tela não consegue perguntar ao servidor, fica como cadastro aberto (o servidor recusa se faltar o código)', async () => {
    await abrir('falha');

    expect(q('[data-cadastro-fechado]')).toBeNull();
    expect(q('#tenho-codigo')).not.toBeNull();
  });
});
