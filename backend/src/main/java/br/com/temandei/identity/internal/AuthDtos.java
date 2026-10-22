package br.com.temandei.identity.internal;

import java.util.List;
import java.util.UUID;

import br.com.temandei.identity.AuthenticatedUser;

import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

record RegisterRequest(
        @NotBlank(message = "Informe o nome do escritório.") @Size(max = 120, message = "O nome do escritório é longo demais.")
        String nomeEscritorio,
        @NotBlank(message = "Informe o seu nome.") @Size(max = 120, message = "O nome é longo demais.")
        String nome,
        @NotBlank(message = "Informe o e-mail.") @Email(message = "Informe um e-mail válido.")
        @Size(max = 200, message = "O e-mail é longo demais.")
        String email,
        @NotBlank(message = "Informe a senha.") @Size(max = 128, message = "A senha pode ter no máximo 128 caracteres.")
        String senha,
        @Size(max = 60, message = "O código de fundador é longo demais.") String codigoFundador) {
}

record LoginRequest(
        @NotBlank(message = "Informe o e-mail.") @Size(max = 200) String email,
        @NotBlank(message = "Informe a senha.") @Size(max = 128) String senha) {
}

record CodeRequest(
        @NotBlank(message = "Informe o código.") @Size(max = 32, message = "Código inválido.") String codigo) {
}

record DisableTwoFactorRequest(
        @NotBlank(message = "Informe a sua senha.") @Size(max = 128) String senha,
        @NotBlank(message = "Informe o código.") @Size(max = 32, message = "Código inválido.") String codigo) {
}

/** Estado do 2FA para a tela de Seguranca. */
record TwoFactorStatusResponse(boolean ativo, int codigosRecuperacaoRestantes) {
}

record UserView(UUID id, UUID escritorioId, String nome, String email, String papel, boolean emailVerificado) {

    static UserView of(AuthenticatedUser user, boolean emailVerified) {
        return new UserView(user.userId(), user.escritorioId(), user.nome(), user.email(), user.papel().name(), emailVerified);
    }
}

/** {@code status}: OK (login completo) ou MFA_REQUIRED (2FA ativo: falta digitar o codigo). */
record SessionResponse(String status, UserView usuario) {
}

record TwoFactorSetupResponse(String segredo, String otpauthUri) {
}

record TwoFactorConfirmResponse(String status, List<String> codigosRecuperacao) {
}
