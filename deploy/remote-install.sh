#!/usr/bin/env bash
# Runs on the server (upload.ps1 calls it). Installs the uploaded files from /tmp/smr into /opt/surat-mandi
# and restarts the app. Never edit the database by hand while the app runs.
set -euo pipefail

APP=/opt/surat-mandi
IN=/tmp/smr
APP_USER=mandi

sudo systemctl stop surat-mandi 2>/dev/null || true

echo "== App files"
sudo tar -xzf "$IN/app.tar.gz" -C "$APP"

if [ -f "$IN/mandi.db" ]; then
  echo "== Database (the server's old copy is kept as data/mandi.db.before-upload-*)"
  sudo mkdir -p "$APP/data"
  if [ -f "$APP/data/mandi.db" ]; then
    sudo mv "$APP/data/mandi.db" "$APP/data/mandi.db.before-upload-$(date +%Y%m%d-%H%M%S)"
  fi
  sudo rm -f "$APP/data/mandi.db-wal" "$APP/data/mandi.db-shm" "$APP/data/app.lock"
  sudo mv "$IN/mandi.db" "$APP/data/mandi.db"
fi
[ -f "$IN/retail-prices.csv" ] && sudo mv "$IN/retail-prices.csv" "$APP/data/retail-prices.csv"
[ -f "$IN/env" ] && sudo mv "$IN/env" "$APP/.env"

if sudo test -f "$APP/.env"; then
  echo "== Server settings in .env"
  sudo sed -i 's/\r$//' "$APP/.env"
  # a Windows folder (G:/My Drive/...) does not exist on the server
  sudo sed -i -E '/^BACKUP_COPY_DIR=.*(:|\\)/d' "$APP/.env"
  # Caddy listens on 80/443 and forwards to port 3000 on this machine
  sudo sed -i -E '/^(TRUST_PROXY|PORT)=/d' "$APP/.env"
  printf 'PORT=3000\nTRUST_PROXY=1\n' | sudo tee -a "$APP/.env" >/dev/null
  sudo chmod 600 "$APP/.env"
else
  echo "WARNING: no .env on the server: the app runs in DEMO mode and nobody can log in as admin."
  echo "         Upload one with: .\\deploy\\upload.ps1 ... -WithEnv"
fi

sudo chown -R "$APP_USER:$APP_USER" "$APP"

echo "== Packages"
cd "$APP"
sudo -u "$APP_USER" npm ci --omit=dev --no-audit --no-fund --cache /tmp/smr-npm-cache

echo "== Start"
sudo systemctl start surat-mandi
sleep 4
if ! sudo systemctl is-active --quiet surat-mandi; then
  sudo journalctl -u surat-mandi -n 40 --no-pager
  echo "The app did not start (log above)."
  exit 1
fi
curl -fsS http://127.0.0.1:3000/api/status | head -c 400; echo
rm -rf "$IN"
echo "== Done: the app is running."
