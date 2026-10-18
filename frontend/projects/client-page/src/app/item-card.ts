import { ChangeDetectionStrategy, Component, ElementRef, computed, inject, input, output, signal } from '@angular/core';
import { Icon } from '@design/icon';
import { ApiError, ItemStatus, PublicFile, PublicItem, putFile } from './api';
import { extensionOf, formatMoneyPlain, formatSize, nameWithExtension, parseMoney, shortName } from './format';
import { Session } from './session';

interface UploadJob {
  key: number;
  file: File;
  name: string;
  progress: number;
  state: 'enviando' | 'erro';
  error: string;
}

const STATUS_LABEL: Record<ItemStatus, string> = {
  PENDENTE: 'Pendente',
  ENVIADO: 'Enviado',
  ACEITO: 'Aceito',
  CORRECAO_PEDIDA: 'Precisa corrigir',
  NAO_SE_APLICA: 'Não se aplica',
};

const STATUS_CLASS: Record<ItemStatus, string> = {
  PENDENTE: 'an-badge-warning',
  ENVIADO: 'an-badge-info',
  ACEITO: 'an-badge-success',
  CORRECAO_PEDIDA: 'an-badge-danger',
  NAO_SE_APLICA: 'an-badge-neutral',
};

let jobSequence = 0;

