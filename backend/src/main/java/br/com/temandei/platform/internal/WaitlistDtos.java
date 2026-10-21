package br.com.temandei.platform.internal;

import java.util.List;

import jakarta.validation.constraints.AssertTrue;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

/**
 * Inscricao na lista de espera (landing page). A equipe, a faixa de clientes e como o escritorio cobra hoje servem para
 * segmentar a lista antes de qualquer conversa.
 *
 * @param website campo escondido no formulario: pessoas nao o preenchem, robos sim
 */
record WaitlistInput(
        @NotBlank(message = "Informe o seu nome.") @Size(max = 120, message = "O nome é longo demais.") String nome,
        @NotBlank(message = "Informe o seu e-mail.") @Email(message = "Informe um e-mail válido.")
        @Size(max = 200, message = "O e-mail é longo demais.") String email,
        @Size(max = 30, message = "O WhatsApp é longo demais.") String whatsapp,
        @NotBlank(message = "Conte o tamanho da sua equipe.")
        @Pattern(regexp = "SOZINHO|DE_2_A_5|DE_6_A_10|MAIS_DE_10", message = "Escolha o tamanho da equipe.") String equipe,
        @NotBlank(message = "Conte quantos clientes você atende.")
        @Pattern(regexp = "ATE_50|DE_51_A_150|DE_151_A_300|MAIS_DE_300", message = "Escolha a faixa de clientes.")
        String clientes,
        List<@Pattern(regexp = "WHATSAPP|EMAIL|PLANILHA|FERRAMENTA|NAO_COBRO", message = "Opção inválida.") String> comoCobra,
        @Size(max = 100, message = "O nome da ferramenta é longo demais.") String ferramenta,
        @Size(max = 60) String origem,
        @Size(max = 200) String website,
        @AssertTrue(message = "Para entrar na lista, aceite que usemos seus dados para falar com você.") boolean consentimento) {
}

record WaitlistResult(boolean ok) {
}
