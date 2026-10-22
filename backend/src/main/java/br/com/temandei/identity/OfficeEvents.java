package br.com.temandei.identity;

import java.util.UUID;

/**
 * Eventos do escritorio que outros modulos acompanham (publicados como eventos do Spring, na thread da requisicao, ja no
 * contexto do escritorio). Quem escuta nao conhece os detalhes de como as configuracoes sao guardadas.
 */
public final class OfficeEvents {

    private OfficeEvents() {
    }

    /** Os dias de retencao mudaram: a data de exclusao dos arquivos de cada solicitacao precisa ser recalculada. */
    public record RetentionChanged(UUID officeId) {
    }

    /**
     * Escritorio recem-criado: a cobranca abre o trial (14 dias; 30 se veio com um codigo de fundador valido).
     *
     * @param founderCode o codigo informado no cadastro (ja conferido), ou nulo
     */
    public record OfficeCreated(UUID officeId, String founderCode) {

        public OfficeCreated(UUID officeId) {
            this(officeId, null);
        }
    }

    /** O administrador pediu o cancelamento: os administradores recebem o aviso dos 30 dias para exportar. */
    public record CancellationRequested(UUID officeId) {
    }
}
