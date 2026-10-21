package br.com.temandei.identity.internal;

import java.time.Clock;

import jakarta.servlet.DispatcherType;

import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configurers.AbstractHttpConfigurer;
import org.springframework.security.core.userdetails.UserDetailsService;
import org.springframework.security.core.userdetails.UsernameNotFoundException;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.authentication.HttpStatusEntryPoint;
import org.springframework.security.web.authentication.www.BasicAuthenticationFilter;
import org.springframework.security.web.context.HttpSessionSecurityContextRepository;
import org.springframework.security.web.context.SecurityContextHolderFilter;
import org.springframework.security.web.context.SecurityContextRepository;
import org.springframework.security.web.csrf.CookieCsrfTokenRepository;
import org.springframework.security.web.csrf.CsrfTokenRequestAttributeHandler;

/**
 * Seguranca HTTP (decisao 2): sessao por cookie no Spring Session JDBC, CSRF por cookie legivel pelo
 * Angular (XSRF-TOKEN / X-XSRF-TOKEN), 401 em JSON em vez de redirecionar para uma tela de login.
 * <p>
 * Permissoes: so a validacao do codigo aceita a sessao parcial (senha certa, 2FA ativo, codigo pendente);
 * todo o resto de /api exige o papel, que so e concedido depois dessa etapa.
 */
@Configuration
class SecurityConfig {

    @Bean
    SecurityContextRepository securityContextRepository() {
        return new HttpSessionSecurityContextRepository();
    }

    /** O login e feito pelo AuthController; este bean existe so para o Boot nao gerar uma senha aleatoria. */
    @Bean
    UserDetailsService noUserDetailsService() {
        return username -> {
            throw new UsernameNotFoundException("Login e feito por /api/auth/login");
        };
    }

    @Bean
    SecurityFilterChain securityFilterChain(HttpSecurity http, SecurityContextRepository repository, Clock clock,
                                            IdentityProperties properties) throws Exception {
        http
                .csrf(csrf -> csrf
                        .csrfTokenRepository(CookieCsrfTokenRepository.withHttpOnlyFalse())
                        .csrfTokenRequestHandler(new CsrfTokenRequestAttributeHandler())
                        // Rotas sem sessao: o cliente final nao tem cookie; a credencial e o token do link ou a
                        // assinatura da URL, e nada aqui usa o usuario logado (nao ha o que forjar).
                        .ignoringRequestMatchers("/api/public/**", "/api/storage/**", "/api/webhooks/**", "/api/operador/**"))
                .securityContext(context -> context.securityContextRepository(repository))
                .formLogin(AbstractHttpConfigurer::disable)
                .httpBasic(AbstractHttpConfigurer::disable)
                .logout(AbstractHttpConfigurer::disable)
                // Padrao do Spring (nosniff, HSTS, cache) e X-Frame-Options SAMEORIGIN em vez de DENY: o painel mostra o arquivo
                // enviado num iframe do proprio site; outros sites continuam sem poder embutir nada daqui.
                .headers(headers -> headers.frameOptions(frame -> frame.sameOrigin()))
                .exceptionHandling(errors -> errors.authenticationEntryPoint(
                        new HttpStatusEntryPoint(HttpStatus.UNAUTHORIZED)))
                .authorizeHttpRequests(auth -> auth
                        .dispatcherTypeMatchers(DispatcherType.ERROR, DispatcherType.FORWARD).permitAll()
                        .requestMatchers("/actuator/health", "/actuator/health/**").permitAll()
                        .requestMatchers(HttpMethod.GET, "/api/auth/csrf").permitAll()
                        .requestMatchers(HttpMethod.POST, "/api/auth/register", "/api/auth/login").permitAll()
                        .requestMatchers(HttpMethod.GET, "/api/convites/*").permitAll()
                        .requestMatchers(HttpMethod.POST, "/api/convites/*/aceitar").permitAll()
                        // esqueci a senha e confirmar e-mail: a credencial e o token do link
                        .requestMatchers(HttpMethod.POST, "/api/auth/senha/esqueci").permitAll()
                        .requestMatchers(HttpMethod.GET, "/api/auth/senha/redefinir/*").permitAll()
                        .requestMatchers(HttpMethod.POST, "/api/auth/senha/redefinir/*", "/api/auth/email/verificar/*",
                                "/api/auth/email/trocar/*").permitAll()
                        .requestMatchers("/api/usuarios/**").hasRole("ADMIN")
                        // configuracoes do escritorio: todos consultam, so administradores alteram (logo, cancelamento...)
                        .requestMatchers(HttpMethod.GET, "/api/escritorio", "/api/escritorio/logo").hasAnyRole("ADMIN", "COLAB")
                        .requestMatchers("/api/escritorio/**").hasRole("ADMIN")
                        .requestMatchers("/api/public/**", "/api/storage/**").permitAll()
                        // retornos do provedor de e-mail: a credencial e o segredo compartilhado, conferido pelo controlador
                        .requestMatchers(HttpMethod.POST, "/api/webhooks/email").permitAll()
                        // webhook do gateway de pagamento: a credencial e a assinatura do corpo, conferida pelo gateway da cobranca
                        .requestMatchers(HttpMethod.POST, "/api/webhooks/gateway").permitAll()
                        // painel do operador: nao e usuario de escritorio; a credencial e o token do operador, conferido pelo controlador
                        .requestMatchers("/api/operador/**").permitAll()
                        // assinatura: todos consultam, so administradores trocam de plano ou assinam de novo; o simulador e so de administrador
                        .requestMatchers(HttpMethod.GET, "/api/assinatura").hasAnyRole("ADMIN", "COLAB")
                        .requestMatchers("/api/assinatura/**", "/api/simulacao/**").hasRole("ADMIN")
                        .requestMatchers("/api/auth/me", "/api/auth/logout").authenticated()
                        .requestMatchers("/api/auth/2fa/verify").hasAuthority(AuthStage.AUTHORITY_VERIFY)
                        // status, setup, confirm e disable caem na regra abaixo: exigem login completo
                        .requestMatchers("/api/**").hasAnyRole("ADMIN", "COLAB")
                        .anyRequest().denyAll())
                .addFilterBefore(new AbsoluteSessionTimeoutFilter(clock, properties.sessionMaxAge()),
                        SecurityContextHolderFilter.class)
                .addFilterAfter(new TenantContextFilter(), SecurityContextHolderFilter.class)
                .addFilterAfter(new CsrfCookieFilter(), BasicAuthenticationFilter.class);
        return http.build();
    }
}
