# NavItem

Item da barra lateral com ícone, rótulo, contador opcional e estado ativo.

**O consumidor fornece:** `children` (rótulo), `icon`, `active`, `count`, `href` / `onClick`.

- Coloque dentro de `<nav class="an-sidebar">`, que usa `surface-brand` (navy no tema escuro).
- Agrupe com `<div class="an-sidebar-group">` em `overline`.
- Só um item `active` por vez; o ícone ativo fica preenchido.
