#!/usr/bin/env bash
# One-time setup of a fresh Oracle Cloud Ubuntu server for Surat Mandi Rates.
# upload.ps1 -Setup runs this for you. By hand:  sudo bash setup-server.sh your-name.duckdns.org
#
# Installs Node.js 24 and Caddy (automatic HTTPS), creates the "mandi" user, the surat-mandi service,
# opens ports 80/443 in the server firewall, and adds swap on small (1 GB) machines.
# Safe to run again.
set -euo pipefail

DOMAIN="${1:-}"
APP_DIR=/opt/surat-mandi
APP_USER=mandi

[ "$(id -u)" = 0 ] || { echo "Run with sudo."; exit 1; }
[ -n "$DOMAIN" ] || { echo "Usage: sudo bash setup-server.sh <your domain, e.g. mandi.duckdns.org>"; exit 1; }
export DEBIAN_FRONTEND=noninteractive

echo "== System packages"
apt-get update -y
apt-get install -y curl ca-certificates gnupg debian-keyring debian-archive-keyring apt-transport-https netfilter-persistent iptables-persistent

echo "== Swap (only on machines with less than 2 GB memory)"
MEM_KB=$(awk '/MemTotal/ {print $2}' /proc/meminfo)
if [ "$MEM_KB" -lt 2000000 ] && ! swapon --show | grep -q .; then
  fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile
  grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

echo "== Node.js 24"
if ! command -v node >/dev/null || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 24 ]; then
  curl -fsSL https://deb.nodesource.com/setup_24.x | bash -
  apt-get install -y nodejs
fi
node --version

echo "== Caddy (HTTPS)"
if ! command -v caddy >/dev/null; then
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --batch --yes --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' > /etc/apt/sources.list.d/caddy-stable.list
  apt-get update -y
  apt-get install -y caddy
fi
cat > /etc/caddy/Caddyfile <<EOF
$DOMAIN {
	encode zstd gzip
	reverse_proxy 127.0.0.1:3000
}
EOF
systemctl enable caddy
systemctl reload caddy || systemctl restart caddy

echo "== Firewall: open ports 80 and 443 (Oracle images block them by default)"
for PORT in 80 443; do
  iptables -C INPUT -p tcp --dport "$PORT" -m state --state NEW -j ACCEPT 2>/dev/null \
    || iptables -I INPUT 1 -p tcp --dport "$PORT" -m state --state NEW -j ACCEPT
done
netfilter-persistent save

echo "== App user and folder"
id "$APP_USER" >/dev/null 2>&1 || useradd --system --home-dir "$APP_DIR" --shell /usr/sbin/nologin "$APP_USER"
mkdir -p "$APP_DIR/data"
chown -R "$APP_USER:$APP_USER" "$APP_DIR"

echo "== Service"
cat > /etc/systemd/system/surat-mandi.service <<EOF
[Unit]
Description=Surat Mandi Rates
After=network-online.target
Wants=network-online.target

[Service]
User=$APP_USER
WorkingDirectory=$APP_DIR
ExecStart=/usr/bin/node --env-file-if-exists=.env server.js
Environment=NODE_ENV=production
Restart=always
RestartSec=5
TimeoutStopSec=30
NoNewPrivileges=true
ProtectSystem=full
PrivateTmp=true

[Install]
WantedBy=multi-user.target
EOF
systemctl daemon-reload
systemctl enable surat-mandi

echo "== Setup done. Domain: https://$DOMAIN"
