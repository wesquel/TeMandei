import { TranslocoTestingModule } from '@jsverse/transloco';
import ptBR from '../../public/i18n/pt-BR.json';

/** Os textos de verdade (public/i18n/pt-BR.json) nos testes: se uma chave sumir, o teste que a usa quebra. */
export const testI18n = () =>
  TranslocoTestingModule.forRoot({
    langs: { 'pt-BR': ptBR },
    translocoConfig: { availableLangs: ['pt-BR'], defaultLang: 'pt-BR', prodMode: true },
    preloadLangs: true,
  });
