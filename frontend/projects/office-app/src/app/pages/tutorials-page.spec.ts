import { ComponentFixture, TestBed } from '@angular/core/testing';
import { testI18n } from '../../testing/i18n';
import { TutorialsPage } from './tutorials-page';

describe('TutorialsPage', () => {
  let fixture: ComponentFixture<TutorialsPage>;
  const root = () => fixture.nativeElement as HTMLElement;
  const iframe = () => root().querySelector<HTMLIFrameElement>('iframe');

  beforeEach(async () => {
    TestBed.configureTestingModule({ imports: [TutorialsPage, testI18n()] });
    fixture = TestBed.createComponent(TutorialsPage);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  });

  it('mostra o título, a duração e uma capa nossa, sem player nem nada do YouTube antes do clique', () => {
    expect(root().querySelector('h1')?.textContent).toContain('Tutoriais');
    expect(root().textContent).toContain('Passo a passo do escritório');
    expect(root().textContent).toContain('4 min');
    expect(iframe()).toBeNull();
    const capa = root().querySelector<HTMLImageElement>('.video-embed img');
    expect(capa?.getAttribute('src')).toBe('/imagens/tutoriais/passo-a-passo.jpg');
    expect(root().querySelector('[data-tocar]')?.getAttribute('aria-label')).toContain('Passo a passo do escritório');
  });

  it('ao tocar em assistir, entra o player do YouTube sem cookies (youtube-nocookie.com), começando do zero', () => {
    root().querySelector<HTMLButtonElement>('[data-tocar]')!.click();
    fixture.detectChanges();
    const src = iframe()?.getAttribute('src') ?? '';
    expect(src).toBe('https://www.youtube-nocookie.com/embed/yuId45dIIuI?autoplay=1&rel=0&start=0');
    expect(root().querySelector('[data-tocar]')).toBeNull();
    expect(iframe()?.getAttribute('referrerpolicy')).toBe('strict-origin-when-cross-origin');
    expect(iframe()?.getAttribute('title')).toBe('Passo a passo do escritório');
  });

  it('cada capítulo abre o vídeo no minuto certo, mesmo antes de ter tocado', () => {
    const capitulos = [...root().querySelectorAll<HTMLButtonElement>('[data-capitulo]')];
    expect(capitulos.length).toBe(10);
    const criar = capitulos.find((c) => c.textContent?.includes('Criar o pedido e enviar o link'))!;
    expect(criar.textContent).toContain('1:02');
    criar.click();
    fixture.detectChanges();
    expect(iframe()?.getAttribute('src')).toBe('https://www.youtube-nocookie.com/embed/yuId45dIIuI?autoplay=1&rel=0&start=62');

    const zip = [...root().querySelectorAll<HTMLButtonElement>('[data-capitulo]')].find((c) => c.textContent?.includes('baixar o ZIP'))!;
    expect(zip.textContent).toContain('3:00');
    zip.click();
    fixture.detectChanges();
    expect(iframe()?.getAttribute('src')).toContain('start=180');
  });

  it('não recarrega o player a cada verificação de mudanças (o mesmo endereço volta como o mesmo objeto)', () => {
    root().querySelector<HTMLButtonElement>('[data-tocar]')!.click();
    fixture.detectChanges();
    const antes = iframe();
    fixture.detectChanges();
    fixture.detectChanges();
    expect(iframe()).toBe(antes);
  });

  it('tem um link comum para o YouTube, em outra aba e sem referência, e explica que o vídeo só carrega depois do toque', () => {
    const link = [...root().querySelectorAll<HTMLAnchorElement>('a')].find((a) => a.textContent?.includes('Abrir no YouTube'))!;
    expect(link.getAttribute('href')).toBe('https://www.youtube.com/watch?v=yuId45dIIuI');
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toBe('noopener');
    expect(root().textContent).toContain('só é carregado depois que você tocar');
  });
});
