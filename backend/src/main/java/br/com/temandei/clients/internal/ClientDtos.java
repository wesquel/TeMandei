package br.com.temandei.clients.internal;

import java.util.List;
import java.util.UUID;

import jakarta.validation.Valid;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

record ContactInput(
        @NotBlank(message = "Informe o nome do contato.") @Size(max = 120, message = "O nome do contato é longo demais.")
        String nome,
        @Email(message = "Informe um e-mail válido.") @Size(max = 200, message = "O e-mail é longo demais.")
        String email,
        @Size(max = 40, message = "O telefone é longo demais.") String telefone,
        String canalPreferido,
        Boolean principal,
        Boolean recusouMensagens) {
}

record ClientInput(
        @NotBlank(message = "Informe o nome do cliente.") @Size(max = 160, message = "O nome do cliente é longo demais.")
        String nome,
        @Size(max = 10, message = "Use no máximo 10 etiquetas.") List<@Size(min = 1, max = 40, message = "Cada etiqueta pode ter até 40 caracteres.") String> etiquetas,
        @Size(max = 20, message = "Use no máximo 20 contatos.") List<@Valid ContactInput> contatos) {
}

record ClientUpdate(
        @NotBlank(message = "Informe o nome do cliente.") @Size(max = 160, message = "O nome do cliente é longo demais.")
        String nome,
        @Size(max = 10, message = "Use no máximo 10 etiquetas.") List<@Size(min = 1, max = 40, message = "Cada etiqueta pode ter até 40 caracteres.") String> etiquetas) {
}

record ContactView(UUID id, String nome, String email, String telefone, String canalPreferido, boolean principal,
                   boolean recusouMensagens, boolean emailInvalido) {
}

record ClientView(UUID id, String nome, List<String> etiquetas, boolean arquivado, List<ContactView> contatos) {
}

record PrincipalContactView(String nome, String email, String telefone) {
}

record ClientSummaryView(UUID id, String nome, List<String> etiquetas, boolean arquivado, int totalContatos,
                         PrincipalContactView contatoPrincipal) {
}

record ClientPage(List<ClientSummaryView> itens, long total, int pagina, int tamanho) {
}
