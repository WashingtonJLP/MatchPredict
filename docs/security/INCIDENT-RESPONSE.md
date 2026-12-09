# Resposta, custódia e rotação

## Contenção e investigação

1. Anote UTC, operador, escopo e motivo do alerta. Retire rotas públicas pelo mecanismo autorizado e mantenha o container antigo desligado com restart desativado. Se houver sinais de escape, C2 ou acesso a dados, isole a VM ou host conforme o escopo.
2. Após autorização, preserve metadados, logs, IDs/digests, eventos, diff e snapshot do container e das imagens. `docker export` não inclui volumes nem configuração da imagem. Faça coleta separada dos volumes. Memória e `/proc` do objeto desligado podem estar indisponíveis. Não religue o container nem execute artefatos.
3. Guarde logs de Cloudflare/Tunnel, DNS, firewall, TrueNAS, SMB, SSH, Tailscale, Neon e provedores. Colete timestamps e Ray IDs. Hash SHA-256, original criptografado, cópia de trabalho redigida e cadeia de custódia com operador, horários, origem e acessos. Exclua evidências apenas com autorização formal.
4. Verifique períodos de exposição, registros de deploy, imagens, containers adjacentes, contas/chaves e serviços novos no host. Revise acessos a datasets e backups pessoais, anomalias de banco e alterações de DNS. Determine impacto aos titulares e obrigações de comunicação com os responsáveis apropriados se houver sinais de acesso a dados.
5. Reconstrua em ambiente confiável conforme [checklist](DEPLOYMENT-CHECKLIST.md). Após publicação autorizada, acompanhe pelo menos um ciclo de uso e de partidas. Registre o que foi comprovado, o que segue como hipótese e os indicadores.

## Rotação após autorização

| Prioridade | Credencial | Ação e impacto |
| --- | --- | --- |
| P0 | Chave Asaas afetada pela saída local do Compose | Rotacionar no ambiente correspondente, verificar acessos e transações e testar PIX em sandbox. Coordenar token do webhook se exposto. |
| P0 se acessível ou com escopo incerto | JWT, deploy/CI/registro e credenciais do túnel | Compare trilhas, imagem e escopo. A troca do JWT invalida sessões existentes e exige login. Revogue chaves de deploy potencialmente acessíveis. No túnel, diferencie credencial JSON local, token de conector remoto e `cert.pem` de gestão. |
| P0 se houve alcance ao backend/host, P1 de outra forma | Neon e `DATABASE_URL` | Separe papel de runtime do papel de migração. Teste nova conexão/papel em branch de staging, atualize a aplicação e revogue a antiga. Considere encerrar conexões antigas. Revise auditoria e alterações no banco. |
| P1 | SMTP, Asaas webhook, Cloudinary, outros tokens do backend | Rotacione conforme escopo, reduza permissões, verifique uso e auth de staging. Coordene transição de webhook e credenciais SMTP. |
| P1 se exposta | VAPID privada e material de subscriptions | Gere par novo, disponibilize a chave pública nova e reinscreva dispositivos. Subscriptions atreladas à chave anterior podem parar de entregar. Preserve preferências. Remoções em massa exigem autorização. |
| Conforme evidências | Senhas de usuários e resets em curso | Avalie o período em que um frontend alterado poderia observar autenticação. Decida sobre invalidação de tokens de reset, sessões ou redefinição de senhas conforme impacto. |

Revise variáveis, logs, layers, imagens, artefatos e histórico com ferramentas de saída redigida. Use nomes de variáveis no relatório. O próprio acesso à evidência pode revelar credenciais. Registre data, responsável e verificação de cada revogação.
