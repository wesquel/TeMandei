# 0004. ArchUnit puro com poucas regras

Status: aceita

Cinco regras no `make check`: internal privado por módulo, sem acesso ao internal de outro módulo, sem ciclos, repositórios exigem `EscritorioId` (ou `@SystemScope`) e comunicação entre módulos só pela API pública ou eventos do Spring. Cada regra tem teste que prova que falha quando violada. Reavaliar o Spring Modulith na Fase 4.

**Por quê:** não complicar o MVP.
