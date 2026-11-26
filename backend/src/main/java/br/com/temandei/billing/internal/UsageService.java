package br.com.temandei.billing.internal;

import java.time.Clock;
import java.time.YearMonth;
import java.time.ZoneId;
import java.util.List;
import java.util.Locale;
import java.util.UUID;

import br.com.temandei.billing.PlanGuard;
import br.com.temandei.identity.InvitePolicy;
import br.com.temandei.identity.OfficeUsers;
import br.com.temandei.notifications.EmailSender;
import br.com.temandei.shared.config.PublicUrls;
import br.com.temandei.shared.tenant.EscritorioId;
import br.com.temandei.shared.web.ApiException;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.MessageSource;
import org.springframework.stereotype.Service;

/**
 * Acesso e limites por plano. Regras (decisao 5 e ADR 0024):
 * <ul>
 *   <li>assinatura atrasada ou cancelada: so ler e exportar;</li>
 *   <li>aviso por e-mail aos administradores ao chegar a 80% e a 100% de cada recurso, uma vez por mes;</li>
 *   <li>tolerancia de 10% acima do limite; passada ela, so se bloqueia o que e NOVO: cliente que ainda nao teve solicitacao no
 *       mes, mais um usuario. Quem ja esta dentro nunca e bloqueado;</li>
 *   <li>armazenamento (ADR 0039) e um limite "mole": o cliente final nunca e barrado ao enviar arquivos; acima de 150% do plano
 *       o escritorio so nao cria solicitacao nova ate liberar espaco.</li>
 * </ul>
 * Roda no contexto do escritorio da transacao (RLS). Falha ao avisar por e-mail nunca derruba a operacao.
 */
@Service
class UsageService implements PlanGuard, InvitePolicy {

    static final double TOLERANCE = 1.10;
    /** Armazenamento: acima de 150% do plano o escritorio nao cria solicitacao nova (o cliente final nunca e barrado; ADR 0039). */
    static final double STORAGE_CEILING = 1.50;
    private static final Logger LOG = LoggerFactory.getLogger(UsageService.class);
    private static final java.util.Locale PT_BR = Locale.forLanguageTag("pt-BR");

    private final BillingStore store;
    private final OfficeUsers officeUsers;
    private final EmailSender emailSender;
    private final MessageSource messages;
    private final PublicUrls urls;
    private final Clock clock;
    private final BillingLimits limits;

    UsageService(BillingStore store, OfficeUsers officeUsers, EmailSender emailSender, MessageSource messages, PublicUrls urls,
                 Clock clock, BillingLimits limits) {
        this.store = store;
        this.officeUsers = officeUsers;
        this.emailSender = emailSender;
        this.messages = messages;
        this.urls = urls;
        this.clock = clock;
        this.limits = limits;
    }

    // ----------------------------------------------------------------------------------------- acesso

    @Override
    public boolean isWritable(EscritorioId office) {
        return store.subscription(office.value()).map(s -> SubscriptionRules.writable(s.status())).orElse(true);
    }

    @Override
    public java.util.OptionalInt trialDaysLeft(EscritorioId office) {
        return store.subscription(office.value())
                .filter(s -> SubscriptionRules.TRIAL.equals(s.status()) && s.trialAte() != null)
                .map(s -> java.util.OptionalInt.of((int) Math.max(0, Math.ceil(
                        java.time.Duration.between(clock.instant(), s.trialAte()).toSeconds() / 86400.0))))
                .orElse(java.util.OptionalInt.empty());
    }

    @Override
    public void requireWritable(EscritorioId office) {
        BillingStore.Sub sub = store.subscription(office.value()).orElse(null);
        if (sub == null || SubscriptionRules.writable(sub.status())) {
            return;
        }
        if (SubscriptionRules.CANCELED.equals(sub.status())) {
            throw ApiException.conflict("ASSINATURA_CANCELADA", "A assinatura foi cancelada: dá para consultar e exportar, mas não criar "
                    + "nada novo. Assine de novo em Assinatura.");
        }
        throw ApiException.conflict("ASSINATURA_ATRASADA", "O pagamento da assinatura está em atraso: dá para consultar e exportar, mas "
                + "não criar nada novo. Regularize em Assinatura e o acesso volta na hora.");
    }

    // ----------------------------------------------------------------------------------- clientes ativos

    @Override
    public void checkNewRequest(EscritorioId office, UUID clientId, YearMonth month) {
        requireWritable(office);
        BillingStore.Plan plan = planOf(office);
        if (plan == null) {
            return;
        }
        requireStorageBelowCeiling(office, plan);
        String competence = month.toString();
        long used = store.activeClients(office.value(), competence);
        if (store.isActiveClient(office.value(), competence, clientId)) {
            return; // cliente que ja conta neste mes nunca e bloqueado
        }
        if (used >= hardLimit(plan.clientesAtivos())) {
            throw ApiException.conflict("LIMITE_DE_CLIENTES", "Você chegou ao limite de clientes ativos do plano " + plan.nome()
                    + " neste mês (" + used + " de " + plan.clientesAtivos() + "). Clientes que já tiveram solicitação este mês "
                    + "continuam liberados. Para incluir mais, troque de plano em Assinatura.");
        }
    }

