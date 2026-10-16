package br.com.coleta.identity.internal;

import java.time.Clock;

import jakarta.servlet.DispatcherType;

import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.security.config.Customizer;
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
 * Permissoes: as rotas do 2FA aceitam sessoes parciais; todo o resto de /api exige o papel, que so e
 * concedido depois do 2FA.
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
                        .csrfTokenRequestHandler(new CsrfTokenRequestAttributeHandler()))
                .securityContext(context -> context.securityContextRepository(repository))
                .formLogin(AbstractHttpConfigurer::disable)
                .httpBasic(AbstractHttpConfigurer::disable)
                .logout(AbstractHttpConfigurer::disable)
                .headers(Customizer.withDefaults())
                .exceptionHandling(errors -> errors.authenticationEntryPoint(
                        new HttpStatusEntryPoint(HttpStatus.UNAUTHORIZED)))
                .authorizeHttpRequests(auth -> auth
                        .dispatcherTypeMatchers(DispatcherType.ERROR, DispatcherType.FORWARD).permitAll()
                        .requestMatchers("/actuator/health", "/actuator/health/**").permitAll()
                        .requestMatchers(HttpMethod.GET, "/api/auth/csrf").permitAll()
                        .requestMatchers(HttpMethod.POST, "/api/auth/register", "/api/auth/login").permitAll()
                        .requestMatchers("/api/auth/me", "/api/auth/logout").authenticated()
                        .requestMatchers("/api/auth/2fa/verify").hasAuthority(AuthStage.AUTHORITY_VERIFY)
                        .requestMatchers("/api/auth/2fa/setup", "/api/auth/2fa/confirm").hasAnyAuthority(
                                AuthStage.AUTHORITY_SETUP, "ROLE_ADMIN", "ROLE_COLAB")
                        .requestMatchers("/api/**").hasAnyRole("ADMIN", "COLAB")
                        .anyRequest().denyAll())
                .addFilterBefore(new AbsoluteSessionTimeoutFilter(clock, properties.sessionMaxAge()),
                        SecurityContextHolderFilter.class)
                .addFilterAfter(new TenantContextFilter(), SecurityContextHolderFilter.class)
                .addFilterAfter(new CsrfCookieFilter(), BasicAuthenticationFilter.class);
        return http.build();
    }
}
