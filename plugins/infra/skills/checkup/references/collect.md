# Coleta do checkup (só leitura)

Ajuste caminhos, discos e nomes ao que o projeto documenta. `sudo` só onde o comando exige.

```bash
# Sistema
uptime; nproc; cat /proc/loadavg
systemctl --failed --no-legend
sudo journalctl -p err -b --since "24 hours ago" --no-pager | tail -20
free -h; cat /proc/pressure/memory 2>/dev/null
sensors 2>/dev/null | grep -E 'Package|Core' | head -5

# Discos (troque os pontos de montagem e os dispositivos pelos do projeto)
df -h / /boot <montagem-de-dados>
findmnt <montagem-de-dados>
lsblk -o NAME,SIZE,TYPE,MOUNTPOINT,FSTYPE
sudo cryptsetup status <volume-luks> | head -3          # se o projeto usa LUKS
for d in $(lsblk -dno PATH,TYPE | awk '$2=="disk"{print $1}'); do sudo smartctl -H -A "$d" | grep -E 'result|Reallocated_Sector|Current_Pending|Offline_Uncorrectable|UDMA_CRC|Power_On_Hours|Temperature_Celsius'; done   # máquina física

# Containers
sudo docker ps -a --format '{{.Names}}\t{{.Status}}' | grep -vE 'Up .*\(healthy\)|Up [0-9]+ (days|weeks|months)' || true
sudo docker ps --format '{{.Names}} {{.Status}}' | grep -iE 'unhealthy|restarting' || true
sudo docker stats --no-stream --format '{{.Name}}\t{{.CPUPerc}}\t{{.MemUsage}}\t{{.MemPerc}}' | sort -k4 -t$'\t' -rh | head -8
sudo docker system df

# Borda (troque pelo container do túnel/proxy e pela URL pública do projeto)
sudo docker logs --since 1h <container-de-borda> 2>&1 | grep -ciE 'error|failed'
curl -sS -o /dev/null -w '%{http_code}\n' -m 10 https://<url-publica>/

# Segurança
sudo ufw status | head -15
sudo fail2ban-client status sshd | grep -E 'Currently|Total'
last -n 5 -a | head -5

# Atualizações
apt list --upgradable 2>/dev/null | tail -n +2 | wc -l
[ -f /var/run/reboot-required ] && cat /var/run/reboot-required.pkgs

# Backup e repo no host (caminhos do projeto)
ls -lt <pasta-de-backup> 2>/dev/null | head -3
cd <repo-no-host> && git status --short | head -5 && git log -1 --format='%h %cr %s'
```

Nunca `docker inspect` sem `--format`, `env` ou `cat` de `.env`: o checkup não precisa de segredo.
