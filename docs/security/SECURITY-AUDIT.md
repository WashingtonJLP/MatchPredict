# Auditoria de segurança

Referência 09/12/2026. Base `eda8898`, ramo `develop` limpo. Inventário inicial do lockfile com Next 15.5.4, React 19.1.0, NestJS 11.1.28, Prisma 6.19.3, Express 5.2.1, Multer 2.2.0, Axios 1.19.0/1.18.1 e Nodemailer 9.0.5. O Docker usava Node 20 Alpine e cloudflared flutuante. A estrutura, os dois lockfiles, as configurações, as rotas, os providers, a autenticação, o SQL manual, os uploads e o worker foram revisados localmente.

| Gravidade | Origem e evidência | Impacto e condição | Correção local ou dependência |
| --- | --- | --- | --- |
| Crítica | Next.js 15.5.4 com App Router, [CVE-2025-66478](https://nextjs.org/blog/CVE-2025-66478) | Execução remota sem autenticação nas versões afetadas. A causa do incidente continua em investigação. | Next.js 16.5.1 da linha estável, com React/React DOM 19.3.1. [Release](https://github.com/vercel/next.js/releases/tag/v16.5.1). |
| Crítica | `proxy-addr` 2.0.7 transitivo, [GHSA-jqcg-44mw-7w3h](https://github.com/advisories/GHSA-jqcg-44mw-7w3h) | Controles baseados no IP do cliente podem ser contornados, conforme topologia e configuração do proxy. | Atualização transitiva. Validação da cadeia Cloudflare/Nest ainda necessária. |
| Alta | Porta do frontend publicada em todas as interfaces, rede compartilhada e túnel no namespace do host | Acesso à origem e potencial movimentação lateral, sujeitos a roteamento e firewall. | Portas removidas, origens em redes internas isoladas e saída segregada. Barreira externa pendente. |
| Alta | Next.js anterior aos patches posteriores de RSC e otimização de imagem | DoS e exposição nas condições dos advisories. A auditoria não encontrou uso de `next/image`. | Atualização além da primeira correção. [RSC](https://react.dev/blog/2025/12/11/denial-of-service-and-source-code-exposure-in-react-server-components). [Next.js](https://github.com/vercel/next.js/security/advisories). |
| Alta | Nest/Multer, Axios, body-parser, follow-redirects, js-yaml, Nodemailer, Zod e transitivas | DoS, tratamento inseguro de entradas e redirecionamentos conforme pacote. Multer tem superfície real em avatar, Swagger era restrito ao desenvolvimento e parte do Zod executa no navegador. | Atualizações seletivas. [Multer](https://github.com/advisories/GHSA-q7qp-rjg7-q26m), [body-parser](https://github.com/advisories/GHSA-27r3-jxmh-p828), [Axios](https://github.com/axios/axios/security/advisories), [Zod](https://github.com/advisories/GHSA-mrhx-c7xc-m3w5). |
| Média | Leituras e gravações separadas no reset e nenhum incremento de `authVersion` | Dois pedidos com token válido podiam redefinir a senha. JWT anterior sobrevivia à troca de senha. | Consumo condicionado a conta ativa, hash e validade na própria atualização, com incremento de versão. |
| Média | JWT no `localStorage` e em cookie sem `Secure` | Um XSS pode ler o bearer. O cookie anterior também entregava o JWT à origem Next e à borda. | Cookie de navegação passa a guardar só marcador e usa `Secure` sob HTTPS. O bearer em `localStorage` é residual. Nova autenticação substitui os cookies antigos. |
| Média | URLs referenciadas pela ESPN e redirecionamento automático; Web Push validava somente hostname | Destino indevido se um upstream ou o DNS autorizado for manipulado. Entrada direta por HTTP para esse cenário não foi confirmada. | Restrição de origem e redirecionamentos no ESPN, validação dos IPs DNS no socket de Web Push. |
| Média | SMTP sem STARTTLS obrigatório no modo não implícito, com resposta e pilha do provedor em log | Exposição condicionada a intermediação ou ao conteúdo retornado pelo provedor. | STARTTLS ou TLS implícito, timeouts e logs resumidos. |
| Média | Interpolação de `$` no arquivo de ambiente do Compose | Uma validação local exibiu parte de uma credencial Asaas na saída da ferramenta. Também pode truncar valores em runtime. | Arquivo de produção em formato literal. Rotacionar a credencial correspondente após autorização. |
| Baixa | Ausência de cabeçalhos sistemáticos de cache privado, enquadramento e referrer | Cache indevido, clickjacking e vazamento do URL de reset pelo Referer. | Helmet, CSP no frontend, `no-store` na API e referrer desabilitado. |
| Informativa | Raiz gravável, privilégios padrão e imagens flutuantes | Persistência e reprodução ficam mais difíceis de controlar. | Controles de [hardening](HARDENING.md). |

## Cobertura e riscos de aplicação

- Nest usa bearer JWT com expiração e consulta da conta ativa, função e versão atuais. Guards separam papéis e recursos por usuário. Logout limpa a sessão do dispositivo e a inscrição push associada. Refresh e revogação global no logout não fazem parte do fluxo atual.
- Recuperação usa token aleatório com hash embutido no banco e validade de 30 minutos. O texto é uniforme. O tempo de resposta, os conflitos no cadastro e throttling em memória ainda merecem atenção, especialmente com vários processos ou usuários atrás do mesmo NAT.
- Os DTOs rejeitam campos desconhecidos. Consultas manuais encontradas parametrizam valores ou usam SQL constante. Na revisão não foram identificados SQL inseguro, shell acionado por request, upload arbitrário para filesystem ou Server Actions criadas pela aplicação. Há App Router/RSC. Webhook Asaas usa comparação em tempo constante e confirmação no provedor.
- Avatar exige autenticação e validação de formato/tamanho. Web Push exige JWT para vincular/remover, verifica o proprietário, limita inscrições por usuário e concentra a chave privada no servidor. O worker restringe alvos de clique e verifica inscrição/validade. Trate endpoints, chaves de inscrição e metadados como dados restritos.
- O proxy do frontend ajuda na navegação. Autorização de dados fica no Nest. A CSP conserva scripts inline necessários à renderização estática atual. Nonces/hashes e a migração do bearer para sessão HttpOnly exigem revisão da arquitetura, cache e CSRF.

## Cadeia de fornecimento e exposição

O primeiro `npm audit` apontou 30 entradas no frontend (3 críticas, 14 altas, 13 moderadas) e 47 no backend (3 críticas, 15 altas, 29 moderadas), incluindo dependentes indiretos. Os tarballs presentes nos lockfiles iniciais apontavam ao registro npm oficial. Os indicadores de scripts de instalação foram revisados para Prisma, bcrypt, Sharp, fsevents, unrs-resolver e telemetria Scarf. Builds usam `--ignore-scripts` com geração explícita de Prisma. Essa inspeção não comprova a integridade de imagens antigas no host.

Os três arquivos de ambiente locais estão ignorados. O contexto Docker agora permite somente arquivos enumerados. O build do frontend recebe a URL pública de API. A busca por padrões no histórico, sem exibir valores, identificou uma URL de fixture de teste de PostgreSQL descartável. A investigação de imagens, logs, backups e layers de produção permanece pendente.

Resultados operacionais no [checklist](DEPLOYMENT-CHECKLIST.md) e credenciais em [resposta a incidentes](INCIDENT-RESPONSE.md).

## Versões e riscos residuais

| Componente | Antes | Depois |
| --- | --- | --- |
| Next.js e eslint-config-next | 15.5.4 | 16.5.1 |
| React e React DOM | 19.1.0 | 19.3.1 |
| Nest common, core, platform-express e testing | 11.1.28 | 11.2.12 |
| Nest Swagger | 11.4.6 | 11.4.8 |
| Axios no frontend e no backend | 1.19.0 e 1.18.1 | 1.22.0 |
| Nodemailer | 9.0.5 | 10.6.6 |
| Zod e shadcn | 4.4.3 e 4.18.0 | 4.6.7 e 4.24.1. shadcn é usado pelo build CSS. |
| Multer, proxy-addr e body-parser no backend | 2.2.0, 2.0.7 e 2.3.0 | 2.5.0, 2.0.8 e 2.4.0 |
| follow-redirects e brace-expansion principais | 1.16.0 e 1.1.18/1.1.16 | 1.16.3 e 1.1.22 |
| Jest, ts-jest e typescript-eslint no backend | 30.4.2, 29.4.11 e 8.64.0 | 30.5.2, 29.4.15 e 8.75.0 |
| Helmet e ipaddr.js no backend | Helmet ausente, ipaddr.js 1.9.1 transitivo | Helmet 8.3.1, ipaddr.js 2.5.0 direto para validar o DNS de push |
| Node e conector | Node 20 Alpine e cloudflared latest | Node 24.24.0 Trixie para build, binário Node em distroless e cloudflared 2026.12.0 em distroless estático |
| Prisma | 6.19.3 | Client 6.19.3, CLI 6.19.3 restrita ao build/migração |

- O audit final do frontend aponta zero entradas. No backend, `npm audit --omit=dev --omit=optional` corresponde à instalação da imagem e aponta zero. A auditoria completa do backend aponta **4 altas e 19 moderadas**. As quatro altas incluem os dependentes da CLI Prisma para dois avisos, [deepmerge-ts](https://github.com/advisories/GHSA-ggr8-5vv4-36mx) e [effect](https://github.com/advisories/GHSA-7589-6fvf-x4pw). O runtime final foi verificado sem a CLI. O build usa schema do próprio repositório. Atualizar Prisma para 7 requer avaliar o adaptador PostgreSQL, TLS, migrações e a configuração Neon. Entre as moderadas de desenvolvimento, glob/minimatch afetam padrões de build e testes. Use somente checkout revisado no CI.
- O primeiro scan Debian 12 incluiu zlib/MiniZip, util-linux, glibc e ferramentas trazidas pela base Node, além do tar distribuído com npm. O primeiro scan do cloudflared incluiu glibc e libssl. Os estágios finais distroless e o conector estático retiraram essas ocorrências altas/críticas do scan de runtime. [Tracker Debian zlib](https://security-tracker.debian.org/tracker/CVE-2023-45853). [Tracker Debian glibc](https://security-tracker.debian.org/tracker/CVE-2026-136270).
- O scan completo das imagens de aplicação contabilizou, por imagem, 25 médias, 12 baixas e 3 sem gravidade atribuída. Estas últimas são CVE-2026-145112, CVE-2026-146837 e CVE-2026-146838 na glibc do Trixie, sem versão corrigida informada no tracker. Os caminhos envolvem funções de regex ou conversão/locale, com alcance na aplicação ainda sem comprovação. Atualize a base quando Debian/Distroless publicar correção. [Rastreamento Debian da glibc](https://security-tracker.debian.org/tracker/source-package/glibc).
- Trivy listou 8 entradas sem gravidade atribuída (6 CVEs únicas) no binário cloudflared 2026.12.0, em Go 1.27.4 e `x/net` v0.62.0. As correções indicadas são Go 1.27.5 e `x/net` v0.64.0. São achados distintos das bibliotecas Debian retiradas da imagem. Antes do corte, revisar alcance nos protocolos do túnel e priorizar binário oficial recompilado, mantendo portas de origem e métricas fora de exposição direta. [Release Go 1.27.5](https://go.dev/doc/devel/release). [Releases cloudflared](https://github.com/cloudflare/cloudflared/releases).
- A análise Gitleaks de 113 commits identificou duas senhas ilustrativas em documentação/teste e um badge público idêntico ao template oficial do NestJS. As exceções são três impressões digitais exatas em `.gitleaksignore`. A nova varredura redigida não encontrou outros resultados. Incidentes em artefatos externos, credenciais ainda válidas e uso indevido da origem permanecem no escopo forense.
- As regras novas de lint de pureza de renderização e setState em efeitos do React foram mantidas como avisos para evitar refatoração das telas durante a atualização. A configuração do CI mantém os controles de segurança.

## Inventário das alterações

| Área | Caminhos |
| --- | --- |
| Documentos criados | Os seis documentos em `docs/security/` |
| Segurança automatizada | Criados `.github/workflows/security.yml`, `.github/dependabot.yml` e `.gitleaksignore` |
| Infraestrutura | Alterados `compose.yaml`, `.gitignore`, Dockerfiles e contextos de `frontend/` e `backend/`. Criados `cloudflared/Dockerfile`, `cloudflared/.dockerignore` e `cloudflared/config.example.yml` |
| Frontend | Alterados `package.json`, `package-lock.json`, `next.config.ts`, `eslint.config.mjs`, `tsconfig.json`, `src/lib/auth-storage.ts`. Movido `middleware.ts` para `src/proxy.ts`. Criado `src/lib/auth-storage.test.ts` |
| Backend | Alterados `package.json`, `package-lock.json`, `src/main.ts`, `src/app.module.ts`, cliente ESPN, serviço Prisma, autenticação, SMTP, Web Push e pequenos ajustes de lint em competições e jogos diários. Adicionados testes do cliente ESPN e do filtro Push. Atualizados testes de autenticação, SMTP e o e2e HTTP |
| Guias existentes | Atualizados `README.md` e `docs/06-arquitetura.md` |
