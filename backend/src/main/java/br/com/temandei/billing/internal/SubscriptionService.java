package br.com.temandei.billing.internal;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.YearMonth;
import java.time.ZoneId;
import java.util.List;
import java.util.UUID;
import java.util.function.Supplier;

import br.com.temandei.billing.GatewayException;
import br.com.temandei.billing.PaymentGateway;
import br.com.temandei.identity.AuthenticatedUser;
import br.com.temandei.identity.OfficeEvents;
import br.com.temandei.shared.tenant.TenantContext;
import br.com.temandei.shared.web.ApiException;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * A assinatura do ponto de vista do escritorio: abrir o teste gratis no cadastro, mostrar plano, uso e historico, guardar o
 * CPF/CNPJ de cobranca, assinar (criar a assinatura no Asaas), abrir a fatura, trocar de plano e assinar de novo depois de cancelar.
 * O cancelamento NAO nasce aqui: ele vem do cancelamento do escritorio (Configuracoes, ADR 0023) ou do gateway, e os dois se
 * encontram no evento do webhook.
 * <p>
 * Nenhum escritorio e criado no Asaas no cadastro: so quando o administrador pede para assinar (ADR 0031). Antes disso o escritorio
 * so tem o teste gratis, e se ele acabar sem assinatura o job o encerra ({@link GatewayProcessor#expireTrials()}).
 */
@Service
class SubscriptionService {

    static final String DEFAULT_PLAN = "ESSENCIAL";
    private static final Logger LOG = LoggerFactory.getLogger(SubscriptionService.class);
    private static final ZoneId FALLBACK_ZONE = ZoneId.of("America/Sao_Paulo");
    /** O Asaas conta o vencimento no calendario de Brasilia. */
    private static final ZoneId GATEWAY_ZONE = ZoneId.of("America/Sao_Paulo");

    /** {@code precoComDescontoCentavos}: o que ESTE escritorio paga (nulo se nao ha desconto vigente); {@code precoCentavos} e sempre o da tabela. */
    /** {@code usuarios} e {@code armazenamentoMb} sao nulos quando os planos nao limitam isso (ADR 0040). */
    record PlanView(String codigo, String nome, int precoCentavos, int clientesAtivos, Integer usuarios, Integer armazenamentoMb,
                    Integer precoComDescontoCentavos) {
    }

    /**
     * O desconto do escritorio (hoje so o de fundador). {@code ate} e nulo enquanto a primeira cobranca nao aconteceu: os meses so
     * comecam a contar nela. {@code vigente} falso = o desconto ja acabou e o preco voltou ao da tabela.
     */
    record DiscountView(int percentual, int meses, Instant ate, boolean vigente) {
    }

    /** Um medidor de uso (os de usuarios e armazenamento so existem quando os planos limitam isso; senao ficam nulos).  {@code nivel}: OK, AVISO (80%+), NO_LIMITE (100%+) ou ACIMA (passou da tolerancia). */
    record Meter(long usado, long limite, int percentual, String nivel) {
    }

    record Usage(Meter clientes, Meter usuarios, Meter armazenamento, String competencia) {
    }

    record EventView(String tipo, Instant ocorridoEm, String resultado) {
    }

    /**
     * @param temGateway          ja existe assinatura no Asaas
     * @param documentoCobranca   CPF/CNPJ de cobranca formatado, ou nulo se ainda nao foi informado
     * @param pagamentoDisponivel este ambiente tem chave do Asaas (sem ela so ha o teste gratis)
     */
    record SubscriptionView(String status, boolean liberada, PlanView plano, Instant trialAte, Long diasDeTrial,
                            Instant proximoVencimento, Usage uso, List<PlanView> planos, List<EventView> eventos,
                            boolean temGateway, boolean fundador, String documentoCobranca, boolean pagamentoDisponivel,
                            DiscountView desconto) {
    }

    private final BillingStore store;
    private final GatewayStore gatewayStore;
    private final GatewayProcessor processor;
    private final PaymentGateway gateway;
    private final TransactionTemplate tx;
    private final Clock clock;
    private final FounderService founders;
    private final BillingLimits limits;
    private final int trialDays;
    private final int founderTrialDays;
    private final int founderDiscountPercent;
    private final int founderDiscountMonths;

    SubscriptionService(BillingStore store, GatewayStore gatewayStore, GatewayProcessor processor, PaymentGateway gateway,
                        PlatformTransactionManager txManager, Clock clock, FounderService founders, BillingLimits limits,
                        @Value("${temandei.billing.trial-days:14}") int trialDays,
                        @Value("${temandei.billing.founder-trial-days:30}") int founderTrialDays,
                        @Value("${temandei.billing.founder-discount-percent:50}") int founderDiscountPercent,
                        @Value("${temandei.billing.founder-discount-months:12}") int founderDiscountMonths) {
        this.founders = founders;
        this.limits = limits;
        this.trialDays = trialDays;
        this.founderTrialDays = founderTrialDays;
        this.founderDiscountPercent = founderDiscountPercent;
        this.founderDiscountMonths = founderDiscountMonths;
        this.store = store;
        this.gatewayStore = gatewayStore;
        this.processor = processor;
        this.gateway = gateway;
        this.tx = new TransactionTemplate(txManager);
        this.clock = clock;
    }

    // ------------------------------------------------------------------------------------ cadastro

    /**
     * Escritorio novo: abre o teste gratis (sem cartao). Sao 14 dias, ou 30 se o cadastro veio com um codigo de fundador valido (que
     * fica gravado como usado por este escritorio).
     */
    @EventListener
    void on(OfficeEvents.OfficeCreated event) {
        Instant now = clock.instant();
        boolean founder = event.founderCode() != null && founders.reserve(event.founderCode(), event.officeId());
        int days = founder ? founderTrialDays : trialDays;
        TenantContext.runAs(br.com.temandei.shared.tenant.EscritorioId.of(event.officeId()), () -> tx.executeWithoutResult(status -> {
            store.insertSubscription(UUID.randomUUID(), event.officeId(), DEFAULT_PLAN, now.plus(Duration.ofDays(days)), now);
            if (founder && founderDiscountPercent > 0) {
                store.setDiscount(event.officeId(), founderDiscountPercent);
            }
        }));
        if (founder) {
            LOG.info("Escritorio fundador cadastrado: teste de {} dias, desconto de {}% por {} meses depois da primeira cobranca", days,
                    founderDiscountPercent, founderDiscountMonths);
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
                    limits.usersAndStorage() ? meter(store.users(office) + store.pendingInvites(office, null, now), plan.usuarios()) : null,
                    limits.usersAndStorage() ? meterStorage(store.storageBytes(office), plan.storageBytes()) : null, month.toString());
            Long trialDays = SubscriptionRules.TRIAL.equals(sub.status()) && sub.trialAte() != null
                    ? daysLeft(now, sub.trialAte()) : null;
            Discount discount = store.discount(office);
            DiscountView discountView = discount.percent() > 0
                    ? new DiscountView(discount.percent(), founderDiscountMonths, discount.until(), discount.active(now)) : null;
            return new SubscriptionView(sub.status(), SubscriptionRules.writable(sub.status()), planView(plan, discount, now, limits.usersAndStorage()), sub.trialAte(), trialDays,
                    sub.proximoVencimento(), usage, store.plans().stream().map(p -> planView(p, discount, now, limits.usersAndStorage())).toList(),
                    store.events(office, 15).stream().map(e -> new EventView(e.tipo(), e.ocorridoEm(), e.resultado())).toList(),
                    sub.gatewayId() != null, store.isFounder(office),
                    store.billingDocument(office).map(TaxId::format).orElse(null), gateway.configured(), discountView);
        }));
    }

    // ----------------------------------------------------------------------------- dados de cobranca

    /** Guarda o CPF ou CNPJ de cobranca. Depois que a assinatura existe no gateway o documento nao muda por aqui. */
    SubscriptionView saveBillingData(AuthenticatedUser user, String document) {
        String normalized = TaxId.normalize(document);
        if (!TaxId.valid(normalized)) {
            throw ApiException.badRequest("DOCUMENTO_INVALIDO", "Informe um CPF ou CNPJ válido.");
        }
        UUID office = user.escritorioId();
        inOffice(office, () -> tx.execute(status -> {
            BillingStore.Sub sub = store.subscription(office).orElseThrow(
                    () -> ApiException.notFound("SEM_ASSINATURA", "Este escritório ainda não tem assinatura."));
            if (sub.gatewayId() != null && !SubscriptionRules.CANCELED.equals(sub.status())) {
                throw ApiException.conflict("DOCUMENTO_TRAVADO",
                        "A assinatura já foi criada com o CPF ou CNPJ informado. Para trocá-lo, fale com o suporte.");
            }
            store.setBillingDocument(office, normalized);
            return null;
        }));
        return view(user);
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
            ensureFits(office, target);
            if (sub.gatewayId() != null) {
                try {
                    // o valor da assinatura no Asaas e o que o escritorio paga (com o desconto, se vigente), nao o da tabela
                    gateway.changePlan(sub.gatewayId(), store.discount(office).apply(target.precoCentavos(), clock.instant()), description(target));
                } catch (GatewayException e) {
                    throw translate(e);
                }
            }
            store.setPlan(office, target.codigo());
            return null;
        }));
        return view(user);
    }

    /**
     * Assina: cria o cliente e a assinatura no Asaas. O primeiro vencimento e o ultimo dia do teste gratis (ou hoje, se o teste ja
     * acabou). Exige o CPF/CNPJ de cobranca. Quem paga antes do vencimento tambem fica ativo.
     */
    SubscriptionView subscribe(AuthenticatedUser user, String planCode) {
        UUID office = user.escritorioId();
        requireGateway();
        BillingStore.Plan target = inOffice(office, () -> tx.execute(status -> {
            BillingStore.Sub sub = store.subscription(office).orElseThrow(
                    () -> ApiException.notFound("SEM_ASSINATURA", "Este escritório ainda não tem assinatura."));
            if (SubscriptionRules.CANCELED.equals(sub.status())) {
                throw ApiException.conflict("ASSINATURA_CANCELADA", "A assinatura foi cancelada. Use \"Assinar de novo\".");
            }
            if (sub.gatewayId() != null) {
                throw ApiException.conflict("ASSINATURA_JA_CRIADA", "Este escritório já assinou. Use a fatura para pagar.");
            }
            BillingStore.Plan plan = store.plan(planCode).orElseThrow(() -> ApiException.badRequest("PLANO_INVALIDO", "Esse plano não existe."));
            requireDocument(office);
            if (!plan.codigo().equals(sub.planoCodigo())) {
                ensureFits(office, plan);
                store.setPlan(office, plan.codigo());
            }
            return plan;
        }));
        createAtGateway(office, target, false);
        return view(user);
    }

    /** Depois de cancelada: nova assinatura (fica aguardando o pagamento) e o cancelamento do escritorio e desfeito. */
    SubscriptionView resubscribe(AuthenticatedUser user, String planCode) {
        UUID office = user.escritorioId();
        requireGateway();
        BillingStore.Plan target = inOffice(office, () -> tx.execute(status -> {
            BillingStore.Sub current = store.subscription(office).orElseThrow(
                    () -> ApiException.notFound("SEM_ASSINATURA", "Este escritório ainda não tem assinatura."));
            if (!SubscriptionRules.CANCELED.equals(current.status())) {
                throw ApiException.conflict("ASSINATURA_ATIVA", "A assinatura não está cancelada.");
            }
            BillingStore.Plan plan = store.plan(planCode).orElseThrow(() -> ApiException.badRequest("PLANO_INVALIDO", "Esse plano não existe."));
            requireDocument(office);
            return plan;
        }));
        createAtGateway(office, target, true);
        gatewayStore.clearOfficeCancellation(office);
        return view(user);
    }

    /**
     * Cria cliente e assinatura no Asaas com a linha da assinatura travada: dois cliques seguidos nao criam duas assinaturas. Se o
     * Asaas falhar, nada muda aqui e a pessoa pode tentar de novo (o cliente nao e duplicado: e procurado pelo escritorio).
     */
    private void createAtGateway(UUID office, BillingStore.Plan plan, boolean afterCancellation) {
        gatewayStore.db().inTransaction(() -> {
            BillingStore.Sub sub = gatewayStore.lockByOffice(office).orElseThrow();
            boolean ok = afterCancellation ? SubscriptionRules.CANCELED.equals(sub.status())
                    : sub.gatewayId() == null && !SubscriptionRules.CANCELED.equals(sub.status());
            if (!ok) {
                throw ApiException.conflict("ASSINATURA_JA_CRIADA", "A assinatura já foi criada. Atualize a página.");
            }
            String[] customer = gatewayStore.customerOf(office).orElseThrow();
            String document = gatewayStore.documentOf(office).orElseThrow(() -> missingDocument());
            Instant now = clock.instant();
            Discount discount = gatewayStore.discountOf(office);
            LocalDate firstDue = firstDueDate(sub, afterCancellation, now);
            try {
                String customerId = gateway.findOrCreateCustomer(new PaymentGateway.NewCustomer(customer[0], customer[1], document, office.toString()));
                String subscriptionId = gateway.createSubscription(new PaymentGateway.NewSubscription(customerId, description(plan),
                        discount.apply(plan.precoCentavos(), now), firstDue, office.toString()));
                if (afterCancellation) {
                    gatewayStore.resubscribe(sub.id(), plan.codigo(), subscriptionId, customerId, now);
                } else {
                    gatewayStore.setGateway(sub.id(), subscriptionId, customerId);
                }
                // os meses de desconto comecam na primeira cobranca (so na primeira vez: assinar de novo nao reinicia o relogio)
                gatewayStore.startDiscount(sub.id(), firstDue.plusMonths(founderDiscountMonths).atStartOfDay(GATEWAY_ZONE).toInstant());
            } catch (GatewayException e) {
                throw translate(e);
            }
            return null;
        });
    }

    /** Primeira cobranca: o ultimo dia do teste, se ainda nao passou; senao hoje. */
    private LocalDate firstDueDate(BillingStore.Sub sub, boolean afterCancellation, Instant now) {
        LocalDate today = now.atZone(GATEWAY_ZONE).toLocalDate();
        if (!afterCancellation && SubscriptionRules.TRIAL.equals(sub.status()) && sub.trialAte() != null) {
            LocalDate trialEnd = sub.trialAte().atZone(GATEWAY_ZONE).toLocalDate();
            return trialEnd.isAfter(today) ? trialEnd : today;
        }
        return today;
    }

    // ------------------------------------------------------------------------------- fatura e atualizar

    /** A fatura em aberto (atrasada primeiro) no Asaas, onde o escritorio escolhe Pix, boleto ou cartao. */
    String invoiceUrl(AuthenticatedUser user) {
        BillingStore.Sub sub = ownSubscription(user);
        if (sub.gatewayId() == null) {
            throw ApiException.conflict("SEM_ASSINATURA_NO_GATEWAY", "Assine um plano primeiro para receber a fatura.");
        }
        try {
            return gateway.openInvoiceUrl(sub.gatewayId()).orElseThrow(() -> ApiException.notFound("SEM_FATURA_ABERTA",
                    "Não há fatura em aberto agora. A próxima será enviada por e-mail perto do vencimento."));
        } catch (GatewayException e) {
            throw translate(e);
        }
    }

    /** "Ja paguei": consulta o Asaas agora e corrige o estado, sem esperar o webhook. */
    SubscriptionView refresh(AuthenticatedUser user) {
        BillingStore.Sub sub = ownSubscription(user);
        if (sub.gatewayId() != null && !SubscriptionRules.CANCELED.equals(sub.status())) {
            try {
                processor.syncOffice(user.escritorioId());
            } catch (GatewayException e) {
                throw translate(e);
            }
        }
        return view(user);
    }

    // ----------------------------------------------------------------------------------------- apoio

    private BillingStore.Sub ownSubscription(AuthenticatedUser user) {
        UUID office = user.escritorioId();
        return inOffice(office, () -> tx.execute(status -> store.subscription(office).orElseThrow(
                () -> ApiException.notFound("SEM_ASSINATURA", "Este escritório ainda não tem assinatura."))));
    }

    private void requireGateway() {
        if (!gateway.configured()) {
            throw ApiException.serviceUnavailable("PAGAMENTO_INDISPONIVEL", "O pagamento da assinatura não está disponível neste ambiente.");
        }
    }

    private void requireDocument(UUID office) {
        if (store.billingDocument(office).isEmpty()) {
            throw missingDocument();
        }
    }

    private static ApiException missingDocument() {
        return ApiException.conflict("DADOS_DE_COBRANCA_PENDENTES", "Informe o CPF ou CNPJ do escritório para assinar.");
    }

    private void ensureFits(UUID office, BillingStore.Plan target) {
        Instant now = clock.instant();
        YearMonth month = YearMonth.from(now.atZone(zoneOf(office)));
        long clients = store.activeClients(office, month.toString());
        boolean limited = limits.usersAndStorage();
        long users = limited ? store.users(office) + store.pendingInvites(office, null, now) : 0;
        long bytes = limited ? store.storageBytes(office) : 0;
        if (clients > target.clientesAtivos() || users > target.usuarios() || bytes > target.storageBytes()) {
            throw ApiException.conflict("USO_ACIMA_DO_PLANO", "O uso atual não cabe no plano " + target.nome() + " ("
                    + clients + " clientes ativos no mês, " + users + " usuário(s) e convite(s), " + (bytes / (1024 * 1024))
                    + " MB). Reduza o uso ou escolha um plano maior.");
        }
    }

    /** O que aparece na fatura do Asaas. */
    private static String description(BillingStore.Plan plan) {
        return "TeMandei - plano " + plan.nome();
    }

    private static ApiException translate(GatewayException e) {
        return switch (e.kind()) {
            case REJECTED -> ApiException.badRequest("COBRANCA_RECUSADA", e.getMessage());
            case NOT_CONFIGURED -> ApiException.serviceUnavailable("PAGAMENTO_INDISPONIVEL", "O pagamento da assinatura não está disponível neste ambiente.");
            case UNAVAILABLE, NOT_FOUND -> {
                LOG.warn("Gateway de pagamento indisponivel: {}", e.getMessage());
                yield ApiException.serviceUnavailable("PAGAMENTO_INDISPONIVEL",
                        "Não conseguimos falar com o serviço de pagamento agora. Tente de novo em alguns minutos.");
            }
        };
    }

    private ZoneId zoneOf(UUID office) {
        try {
            return ZoneId.of(store.zone(office));
        } catch (RuntimeException e) {
            return FALLBACK_ZONE;
        }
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

    /** Armazenamento e "mole" (ADR 0039): so e "ACIMA" passando de 150% do plano, quando o escritorio nao cria solicitacao nova. */
    static Meter meterStorage(long used, long limit) {
        int percent = limit <= 0 ? 0 : (int) Math.min(999, used * 100 / limit);
        String level = used > UsageService.storageCeiling(limit) ? "ACIMA"
                : percent >= 100 ? "NO_LIMITE" : percent >= 80 ? "AVISO" : "OK";
        return new Meter(used, limit, percent, level);
    }

    /** O plano como a tabela publica (sem desconto de ninguem). {@code limited}: os planos limitam usuarios e armazenamento? (ADR 0040) */
    static PlanView planView(BillingStore.Plan plan, boolean limited) {
        return planView(plan, Discount.NONE, Instant.EPOCH, limited);
    }

    static PlanView planView(BillingStore.Plan plan, Discount discount, Instant now, boolean limited) {
        Integer discounted = discount.active(now) ? discount.apply(plan.precoCentavos(), now) : null;
        return new PlanView(plan.codigo(), plan.nome(), plan.precoCentavos(), plan.clientesAtivos(), limited ? plan.usuarios() : null,
                limited ? plan.armazenamentoMb() : null, discounted);
    }

    private <T> T inOffice(UUID office, Supplier<T> action) {
        return TenantContext.callWith(TenantContext.Scope.ofEscritorio(office), action);
    }
}
