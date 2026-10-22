package br.com.temandei.billing.internal;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.YearMonth;
import java.time.ZoneId;
import java.util.List;
import java.util.UUID;
import java.util.function.Supplier;

import br.com.temandei.billing.PaymentGateway;
import br.com.temandei.identity.AuthenticatedUser;
import br.com.temandei.identity.OfficeEvents;
import br.com.temandei.shared.tenant.TenantContext;
import br.com.temandei.shared.web.ApiException;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * A assinatura do ponto de vista do escritorio: abrir o trial no cadastro, mostrar plano, uso e historico, trocar de plano e assinar
 * de novo depois de cancelar. O cancelamento NAO nasce aqui: ele vem do cancelamento do escritorio (Configuracoes, ADR 0023) ou do
 * gateway, e os dois se encontram no evento do webhook.
 */
@Service
class SubscriptionService {

    static final String DEFAULT_PLAN = "ESSENCIAL";
    private static final Logger LOG = LoggerFactory.getLogger(SubscriptionService.class);
    private static final ZoneId FALLBACK_ZONE = ZoneId.of("America/Sao_Paulo");

    record PlanView(String codigo, String nome, int precoCentavos, int clientesAtivos, int usuarios, int armazenamentoMb) {
    }

    /** Um medidor de uso. {@code nivel}: OK, AVISO (80%+), NO_LIMITE (100%+) ou ACIMA (passou da tolerancia). */
    record Meter(long usado, long limite, int percentual, String nivel) {
    }

    record Usage(Meter clientes, Meter usuarios, Meter armazenamento, String competencia) {
    }

    record EventView(String tipo, Instant ocorridoEm, String resultado) {
    }

    record SubscriptionView(String status, boolean liberada, PlanView plano, Instant trialAte, Long diasDeTrial,
                            Instant proximoVencimento, Usage uso, List<PlanView> planos, List<EventView> eventos,
                            boolean temGateway, boolean fundador) {
    }

    private final BillingStore store;
    private final GatewayStore gatewayStore;
    private final PaymentGateway gateway;
    private final TransactionTemplate tx;
    private final Clock clock;
    private final FounderService founders;
    private final int trialDays;
    private final int founderTrialDays;

    SubscriptionService(BillingStore store, GatewayStore gatewayStore, PaymentGateway gateway,
                        PlatformTransactionManager txManager, Clock clock, FounderService founders,
                        @org.springframework.beans.factory.annotation.Value("${temandei.billing.trial-days:14}") int trialDays,
                        @org.springframework.beans.factory.annotation.Value("${temandei.billing.founder-trial-days:30}") int founderTrialDays) {
        this.founders = founders;
        this.trialDays = trialDays;
        this.founderTrialDays = founderTrialDays;
        this.store = store;
        this.gatewayStore = gatewayStore;
        this.gateway = gateway;
        this.tx = new TransactionTemplate(txManager);
        this.clock = clock;
    }

    // ------------------------------------------------------------------------------------ cadastro

    /**
     * Escritorio novo: abre o trial (sem cartao) e tenta ja criar a assinatura no gateway. O trial e de 14 dias, ou de 30 se o cadastro
     * veio com um codigo de fundador valido (que fica gravado como usado por este escritorio).
     */
    @EventListener
    void on(OfficeEvents.OfficeCreated event) {
        Instant now = clock.instant();
        boolean founder = event.founderCode() != null && founders.reserve(event.founderCode(), event.officeId());
        int days = founder ? founderTrialDays : trialDays;
        TenantContext.runAs(br.com.temandei.shared.tenant.EscritorioId.of(event.officeId()), () -> tx.executeWithoutResult(
                status -> store.insertSubscription(UUID.randomUUID(), event.officeId(), DEFAULT_PLAN, now.plus(Duration.ofDays(days)), now)));
        if (founder) {
            LOG.info("Escritorio fundador cadastrado: trial de {} dias", days);
        }
        try {
            gatewayStore.findByOffice(event.officeId()).ifPresent(this::createInGateway);
        } catch (RuntimeException e) {
            LOG.warn("A assinatura no gateway sera criada pelo job (falha agora: {})", e.getClass().getSimpleName());
        }
    }