/** Um item do pedido: mostra o que o escritório quer e deixa o cliente responder ou enviar arquivos. */
@Component({
  selector: 'app-item',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon],
  template: `
    <article
      class="item-card"
      [class.item-card--ok]="item().status === 'ACEITO'"
      [class.item-card--fix]="item().status === 'CORRECAO_PEDIDA'"
      [class.item-card--guided]="guided()"
      [attr.aria-labelledby]="'titulo-' + item().id"
    >
      <div class="item-card__bar">
        <h3 [id]="'titulo-' + item().id" tabindex="-1" data-panel-title>{{ item().titulo }}</h3>
        @if (!guided() || item().status !== 'PENDENTE') {
          <span [class]="'an-badge an-badge-dotted ' + pillClass()">{{ pillLabel() }}</span>
        }
      </div>
      <p class="item-card__tags">
        @if (!guided()) {
          <span>{{ item().obrigatorio ? 'Obrigatório' : 'Opcional' }}</span>
        }
        @if (item().sensivel) {
          <span><app-icon name="lock" [size]="14" />Só o escritório vê</span>
        }
      </p>
      @if (item().status === 'CORRECAO_PEDIDA' && item().motivoCorrecao) {
        <p class="note note--fix">
          <app-icon name="error" [size]="18" />
          <span><strong>O escritório pediu uma correção:</strong> {{ item().motivoCorrecao }}</span>
        </p>
      }
      @if (item().status === 'NAO_SE_APLICA' && item().motivoNaoSeAplica) {
        <p class="note note--muted"><app-icon name="block" [size]="18" /><span>Você avisou: “{{ item().motivoNaoSeAplica }}”</span></p>
      }

      @if (steps().length > 0 || exampleInBlock()) {
        <div class="how-to">
          <app-icon name="info" [size]="20" />
          <div>
            @if (steps().length > 0) {
              <strong>Como encontrar</strong>
              @if (steps().length > 1) {
                <ol class="how-to__steps">
                  @for (step of steps(); track $index) {
                    <li>{{ step }}</li>
                  }
                </ol>
              } @else {
                <p>{{ steps()[0] }}</p>
              }
            }
            @if (exampleInBlock(); as example) {
              <p class="how-to__example"><span class="how-to__label">Exemplo:</span> {{ example }}</p>
            }
          </div>
        </div>
      }
      @if (item().porQue) {
        <details class="why">
          <summary>Por que pedimos isso?</summary>
          <p>{{ item().porQue }}</p>
        </details>
      }

      @if (item().tipo === 'TEXTO') {
        <div class="an-field">
          <label class="an-field-label" [for]="'texto-' + item().id">Sua resposta</label>
          <textarea
            #text
            class="an-input"
            [id]="'texto-' + item().id"
            [value]="item().respostaTexto ?? ''"
            [attr.placeholder]="item().exemplo ? 'Ex.: ' + item().exemplo : null"
            [disabled]="locked()"
            maxlength="4000"
            rows="3"
          ></textarea>
        </div>
        @if (!locked()) {
          <div class="actions">
            <button type="button" class="an-btn an-btn-md an-btn-primary" [disabled]="busy()" (click)="saveText(text.value)">
              <app-icon name="check" />{{ guided() ? 'Salvar e continuar' : 'Salvar resposta' }}
            </button>
          </div>
        }
      }

      @if (item().tipo === 'VALOR') {
        <div class="an-field">
          <label class="an-field-label" [for]="'valor-' + item().id">Valor em reais</label>
          <div class="an-input-wrap">
            <span class="input-addon" aria-hidden="true">R$</span>
            <input
              #value
              class="an-input"
              [id]="'valor-' + item().id"
              inputmode="decimal"
              [attr.placeholder]="item().exemplo || '0,00'"
              [value]="moneyText()"
              [disabled]="locked()"
            />
          </div>
        </div>
        @if (!locked()) {
          <div class="actions">
            <button type="button" class="an-btn an-btn-md an-btn-primary" [disabled]="busy()" (click)="saveMoney(value.value)">
              <app-icon name="check" />{{ guided() ? 'Salvar e continuar' : 'Salvar valor' }}
            </button>
          </div>
        }
      }

      @if (item().tipo === 'DATA') {
        <div class="an-field">
          <label class="an-field-label" [for]="'data-' + item().id">Data</label>
          <input
            #date
            class="an-input"
            type="date"
            [id]="'data-' + item().id"
            [value]="item().respostaData ?? ''"
            [disabled]="locked()"
          />
        </div>
        @if (!locked()) {
          <div class="actions">
            <button type="button" class="an-btn an-btn-md an-btn-primary" [disabled]="busy()" (click)="saveDate(date.value)">
              <app-icon name="check" />{{ guided() ? 'Salvar e continuar' : 'Salvar data' }}
            </button>
          </div>
        }
      }

      @if (item().tipo === 'SIM_NAO') {
        <div class="choice" role="group" [attr.aria-label]="item().titulo">
          <button type="button" class="an-btn an-btn-lg an-btn-secondary choice__btn" [attr.aria-pressed]="item().respostaSimNao === true" [disabled]="locked() || busy()" (click)="saveYesNo(true)">
            <app-icon name="check" [size]="20" />Sim
          </button>
          <button type="button" class="an-btn an-btn-lg an-btn-secondary choice__btn" [attr.aria-pressed]="item().respostaSimNao === false" [disabled]="locked() || busy()" (click)="saveYesNo(false)">
            <app-icon name="close" [size]="20" />Não
          </button>
        </div>
      }

      @if (takesFiles()) {
        @if (item().tipo === 'SIM_NAO') {
          <p class="text-sm text-muted">Como respondeu “sim”, envie o documento:</p>
        }
        @if (item().arquivos.length > 0) {
          <ul class="file-list" aria-label="Arquivos enviados">
            @for (file of item().arquivos; track file.id) {
              <li class="file-row">
                <app-icon name="description" [size]="20" />
                <span class="file-row__name" [attr.title]="file.nome">{{ short(file.nome) }}<span class="file-row__size">{{ size(file) }}</span></span>
                @if (!locked()) {
                  <button type="button" class="an-btn an-btn-sm an-btn-ghost" [disabled]="busy()" (click)="removeFile(file)">
                    <app-icon name="delete" [size]="16" />Remover
                  </button>
                }
              </li>
            }
          </ul>
        }
        @for (job of jobs(); track job.key) {
          <div class="file-row file-row--job" [class.file-row--error]="job.state === 'erro'" role="status">
            <app-icon [name]="job.state === 'erro' ? 'error' : 'upload'" [size]="20" />
            <span class="file-row__name" [attr.title]="job.name">{{ short(job.name) }}</span>
            @if (job.state === 'enviando') {
              <span class="text-sm text-muted">{{ job.progress }}%</span>
              <span class="an-progress" aria-hidden="true"><span class="an-progress-track"><span class="an-progress-fill" [style.width.%]="job.progress"></span></span></span>
            } @else {
              <span class="text-sm file-row__error">{{ job.error }}</span>
              <span class="actions">
                <button type="button" class="an-btn an-btn-sm an-btn-secondary" (click)="retry(job)"><app-icon name="refresh" [size]="15" />Tentar de novo</button>
                <button type="button" class="an-btn an-btn-sm an-btn-ghost" (click)="dismiss(job)">Descartar</button>
              </span>
            }
          </div>
        }
        @if (!locked()) {
          <div
            class="dropzone"
            [class.dropzone--compact]="item().arquivos.length > 0"
            [class.dropzone--over]="over()"
            (dragover)="dragOver($event)"
            (dragleave)="over.set(false)"
            (drop)="drop($event)"
          >
            <input #picker type="file" hidden multiple [accept]="accept()" (change)="pick(picker)" />
            <input #camera type="file" hidden accept="image/*" capture="environment" (change)="pick(camera)" />
            <div class="dropzone__actions">
              @if (item().arquivos.length === 0) {
                <button type="button" class="an-btn an-btn-md an-btn-primary" (click)="picker.click()"><app-icon name="upload_file" />Escolher arquivos</button>
              } @else {
                <button type="button" class="an-btn an-btn-md an-btn-secondary" (click)="picker.click()"><app-icon name="add" />Adicionar mais</button>
              }
              <button type="button" class="an-btn an-btn-md an-btn-secondary" (click)="camera.click()"><app-icon name="photo_camera" />Tirar foto</button>
            </div>
            @if (item().arquivos.length === 0) {
              <p class="dropzone__hint">Até {{ maxSize() }} por arquivo. Aceitamos {{ accepted() }}.</p>
            }
          </div>
        }
      }

      @if (error()) {
        <p class="note note--fix" role="alert"><app-icon name="error" [size]="18" /><span>{{ error() }}</span></p>
      }

      @if (!locked() && item().status !== 'NAO_SE_APLICA') {
        @if (!askingReason()) {
          <div>
            <button type="button" class="link-btn" (click)="openNotApplicable()">Não se aplica a mim</button>
          </div>
        } @else {
          <div class="na">
            <p class="na__title">Não se aplica a mim. Toque no motivo:</p>
            <div class="reason-chips" role="group" aria-label="Motivos para não se aplica">
              @for (option of naOptions(); track option) {
                <button type="button" class="reason-chip" [disabled]="busy()" (click)="markNotApplicable(option)">{{ option }}</button>
              }
              @if (!typing()) {
                <button type="button" class="reason-chip reason-chip--other" (click)="typing.set(true)">Outro motivo…</button>
              }
            </div>
            @if (typing()) {
              <div class="an-field">
                <label class="an-field-label" [for]="'motivo-' + item().id">Por que não se aplica?</label>
                <input #reason class="an-input" [id]="'motivo-' + item().id" maxlength="300" placeholder="Ex.: não tenho funcionários" />
              </div>
              <div class="actions">
                <button type="button" class="an-btn an-btn-md an-btn-primary" [disabled]="busy()" (click)="markNotApplicable(reason.value)">Confirmar</button>
              </div>
            }
            <button type="button" class="an-btn an-btn-sm an-btn-ghost na__cancel" (click)="closeNotApplicable()">Cancelar</button>
          </div>
        }
      }
    </article>
  `,
})
export class ItemCard {
  readonly item = input.required<PublicItem>();
  readonly readonly = input(false);
  /** Passo a passo: o botão de salvar também avança, e `done` avisa que o item não pede mais nada. */
  readonly guided = input(false);
  readonly done = output<void>();

