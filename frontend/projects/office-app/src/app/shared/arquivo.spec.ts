import { categoriaArquivo } from './arquivo';

describe('categoriaArquivo', () => {
  it('PDF é vermelho, pelo tipo declarado ou pela extensão', () => {
    expect(categoriaArquivo({ nome: 'extrato.pdf', tipo: 'application/pdf' })).toBe('pdf');
    expect(categoriaArquivo({ nome: 'EXTRATO.PDF', tipo: 'application/octet-stream' })).toBe('pdf');
  });

  it('qualquer imagem entra na família de imagem', () => {
    expect(categoriaArquivo({ nome: 'foto.jpg', tipo: 'image/jpeg' })).toBe('imagem');
    expect(categoriaArquivo({ nome: 'foto.png', tipo: 'image/png' })).toBe('imagem');
    expect(categoriaArquivo({ nome: 'IMG_0001.HEIC', tipo: 'image/heic' })).toBe('imagem');
    expect(categoriaArquivo({ nome: 'foto.heic', tipo: '' })).toBe('imagem');
  });

  it('planilhas e CSV são uma família, e XML e OFX outra', () => {
    expect(categoriaArquivo({ nome: 'caixa.xlsx', tipo: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })).toBe('planilha');
    expect(categoriaArquivo({ nome: 'lancamentos.csv', tipo: 'text/csv' })).toBe('planilha');
    expect(categoriaArquivo({ nome: 'nota.xml', tipo: 'application/xml' })).toBe('dados');
    expect(categoriaArquivo({ nome: 'extrato.ofx', tipo: 'application/x-ofx' })).toBe('dados');
  });

  it('o que não se reconhece fica na cor padrão', () => {
    expect(categoriaArquivo({ nome: 'arquivo.zip', tipo: 'application/zip' })).toBe('outro');
    expect(categoriaArquivo({ nome: 'semextensao', tipo: '' })).toBe('outro');
    expect(categoriaArquivo({ nome: '.gitignore', tipo: '' })).toBe('outro');
  });
});
