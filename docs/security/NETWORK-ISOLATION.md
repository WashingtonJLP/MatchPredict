# Isolamento de rede

```mermaid
flowchart LR
    U[Navegador] --> CF[Cloudflare]
    T[cloudflared] -->|7844 UDP ou TCP| CF
    T -->|web-origin| F[Frontend]
    T -->|api-origin| B[Backend]
    B -->|backend-egress| FW[Firewall da VM e da VLAN]
    T -->|tunnel-egress| FW
    FW --> E[DNS, Neon, ESPN, SMTP, Web Push, Cloudinary, Asaas]
    FW -. bloqueia .-> LAN[TrueNAS, SMB, SSH, LAN e Tailscale]
```

| Origem | Destino | Comunicação |
| --- | --- | --- |
| cloudflared | `frontend:3000`, `backend:3000` | Bridges internas distintas, gateway `isolated` sem IP no dispositivo de bridge do host. Sem portas publicadas e sem rede do host. |
| Frontend | Backend | A API é acessada pelo navegador via HTTPS. A origem Next está exclusivamente em `web-origin`, sem ligação direta com backend ou Neon. |
| Backend | Neon | TCP 5432 para FQDN do endpoint com TLS e verificação do servidor. |
| Backend | ESPN, Web Push, Cloudinary, Asaas | HTTPS 443 para os destinos correspondentes. Avatares e escudos/CDN consumidos pelo navegador são tráfego do usuário. |
| Backend | SMTP | FQDN do provedor e porta TLS implícita 465 ou STARTTLS 587, conforme configuração. |
| cloudflared | Cloudflare | UDP/TCP 7844, mais portas documentadas se a função selecionada exigir. |
| Egress | DNS | Resolvedor autorizado para a zona de aplicativos. Restringir DNS alternativo, DoT e DoH. |

As redes de egress são bridges e podem alcançar o host e a LAN na ausência de firewall. O tráfego entre membros da mesma bridge é bidirecional. O conector participa das duas redes de origem. Resolva e teste DNS, IPv6, NAT e caminhos do host no ambiente definitivo. [Docker gateway mode](https://docs.docker.com/engine/network/port-publishing/). [Cloudflare Tunnel com firewall](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/configure-tunnels/tunnel-with-firewall/).

## TrueNAS, roteador e firewall

1. Use host dedicado ou VM Linux com NIC VirtIO numa VLAN exclusiva de apps e firewall de saída. No TrueNAS utilize os recursos oficiais de VLAN/bridge e VM **da versão instalada** pela interface administrativa. A VLAN de apps deve ficar sem endereços administrativos, SMB ou Tailscale do NAS. Use NIC dedicada ou trunk e perfis de VLAN no switch. Não compartilhe datasets pessoais com a VM. Prepare acesso ao console antes de mudar interfaces. [Interfaces TrueNAS](https://www.truenas.com/docs/scale/25.10/gettingstarted/configure/uiconfigurationscale/). [VMs TrueNAS](https://cdn.truenas.com/docs/scale/virtualmachines/virtualmachinesscreens/).
2. Negue ingresso e novas conexões da zona de apps para redes domésticas, interface do firewall, gateways da VM, NAS, SMB TCP 139/445, SSH, painel, dispositivos Tailscale e serviços internos. Inclua prefixos reais IPv4 e IPv6, redes privadas, CGNAT Tailscale `100.64.0.0/10`, ULA da tailnet `fd7a:115c:a1e0::/48`, endereços auxiliares e rotas anunciadas. Bloqueie também tráfego ao host da VM e tráfego no mesmo segmento que não passa pelo roteador. Aplique controles no Linux convidado e no firewall suportado, sem editar o sistema operacional TrueNAS. Se IPv6 não for usado na zona, confirme que não há encaminhamento ou rota de saída alternativa.
3. Permita portas/destinos legítimos por FQDN dinâmico ou proxy de saída com política por destino, usando DNS autorizado e log redigido. Aplique regras antes de NAT se precisar distinguir backend e túnel. IPs fixos de CDN e liberação geral de HTTPS deixam a restrição incompleta. Serviços permitidos e protocolos compartilhados continuam sendo superfície de egress.
4. Restrinja Grants do Tailscale a dispositivos e identidades administrativos. Evite instalar Tailscale na VM da aplicação ou anunciar sua VLAN. [Tailscale Grants](https://tailscale.com/docs/features/access-control/grants).

## Validação autorizada em staging

- Inspecione interfaces, redes, rotas, regras, gateway mode e portas. Verifique que cada origem atende pela rede correta, que o frontend não resolve `backend` diretamente e que o acesso à origem fora do túnel falha.
- De cada rede ou serviço, teste TCP com timeout para listeners controlados e ativos nas portas 22, 80, 443, 139 e 445. Inclua NAS, VM, roteador, LAN, Tailscale e IPv4/IPv6. Guarde evidência do bloqueio e teste positivo da existência do listener a partir de rede permitida. Confirme que o DNS do frontend não permite resolver nomes administrativos ou enviar consultas externas arbitrárias pelo resolvedor.
- Demonstre DNS e egress legítimos do backend, bloqueio de um destino de teste e registro do conector. Valide Neon, SMTP, ESPN, push, Cloudinary e Asaas com staging e registre resultados. Docker Desktop demonstra a segmentação de serviços localmente. ACLs, VLAN e serviços administrativos exigem teste na infraestrutura final.
