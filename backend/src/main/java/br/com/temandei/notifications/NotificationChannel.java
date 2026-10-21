package br.com.temandei.notifications;

import java.util.Locale;
import java.util.Map;

/**
 * Um canal de aviso ao contato do cliente final. No MVP: EMAIL (automatico) e WHATSAPP_CLICK
 * (so monta o texto e o link wa.me; nao envia). WHATSAPP_API e SMS entram depois sem mudar o dominio.
 */
public interface NotificationChannel {

    Channel channel();

    DeliveryResult deliver(Notification notification);

    enum Channel {
        EMAIL,
        WHATSAPP_CLICK,
        WHATSAPP_API,
        SMS
    }

    record Notification(String recipient, String templateKey, Map<String, Object> params, Locale locale) {
    }

    /** {@code providerMessageId} e nulo para canais que nao enviam (WHATSAPP_CLICK). */
    record DeliveryResult(boolean accepted, String providerMessageId, String detail) {
    }
}