  private readonly session = inject(Session);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  protected readonly jobs = signal<UploadJob[]>([]);
  protected readonly error = signal<string | null>(null);
  protected readonly busy = signal(false);
  protected readonly askingReason = signal(false);
  protected readonly typing = signal(false);
  protected readonly over = signal(false);

  protected readonly locked = computed(() => this.readonly() || this.item().status === 'ACEITO');
  protected readonly pillLabel = computed(() => STATUS_LABEL[this.item().status]);
  protected readonly pillClass = computed(() => STATUS_CLASS[this.item().status]);
  protected readonly moneyText = computed(() => {
    const value = this.item().respostaValor;
    return value === null ? '' : formatMoneyPlain(Number(value));
  });
  /** A instrução vira passos numerados: um por linha (tira a numeração que o contador tenha digitado). */
  protected readonly steps = computed(() =>
    (this.item().instrucao ?? '')
      .split('\n')
      .map((line) => line.replace(/^\s*(?:\d+[.)]|[-•*])\s+/, '').trim())
      .filter((line) => line.length > 0),
  );
  /** Em campo de texto ou de valor, o exemplo é a dica dentro do campo; nos demais, aparece junto da explicação. */
  protected readonly exampleInBlock = computed(() => {
    const item = this.item();
    return item.exemplo && item.tipo !== 'TEXTO' && item.tipo !== 'VALOR' ? item.exemplo : null;
  });
  /** Motivos prontos que o contador configurou; sem nenhum, motivos genéricos para o cliente nunca precisar digitar. */
  protected readonly naOptions = computed(() => {
    const own = this.item().opcoesNaoSeAplica;
    if (own.length > 0) return own;
    return this.item().tipo === 'ARQUIVO' ? ['Não tenho este documento', 'Não se aplica ao meu caso'] : ['Não se aplica ao meu caso'];
  });
  protected readonly takesFiles = computed(() => {
    const item = this.item();
    return item.tipo === 'ARQUIVO' || (item.tipo === 'SIM_NAO' && item.pedeArquivoSeSim && item.respostaSimNao === true);
  });

  protected short(name: string): string {
    return shortName(name);
  }

  protected size(file: PublicFile): string {
    return formatSize(file.tamanho);
  }

  protected maxSize(): string {
    return formatSize(this.session.view()?.limites.tamanhoMaximoBytes ?? 0);
  }

  protected accepted(): string {
    return (this.session.view()?.limites.extensoes ?? []).map((e) => e.toUpperCase()).join(', ');
  }

  protected accept(): string {
    // Sem ".heic" de propósito: assim o iPhone converte a foto para JPEG antes de enviar (o servidor não decodifica HEIC).
    return (this.session.view()?.limites.extensoes ?? []).filter((e) => e !== 'heic').map((e) => '.' + e).join(',') + ',image/*';
  }

  // ------------------------------------------------------------------ respostas

  protected saveText(value: string): Promise<void> {
    const text = value.trim();
    if (!text) {
      this.error.set('Escreva a resposta antes de salvar.');
      return Promise.resolve();
    }
    return this.answer({ texto: text });
  }

  protected saveMoney(value: string): Promise<void> {
    const parsed = parseMoney(value);
    if (parsed === null) {
      this.error.set('Informe um valor em reais, por exemplo 1.234,56.');
      return Promise.resolve();
    }
    return this.answer({ valor: parsed });
  }

  protected saveDate(value: string): Promise<void> {
    if (!value) {
      this.error.set('Escolha uma data.');
      return Promise.resolve();
    }
    return this.answer({ data: value });
  }

  protected saveYesNo(value: boolean): Promise<void> {
    return this.answer({ simNao: value });
  }

  protected openNotApplicable(): void {
    this.error.set(null);
    this.typing.set(false);
    this.askingReason.set(true);
    // As opções aparecem embaixo do cartão: traz para a vista, sem rolar a página.
    setTimeout(() => this.host.nativeElement.querySelector('.na')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }));
  }

  protected closeNotApplicable(): void {
    this.askingReason.set(false);
    this.typing.set(false);
  }

  /** Recebe o motivo de uma opção pronta (um toque) ou o texto digitado em "Outro motivo". */
  protected async markNotApplicable(reason: string): Promise<void> {
    if (reason.trim().length < 3) {
      this.error.set('Explique em poucas palavras (pelo menos 3 letras).');
      return;
    }
    const id = this.item().id;
    const ok = await this.run(() => this.session.apply(() => this.session.api.notApplicable(id, reason.trim())));
    if (ok) {
      this.closeNotApplicable();
      this.finish();
    }
  }

  private async answer(body: Parameters<Session['api']['answer']>[1]): Promise<void> {
    const id = this.item().id;
    const ok = await this.run(() => this.session.apply(() => this.session.api.answer(id, body)));
    if (ok) {
      this.finish();
    }
  }

  /** Respondeu e o item não pede mais nada (ex.: "sim" que ainda exige arquivo não conta): avisa o passo a passo. */
  private finish(): void {
    if (!this.guided()) {
      return;
    }
    const status = this.session.view()?.itens.find((i) => i.id === this.item().id)?.status;
    if (status === 'ENVIADO' || status === 'NAO_SE_APLICA') {
      this.done.emit();
    }
  }

  /** Devolve verdadeiro se a operação deu certo. */
  private async run(operation: () => Promise<string | null>): Promise<boolean> {
    this.busy.set(true);
    this.error.set(null);
    try {
      const message = await operation();
      this.error.set(message);
      return message === null;
    } finally {
      this.busy.set(false);
    }
  }

  // --------------------------------------------------------------------- arquivos

  protected pick(input: HTMLInputElement): void {
    const files = Array.from(input.files ?? []);
    input.value = '';
    this.add(files);
  }

  protected dragOver(event: DragEvent): void {
    event.preventDefault();
    this.over.set(true);
  }

  protected drop(event: DragEvent): void {
    event.preventDefault();
    this.over.set(false);
    this.add(Array.from(event.dataTransfer?.files ?? []));
  }

  private add(files: File[]): void {
    this.error.set(null);
    for (const file of files) {
      this.start(file);
    }
  }

  private start(file: File): void {
    const limits = this.session.view()!.limites;
    const name = nameWithExtension(file);
    const job: UploadJob = { key: ++jobSequence, file, name, progress: 0, state: 'enviando', error: '' };
    this.jobs.update((list) => [...list, job]);
    if (!limits.extensoes.includes(extensionOf(name))) {
      this.fail(job.key, `Esse tipo de arquivo não é aceito. Envie ${this.accepted()}.`);
    } else if (file.size === 0) {
      this.fail(job.key, 'O arquivo está vazio.');
    } else if (file.size > limits.tamanhoMaximoBytes) {
      this.fail(job.key, `O arquivo é maior que ${this.maxSize()}.`);
    } else if (this.item().arquivos.length + this.jobs().filter((j) => j.state === 'enviando').length > limits.arquivosPorItem) {
      this.fail(job.key, 'Este item já tem o máximo de arquivos.');
    } else {
      void this.upload(job);
    }
  }

  protected retry(job: UploadJob): void {
    this.patch(job.key, { state: 'enviando', progress: 0, error: '' });
    void this.upload(job);
  }

  protected dismiss(job: UploadJob): void {
    this.jobs.update((list) => list.filter((j) => j.key !== job.key));
  }

  private async upload(job: UploadJob): Promise<void> {
    const itemId = this.item().id;
    try {
      const started = await this.session.api.startUpload(itemId, job.name, job.file.size);
      await putFile(started.upload, job.file, (progress) => this.patch(job.key, { progress }));
      const message = await this.session.apply(() => this.session.api.completeUpload(itemId, started.arquivoId));
      if (message) {
        this.fail(job.key, message);
      } else {
        this.dismiss(job);
      }
    } catch (error) {
      this.fail(job.key, error instanceof ApiError ? this.session.messageOf(error) : 'Não foi possível enviar o arquivo.');
    }
  }

  protected async removeFile(file: PublicFile): Promise<void> {
    const itemId = this.item().id;
    await this.run(() => this.session.apply(() => this.session.api.removeFile(itemId, file.id)));
  }

  private fail(key: number, error: string): void {
    this.patch(key, { state: 'erro', error });
  }

  private patch(key: number, change: Partial<UploadJob>): void {
    this.jobs.update((list) => list.map((j) => (j.key === key ? { ...j, ...change } : j)));
  }
}
