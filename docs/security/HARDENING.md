# Hardening e manutenção

| Controle | Implementação |
| --- | --- |
| Build | Node.js 24.24.0 Trixie slim no build, binário do Node e aplicações em Debian 13 distroless no runtime. O túnel copia o binário oficial cloudflared 2026.12.0 para distroless estático. Digests fixados e nenhuma das imagens finais contém shell ou gerenciador de pacotes. |
| Supply chain | `npm ci --ignore-scripts`, geração explícita do Prisma e contextos permitidos por lista. Pacotes APT assinados do build variam com o índice Debian. A CLI Prisma, os peers opcionais e as dependências de desenvolvimento ficam fora do runtime. Promova ou reverta por digest do artefato aprovado. |
| Isolamento | UID/GID 1000 em frontend/backend e 65532 no túnel. Raiz somente leitura, capabilities removidas, `no-new-privileges`, seccomp padrão do Engine e AppArmor padrão quando habilitado no host. |
| Escrita | `/tmp` e cache Next em tmpfs com `nosuid,nodev,noexec`. O cache local é efêmero. O backend monta só o volume de lembretes. O túnel monta dois arquivos específicos em modo somente leitura. |
| Operação | Init, encerramento gracioso, desconexão Prisma, healthchecks de frontend/backend e rotação local em 5 arquivos de 10 MB por serviço. Monitore o conector via painel Cloudflare. |
| Desempenho | Sem quotas de CPU, memória ou processos. Páginas estáticas permanecem prerenderizadas. Meça latência, cache, CPU e memória no ambiente representativo. |

Essas medidas diminuem os locais de alteração e os privilégios do processo. Código em memória, escrita nos diretórios permitidos e acesso a destinos liberados continuam possíveis.

## Segredos operacionais

Crie `backend/.env.production` com linhas literais `NOME=valor` e sem aspas externas. Compose precisa suportar `env_file.format: raw` a partir de 2.30. Use `docker compose config -q`. Evite imprimir a configuração efetiva ou inspecionar `Config.Env` em logs compartilhados. Proteja arquivos com permissões de operador, limite acesso ao daemon e não envie segredos de backend ao build. Só a URL pública de API é argumento do frontend.

Separe a conta Neon de runtime, com DML e privilégios mínimos, da conta de migração, fora do container de produção. Valide TLS com verificação de identidade suportada pelo driver. Proteja JSON do túnel, backups e estado push. Uma migração para segredos em arquivos exige que os consumidores leiam explicitamente os arquivos e continua condicionada ao controle de operadores do Docker.

## Monitoramento

- Estabeleça linha de base de CPU, memória, processos, zumbis e p95 em horários comuns e de partidas. Use relatórios do TrueNAS, `docker stats --no-stream`, `docker top`, eventos de saúde/reinício e consumo de energia. Alerta de recurso deve avisar sem desligar automaticamente.
- Compare filesystem e digests, revise `docker diff`, conexões incomuns, DNS e eventos de firewall. Acompanhe 401, 429, 5xx, erros de FormData, fila de push, falhas SMTP e conector. Preserve logs de incidentes antes da rotação e masque tokens, cookies, corpos de auth, URLs de reset e endpoints de push.
- Use Dependabot e CI para auditorias npm, Gitleaks redigido, Trivy e SBOM. CodeQL roda em repositório público ou privado com licença/configuração habilitada. Mantenha triagem de alertas do código e do ambiente de build. O servidor doméstico não precisa executar os scanners continuamente.

Veja [validação das redes](NETWORK-ISOLATION.md) e [reconstrução](DEPLOYMENT-CHECKLIST.md).
