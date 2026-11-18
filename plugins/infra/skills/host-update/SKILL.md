---
name: host-update
description: Atualiza os pacotes do sistema de um servidor Ubuntu/Debian (apt upgrade, kernel, docker, openssh) e conduz o reboot com o checklist que o projeto declarar (desbloqueio de disco criptografado, serviços que precisam voltar, janela do deploy). Mostra o plano e pede OK antes de aplicar e, de novo, antes de reiniciar. Use quando pedirem "atualiza o servidor", "tem update pendente?", "aplica os patches", "precisa reiniciar?". NÃO use para atualizar a imagem de um serviço Docker (runbook de update do projeto), para checkup de rotina (infra:checkup) nem para pane (infra:incident).
argument-hint: "[host]"
---

# Atualizar o host

Patches de segurança costumam vir pelo `unattended-upgrades`. Esta skill cobre o upgrade completo e o reboot. **Dois OKs separados:** um para aplicar, outro para reiniciar. O guard do plugin `infra` pede confirmação em `apt upgrade` e `reboot` de qualquer forma.

Alvo e checklist de reboot: `AGENTS.md` e `docs/` do projeto (disco criptografado sem desbloqueio remoto, serviços críticos, deploy por CI que não pode ser interrompido, quem precisa estar presente).

## Alvo

Host: `$ARGUMENTS`, ou o do `AGENTS.md` (tabela de alvos/SSH); com mais de um e nenhum indicado, pergunte qual. Remoto: `ssh <host> 'bash -s' <<'EOF' … EOF`, um bloco por passo. Na própria máquina (Claude rodando no host), local; nesse caso o reboot encerra a sessão: deixe o relatório pronto antes.

## 1. Levantar (livre)

```bash
sudo apt update
apt list --upgradable 2>/dev/null | tail -n +2
[ -f /var/run/reboot-required ] && cat /var/run/reboot-required.pkgs
uname -r; ls /boot/vmlinuz-* | tail -3
df -h /boot
```

Anote o baseline (`sudo docker ps --format '{{.Names}} {{.Status}}'`) e a data do último backup ou snapshot. Reporte: quantos pacotes; se há kernel, `docker`/`containerd`, `openssh`, `cryptsetup`, `systemd` entre eles (merecem atenção); `/boot` com espaço; reboot já pendente.

## 2. Aplicar (após OK)

```bash
sudo apt upgrade -y              # full-upgrade só com pacote retido e OK do dono
sudo apt autoremove --purge -y   # kernels antigos
```

`docker`/`containerd` atualizado reinicia os containers: confira `sudo docker ps --format '{{.Names}} {{.Status}}' | grep -v healthy` até tudo voltar. `openssh` atualizado: mantenha a sessão aberta e teste um login novo antes de sair.

## 3. Reboot (após um segundo OK)

Antes:

1. Checklist do projeto (ex.: disco raiz criptografado pede senha no console: alguém presente).
2. Nada em andamento que não pode cair (deploy do CI, backup, migração).
3. Repo no host sem mudança local, se o deploy depende dele.

`sudo reboot`. Depois que a máquina voltar: `uptime`, `systemctl --failed`, montagens de dados (`findmnt`), `sudo docker ps` (tudo `healthy`) e a URL pública. Algo fora: `infra:incident`.

## Relatório

Pacotes aplicados (destaque os sensíveis), kernel antes/depois, se reiniciou, estado dos serviços depois, pendências.