    /** Pediram o cancelamento do escritorio: a assinatura tambem e cancelada no gateway (que avisa por webhook). */
    @EventListener
    void on(OfficeEvents.CancellationRequested event) {
        try {
            gatewayStore.findByOffice(event.officeId()).filter(s -> s.gatewayId() != null && !SubscriptionRules.CANCELED.equals(s.status()))
                    .ifPresent(s -> gateway.cancelSubscription(s.gatewayId()));
        } catch (RuntimeException e) {
            LOG.warn("Nao foi possivel cancelar a assinatura no gateway agora: {}", e.getClass().getSimpleName());
        }
    }

    /** Cria no gateway as assinaturas que ainda nao tem id. Chamado pelo job; pode repetir a qualquer hora. */
    int ensureGateways() {
        int created = 0;
        for (BillingStore.Sub sub : gatewayStore.withoutGateway(50)) {
            try {
                createInGateway(sub);
                created++;
            } catch (RuntimeException e) {
                LOG.warn("Assinatura {} ainda sem gateway: {}", sub.id(), e.getClass().getSimpleName());
            }
        }
        return created;
    }

    private void createInGateway(BillingStore.Sub sub) {
        if (sub.gatewayId() != null) {
            return;
        }
        String[] customer = gatewayStore.customerOf(sub.escritorioId()).orElseThrow();
        long remaining = sub.trialAte() == null ? 0 : daysLeft(clock.instant(), sub.trialAte());
        PaymentGateway.SubscriptionRef ref = gateway.createSubscription(new PaymentGateway.NewSubscription(customer[0], customer[1], null,
                sub.planoCodigo(), (int) Math.min(store.isFounder(sub.escritorioId()) ? founderTrialDays : trialDays, remaining)));
        gatewayStore.setGateway(sub.id(), ref.subscriptionId(), ref.customerId());
    }

    // -------------------------------------------------------------------------------------- consulta

    SubscriptionView view(AuthenticatedUser user) {
        UUID office = user.escritorioId();
        return inOffice(office, () -> tx.execute(status -> {
            BillingStore.Sub sub = store.subscription(office).orElseThrow(
                    () -> ApiException.notFound("SEM_ASSINATURA", "Este escritório ainda não tem assinatura."));
            BillingStore.Plan plan = store.plan(sub.planoCodigo()).orElseThrow();
            Instant now = clock.instant();
            YearMonth month = YearMonth.from(now.atZone(zoneOf(office)));
            Usage usage = new Usage(
                    meter(store.activeClients(office, month.toString()), plan.clientesAtivos()),
                    meter(store.users(office) + store.pendingInvites(office, null), plan.usuarios()),
                    meter(store.storageBytes(office), plan.storageBytes()), month.toString());
            Long trialDays = SubscriptionRules.TRIAL.equals(sub.status()) && sub.trialAte() != null
                    ? daysLeft(now, sub.trialAte()) : null;
            return new SubscriptionView(sub.status(), SubscriptionRules.writable(sub.status()), planView(plan), sub.trialAte(), trialDays,
                    sub.proximoVencimento(), usage, store.plans().stream().map(SubscriptionService::planView).toList(),
                    store.events(office, 15).stream().map(e -> new EventView(e.tipo(), e.ocorridoEm(), e.resultado())).toList(),
                    sub.gatewayId() != null, store.isFounder(office));
        }));
    }

    // -------------------------------------------------------------------------------------- mudancas

