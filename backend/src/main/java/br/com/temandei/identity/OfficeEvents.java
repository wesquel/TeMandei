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

    /** Escritorio recem-criado: a cobranca abre o trial de 14 dias. */
    public record OfficeCreated(UUID officeId) {
    }

    /** O administrador pediu o cancelamento: os administradores recebem o aviso dos 30 dias para exportar. */
    public record CancellationRequested(UUID officeId) {
    }
}
