# Reconstrução e publicação segura

## Preparação

- [ ] Autorizar a janela e preservar evidências, imagens, container e logs. Usar [resposta a incidentes](INCIDENT-RESPONSE.md) para revisar escopo e credenciais.
- [ ] Preparar VM/VLAN de apps, firewall e Tailscale. Confirmar Docker Engine com gateway mode `isolated` e Compose com `env_file.format: raw`. Validar ambos os protocolos IP na infraestrutura definitiva segundo [isolamento de rede](NETWORK-ISOLATION.md).
- [ ] Usar checkout limpo e código revisado em máquina confiável. Definir a URL HTTPS pública da API em `NEXT_PUBLIC_API_URL` no build candidato e usar arquivo de backend sintético no build. Executar `docker compose config -q`, `docker compose build --check` e `docker compose build --pull --no-cache`. Use somente digests revisados para bases, sem importar camadas ou artefatos do incidente. Gere SBOM, escaneie as três imagens e registre digests das candidatas. Promova os mesmos artefatos aprovados.
- [ ] Criar `backend/.env.production` em formato literal. Rotacionar credenciais autorizadas e testar Neon com papel mínimo, SMTP com TLS, Web Push de teste, ESPN, Asaas sandbox e Cloudinary separado. Provisionar o volume de lembretes limpo ou migrar apenas estado verificado, com UID 1000 e validação de reconstrução sem duplicidade.
- [ ] Usar `cloudflared/config.example.yml` como referência para conector local. Criar `cloudflared/config.yml` e `cloudflared/credentials.json` fora do Git, legíveis pelo UID 65532 e protegidos no host. Validar ingress com o subcomando `tunnel ingress validate` na imagem aprovada. Se o túnel for gerenciado remotamente, configurar os serviços de origem no painel e adaptar a montagem para arquivo de token por via autorizada.
- [ ] Exercitar cadastro, login, recuperação e reset com contas de teste, papéis administrativos, palpites, classificação, pagamentos sandbox, avatares e telas principais. Exercitar worker e push de staging no desktop, Android e iOS instalado. Confirmar cache de estáticos, revalidação do worker, latência P95, uso de CPU/RAM e ausência de segredos no bundle.
- [ ] Documentar versão, logs, testes e exceções. Reavaliar os CVEs do Go e de `x/net` no conector e os avisos pendentes da glibc. Resolver ou aceitar formalmente riscos residuais com responsável e prazo. Autorizar o corte somente após comprovar a barreira de rede e a política da borda.

## Cloudflare

