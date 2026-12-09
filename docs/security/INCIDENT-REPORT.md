# Relatório do incidente

**Situação em 09/12/2026.** O frontend em produção foi desligado e teve a reinicialização automática desativada, segundo o operador. A origem, a abrangência e eventual exposição de dados seguem sob investigação.

## Cronologia e fatos relatados

1. Sem horários informados, foi identificado `redis-se` no container `matchpredict-frontend`. Foram medidos cerca de 200% de CPU, 2,4 GB de memória, 643 processos zumbis e aumento do consumo do servidor de aproximadamente 45 W para 95 W. Os logs do Next.js registraram erros de FormData.
2. O operador associou o processo a `/memfd:kworkerd (deleted)`. O container apresentava `Privileged=false`, `Mounts=[]`, ausência de capabilities adicionais e de compartilhamento explícito do namespace PID do host.
3. Após o desligamento, CPU e memória caíram e os zumbis desapareceram. A verificação preliminar não identificou processo malicioso ativo no host nem alteração suspeita nos containers examinados. Falta registrar a cobertura e a duração da verificação.
4. A auditoria local confirmou Next.js 15.5.4 com App Router no repositório. IDs e digests efetivos das imagens de produção, timestamps UTC, hashes dos artefatos e logs brutos seguem pendentes.

| Tipo | Indicadores relatados |
| --- | --- |
| Processo | `redis-se`, `/memfd:kworkerd (deleted)` |
| Escrita | `/tmp/.redis-server.pid`, `/home/node/.profile`, `/var/tmp/.guard` |
| Diretório | `/var/tmp/.kworkerd/` com `key`, `guard.pid`, `record.json`, `payload.enc`, `c2`, `guard`, `installed`, `.d/tor` e `hash` |
| Operação | Zumbis, CPU/RAM e consumo elétrico anormais, erros de FormData |

## Hipóteses e escopo

- O [CVE-2025-66478](https://nextjs.org/blog/CVE-2025-66478) afetava a versão presente no repositório. React2Shell é a hipótese principal de entrada. Correlacione início da atividade, imagem executada, eventos e metadados de requisições antes de atribuir a causa.
- Considere também origem diretamente exposta, outra falha HTTP, credencial de implantação/túnel e adulteração de imagem ou dependência. Examine o histórico de deploy, acessos administrativos, imagens e outros serviços.
- O consumo é compatível com carga computacional pesada. Os nomes de arquivos sugerem Tor, C2, conteúdo cifrado e persistência. Permanecem possíveis acesso a segredos, alteração do frontend entregue aos usuários, coleta de credenciais e movimentação lateral por rede. A função do processo e seu alcance ainda são indeterminados.
- Revise acessos a Neon, SMB, TrueNAS, Tailscale e provedores. Identifique período, conjunto de dados e possíveis titulares afetados antes de decidir sobre comunicação.

Veja [custódia e procedimentos de resposta](INCIDENT-RESPONSE.md).
