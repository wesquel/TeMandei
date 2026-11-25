#!/bin/bash
# Roda UMA vez, na primeira vez que a máquina liga (user_data do EC2, como root, Ubuntu 24.04). Prepara só o que o deploy espera encontrar:
# Docker, o plugin Compose, a AWS CLI e a pasta /opt/temandei. O resto (imagens, .env, certificado) vem do workflow Deploy e do init-tls.sh.
# O log fica em /var/log/cloud-init-output.log. Atualizações de segurança do sistema o próprio Ubuntu aplica (unattended-upgrades, já ligado).
set -euxo pipefail
export DEBIAN_FRONTEND=noninteractive

apt-get update
apt-get install -y docker.io unzip curl
mkdir -p /etc/docker
# sem isto o log dos contêineres cresce até encher o disco
cat > /etc/docker/daemon.json <<'JSON'
{ "log-driver": "json-file", "log-opts": { "max-size": "10m", "max-file": "3" } }
JSON
systemctl enable docker
systemctl restart docker

# Swap de 1 GB: um pico de memória do Java passa a ir para o disco em vez de o kernel matar o processo (em 19/11/2026, numa t4g.micro sem swap,
# isso derrubou o backend por 4 dias). swappiness baixo: o disco só entra quando a RAM acaba de fato.
if ! swapon --show | grep -q /swapfile; then
  fallocate -l 1G /swapfile
  chmod 600 /swapfile
  mkswap /swapfile
  swapon /swapfile
fi
grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
echo 'vm.swappiness=10' > /etc/sysctl.d/90-temandei-swap.conf
sysctl -p /etc/sysctl.d/90-temandei-swap.conf

# Compose v2 como plugin do Docker. Confere o checksum publicado pelo próprio projeto.
COMPOSE_VERSAO="v2.40.3"
BASE="https://github.com/docker/compose/releases/download/${COMPOSE_VERSAO}"
DESTINO="/usr/local/lib/docker/cli-plugins"
mkdir -p "$DESTINO"
curl -fsSL "${BASE}/docker-compose-linux-aarch64" -o "${DESTINO}/docker-compose"
ESPERADO="$(curl -fsSL "${BASE}/docker-compose-linux-aarch64.sha256" | cut -d' ' -f1)"
echo "${ESPERADO}  ${DESTINO}/docker-compose" | sha256sum -c -
chmod +x "${DESTINO}/docker-compose"

# AWS CLI v2: o deploy a usa NO servidor (aws ssm get-parameter). Instalador oficial em /usr/local/bin, que está no PATH do SSM
# (o pacote snap ficaria em /snap/bin, fora do PATH dos comandos do SSM).
TMP="$(mktemp -d)"
curl -fsSL "https://awscli.amazonaws.com/awscli-exe-linux-aarch64.zip" -o "${TMP}/awscli.zip"
unzip -q "${TMP}/awscli.zip" -d "$TMP"
"${TMP}/aws/install"
rm -rf "$TMP"

mkdir -p /opt/temandei
docker --version
docker compose version
/usr/local/bin/aws --version