1. Em **Security > Security rules**, confira **Cloudflare Free Managed Ruleset**, eventos e proteção DDoS. O Free inclui uma regra de rate limit. Priorize os caminhos exatos de login, registro, recuperação e reset. Valide rate sob NAT com seus limiares observados e ação sem quebrar clientes. Planos pagos ampliam quotas, campos e conjuntos de WAF. [Planos WAF](https://developers.cloudflare.com/waf/). [Disponibilidade de rate limiting](https://developers.cloudflare.com/waf/rate-limiting-rules/).
2. Evite desafios genéricos para JSON, preflight, RSC, Server Actions, endpoints de push e webhook Asaas. Bot Fight Mode gratuito é geral e não aceita exceção por Skip. Em planos elegíveis, Super Bot Fight Mode suporta exceções. Observe testes e falsos positivos antes de ativar. [Interoperabilidade](https://developers.cloudflare.com/waf/feature-interoperability/).
3. Confirme os dois registros proxied, TLS mínimo 1.2, HTTPS de borda e nenhum port forward de origem, IP vazado em DNS ou rota privada ampla. Origem HTTP dentro do mesmo Engine em bridge dedicada. Se houver salto entre hosts, use TLS de origem com identidade verificada.
4. Configure bypass de cache para a API, páginas privadas e de autenticação e respostas com autorização. Preserve assets imutáveis e revalidação de `/sw.js`. Observe `CF-Cache-Status`, `Cache-Control`, `Vary` e respostas diferentes de HTML e RSC.
5. Valide IP de cliente e configure `TRUST_PROXY_HOPS` só após confirmar a topologia real e normalização de cabeçalhos na borda. Com zero atrás do conector, o Nest pode agrupar clientes pelo IP do proxy. Use dois clientes de teste, confirme 429 esperado, respostas legítimas e que cabeçalhos de cliente não substituem a identidade efetiva.

## Corte e rollback

- [ ] Subir o projeto novo com nomes/digests distintos dos objetos preservados. Observar healthchecks, mounts, usuário, capabilities, egress e conector antes de mudar a borda.
- [ ] Validar pelo túnel e observar segurança, erros e latência durante tráfego inicial e pelo menos um ciclo de partidas.
- [ ] Se houver falha, retirar a rota pública. Reverter somente a candidato conhecido, corrigido, verificado e compatível com banco e segredos atuais. Na falta de candidato, manter manutenção. A versão/imagem antiga fica preservada fora do fluxo.

## Resultados e limites

A plataforma de staging precisa confirmar TrueNAS, roteador, Tailscale, Cloudflare, conexão Neon e entregas reais de SMTP e push. Nenhuma ação foi realizada nesses ambientes nesta fase. Veja a matriz local abaixo.

| Área | Resultado local |
| --- | --- |
| Lint e TypeScript | Frontend e backend sem erros de lint, com 19 e 1 avisos respectivamente. TypeScript e builds passaram. |
| Testes unitários | Backend 647 em 42 suítes. Frontend 81, incluindo worker e marcador de sessão. |
| Testes e2e e navegador | 17 e2e do backend, com PostgreSQL 17 descartável. Quatro roteiros Chromium passaram com mocks (push, avatar, administração de avatar e restrição mensal), incluindo emulação móvel e orientação de instalação iOS. |
| Docker | Validação dos três Dockerfiles e do Compose. Frontend/backend saudáveis sob hardening e encerramento solicitado ao Compose. Validado ingress e versão do conector sem conectar à Cloudflare. |
| API simulada em produção | Cadastro, login, CORS, palpites, 401/403, preferências push, endpoint de teste indisponível em produção e concorrência do reset com revogação do JWT. Recuperação SMTP com TLS chegou à redefinição com sucesso, usando exclusivamente uma caixa local e certificados efêmeros. |
| ESPN, cache e imagens | Cliente ESPN consultou o placar público diretamente. Frontend serviu home estática, redirecionamento privado, worker e imagem otimizada. Escrita permitida no cache e bloqueada na raiz. P95 de 8,3 ms em 30 GETs seriais no Docker Desktop. A amostra não representa carga de produção ou comparação com a versão anterior. |
| Rede | Portas ausentes, UID, init, raiz somente leitura e capabilities conferidos. Frontend isolado não resolveu backend ou domínio externo de teste e não conectou à porta ativa do PostgreSQL em outra rede. API consultou o mesmo PostgreSQL. Firewall da LAN, NAS, Tailscale e IPv6 na infraestrutura final seguem pendentes. |
| Segredos e imagem | Revisão de 582 artefatos no frontend sem os padrões de segredos testados e sem arquivos env ou npmrc na raiz final. Trivy das três imagens sem alta/crítica nem achados do scanner de segredos. Achados de menor gravidade e sem classificação constam na auditoria. SBOM CycloneDX gerado por imagem. Gitleaks redigido e actionlint executados. |

As imagens foram exercitadas em Linux amd64 via Docker Desktop. CI em GitHub, identidade de proxy e WAF, conexão autorizada ao Neon, entrega de push em aparelhos reais, provedor SMTP de produção, pagamentos e Cloudinary reais exigem staging. A investigação do host, artefatos de produção e rotação de credenciais segue pendente. Nenhum teste usou contas, dados ou comunicação real de usuários.

Para promoção autorizada, declare as três referências imutáveis `image: repositório@sha256:...` em um override, valide a interpolação e execute `docker compose -p matchpredict-recovery -f compose.yaml -f compose.release.yaml up -d --no-build --wait` no ambiente aprovado. Mantenha o nome de projeto distinto para preservar os objetos do incidente.

## Bateria final local antes da integração

A validação usou Node.js 24.24.0, Docker Desktop Linux, PostgreSQL descartável e configuração sintética. A URL pública da API agora exige HTTPS fora do loopback. A validação de configuração também impede que o valor inválido com uma credencial seja incluído na mensagem de erro.

O ensaio de carga executou 400 requisições por cenário para HTML estático do frontend e para `GET /api/v1/users/me` com JWT e consulta ao banco. Foram 2.400 requisições no total, sem erro. As medições incluem leitura do corpo e representam somente o ambiente local.

| Concorrência | Frontend p95 | Backend autenticado p95 |
| ---: | ---: | ---: |
| 5 | 23,2 ms | 11,8 ms |
| 20 | 41,8 ms | 20,2 ms |
| 40 | 58,7 ms | 72,5 ms |

Foram verificados autenticação, cadastro duplicado, CORS, autorização administrativa, palpites, pagamentos e participações em dados sintéticos, ESPN simulado, SMTP/TLS para caixa local, isolamento de inscrições de push e quatro redefinições concorrentes com um único sucesso. A configuração do túnel foi validada em rede desabilitada.

O comparativo do frontend alternou duas passagens por versão, com a mesma base de runtime, rede interna e aquecimento. Foram 4.800 requisições medidas, sem erro. Com 40 clientes, o p95 variou de 64,7 a 69,0 ms na `main` de referência e de 66,4 a 74,8 ms no candidato. O p99 variou de 200,4 a 235,8 ms na referência e de 78,7 a 163,0 ms no candidato. A amostra indica variação no p95 sob maior concorrência e redução no p99. A comparação não abrange o backend nem representa o TrueNAS.