    /** Troca de plano (so administrador). Recusa se o uso atual nao cabe no plano de destino. */
    SubscriptionView changePlan(AuthenticatedUser user, String planCode) {
        UUID office = user.escritorioId();
        inOffice(office, () -> tx.execute(status -> {
            BillingStore.Sub sub = store.subscription(office).orElseThrow(
                    () -> ApiException.notFound("SEM_ASSINATURA", "Este escritório ainda não tem assinatura."));
            BillingStore.Plan target = store.plan(planCode).orElseThrow(
                    () -> ApiException.badRequest("PLANO_INVALIDO", "Esse plano não existe."));
            if (SubscriptionRules.CANCELED.equals(sub.status())) {
                throw ApiException.conflict("ASSINATURA_CANCELADA", "A assinatura foi cancelada. Assine de novo para escolher um plano.");
            }
            if (target.codigo().equals(sub.planoCodigo())) {
                return null;
            }
            YearMonth month = YearMonth.from(clock.instant().atZone(zoneOf(office)));
            long clients = store.activeClients(office, month.toString());
            long users = store.users(office) + store.pendingInvites(office, null);
            long bytes = store.storageBytes(office);
            if (clients > target.clientesAtivos() || users > target.usuarios() || bytes > target.storageBytes()) {
                throw ApiException.conflict("USO_ACIMA_DO_PLANO", "O uso atual não cabe no plano " + target.nome() + " ("
                        + clients + " clientes ativos no mês, " + users + " usuário(s) e convite(s), " + (bytes / (1024 * 1024))
                        + " MB). Reduza o uso ou escolha um plano maior.");
            }
            if (sub.gatewayId() != null) {
                gateway.changePlan(sub.gatewayId(), target.codigo());
            }
            store.setPlan(office, target.codigo());
            return null;
        }));
        return view(user);
    }

    /** Depois de cancelada: nova assinatura (fica aguardando o pagamento) e o cancelamento do escritorio e desfeito. */
    SubscriptionView resubscribe(AuthenticatedUser user, String planCode) {
        UUID office = user.escritorioId();
        BillingStore.Sub sub = inOffice(office, () -> tx.execute(status -> {
            BillingStore.Sub current = store.subscription(office).orElseThrow(
                    () -> ApiException.notFound("SEM_ASSINATURA", "Este escritório ainda não tem assinatura."));
            if (!SubscriptionRules.CANCELED.equals(current.status())) {
                throw ApiException.conflict("ASSINATURA_ATIVA", "A assinatura não está cancelada.");
            }
            store.plan(planCode).orElseThrow(() -> ApiException.badRequest("PLANO_INVALIDO", "Esse plano não existe."));
            return current;
        }));
        String[] customer = gatewayStore.customerOf(office).orElseThrow();
        PaymentGateway.SubscriptionRef ref = gateway.createSubscription(
                new PaymentGateway.NewSubscription(customer[0], customer[1], null, planCode, 0));
        gatewayStore.resubscribe(sub.id(), planCode, ref.subscriptionId(), ref.customerId(), clock.instant());
        gatewayStore.clearOfficeCancellation(office);
        return view(user);
    }

    // ----------------------------------------------------------------------------------------- apoio

    private ZoneId zoneOf(UUID office) {
        try {
            return ZoneId.of(gatewayStoreZone(office));
        } catch (RuntimeException e) {
            return FALLBACK_ZONE;
        }
    }

    private String gatewayStoreZone(UUID office) {
        return store.zone(office);
    }

    /** Dias que faltam, contando o dia corrente (14 no primeiro instante de um trial de 14 dias). */
    static long daysLeft(Instant now, Instant until) {
        return Math.max(0, (long) Math.ceil(Duration.between(now, until).toSeconds() / 86400.0));
    }

    static Meter meter(long used, long limit) {
        int percent = limit <= 0 ? 0 : (int) Math.min(999, used * 100 / limit);
        String level = used > Math.floor(limit * UsageService.TOLERANCE) ? "ACIMA"
                : percent >= 100 ? "NO_LIMITE" : percent >= 80 ? "AVISO" : "OK";
        return new Meter(used, limit, percent, level);
    }

    static PlanView planView(BillingStore.Plan plan) {
        return new PlanView(plan.codigo(), plan.nome(), plan.precoCentavos(), plan.clientesAtivos(), plan.usuarios(), plan.armazenamentoMb());
    }

    private <T> T inOffice(UUID office, Supplier<T> action) {
        return TenantContext.callWith(TenantContext.Scope.ofEscritorio(office), action);
    }
}