    /** Depois de registrar o cliente como ativo no mes: avisa se passou de 80% ou 100% da cota. */
    void afterActiveClient(EscritorioId office, YearMonth month) {
        BillingStore.Plan plan = planOf(office);
        if (plan != null) {
            warn(office, month, "CLIENTES", store.activeClients(office.value(), month.toString()), plan.clientesAtivos(), plan.nome());
        }
    }

    // -------------------------------------------------------------------------------------- usuarios

    @Override
    public void checkCanAddUser(EscritorioId office) {
        checkCanInvite(office, null);
    }

    @Override
    public void checkCanInvite(EscritorioId office, String email) {
        requireWritable(office);
        if (!limits.usersAndStorage()) {
            return; // ADR 0040: os planos nao limitam usuarios
        }
        BillingStore.Plan plan = planOf(office);
        if (plan == null) {
            return;
        }
        long occupied = store.users(office.value()) + store.pendingInvites(office.value(), email, clock.instant());
        if (occupied >= hardLimit(plan.usuarios())) {
            throw ApiException.conflict("LIMITE_DE_USUARIOS", "O plano " + plan.nome() + " permite " + plan.usuarios()
                    + " usuário(s), contando os convites pendentes. Revogue um convite ou troque de plano em Assinatura.");
        }
        warn(office, YearMonth.now(clock.withZone(ZoneId.of("America/Sao_Paulo"))), "USUARIOS", occupied + 1, plan.usuarios(), plan.nome());
    }

    // ----------------------------------------------------------------------------------- armazenamento

    /** Limite "mole" (ADR 0039): so avisa os administradores; quem esta enviando arquivos nunca e barrado. */
    @Override
    public void registerStorage(EscritorioId office, long additionalBytes) {
        if (!limits.usersAndStorage()) {
            return; // ADR 0040: os planos nao limitam armazenamento
        }
        BillingStore.Plan plan = planOf(office);
        if (plan == null) {
            return;
        }
        long used = store.storageBytes(office.value());
        warn(office, YearMonth.now(clock.withZone(ZoneId.of("America/Sao_Paulo"))), "ARMAZENAMENTO", used + additionalBytes,
                plan.storageBytes(), plan.nome());
    }

    /** Acima do teto, o escritorio nao cria solicitacao nova ate liberar espaco; o cliente que ja esta enviando continua. */
    private void requireStorageBelowCeiling(EscritorioId office, BillingStore.Plan plan) {
        if (!limits.usersAndStorage()) {
            return;
        }
        long used = store.storageBytes(office.value());
        if (used > storageCeiling(plan.storageBytes())) {
            throw ApiException.conflict("LIMITE_DE_ARMAZENAMENTO", "O armazenamento do escritório passou muito do limite do plano "
                    + plan.nome() + ". Os clientes continuam enviando, mas não dá para criar novas solicitações até liberar espaço "
                    + "(diminua os dias de retenção em Configurações) ou trocar de plano em Assinatura.");
        }
    }

    static long storageCeiling(long planBytes) {
        return (long) Math.floor(planBytes * STORAGE_CEILING);
    }

    // ------------------------------------------------------------------------------------------ apoio

    static long hardLimit(int limit) {
        return (long) Math.floor(limit * TOLERANCE);
    }

    private BillingStore.Plan planOf(EscritorioId office) {
        return store.subscription(office.value()).flatMap(s -> store.plan(s.planoCodigo())).orElse(null);
    }

    /** Envia (uma vez por mes e nivel) o aviso de 80% ou 100%; o de 100% so conta quando passou de 80%, e o de 80% idem. */
    private void warn(EscritorioId office, YearMonth month, String resource, long used, long limit, String planName) {
        try {
            int percent = limit <= 0 ? 0 : (int) Math.min(1000, used * 100 / limit);
            int level = percent >= 100 ? 100 : percent >= 80 ? 80 : 0;
            if (level == 0) {
                return;
            }
            if (level == 100) {
                store.markWarned(office.value(), month.toString(), resource, 80); // quem passou de 100% nao precisa do aviso de 80%
            }
            if (store.markWarned(office.value(), month.toString(), resource, level)) {
                List<OfficeUsers.UserContact> admins = officeUsers.admins(office);
                String name = messages.getMessage("billing.recurso." + resource, null, PT_BR);
                for (OfficeUsers.UserContact admin : admins) {
                    emailSender.send(BillingMail.usage(messages, admin.email(), admin.nome(), resource, name, level, planName,
                            urls.officeUrl().replaceAll("/$", "") + "/assinatura", urls.contactEmail()));
                }
            }
        } catch (RuntimeException e) {
            LOG.warn("Nao foi possivel enviar o aviso de uso ({}): {}", resource, e.getClass().getSimpleName());
        }
    }
}
