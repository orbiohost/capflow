#!/usr/bin/env bash
# ==============================================================================
# CapFlow Docker SSL Initialization Script
# Automates Let's Encrypt certificate generation using Dockerized Nginx & Certbot
# ==============================================================================

set -e
# work from server/, where docker-compose.yml and .env live
cd "$(dirname "$0")/.."

if [ -z "$1" ]; then
  echo "Usage: ./deploy/init-ssl.sh <your-domain> [your-email]"
  echo "Example: ./deploy/init-ssl.sh capflow.example.com admin@example.com"
  echo "Without an email the certificate still renews automatically; you just get no expiry notices."
  exit 1
fi

DOMAIN=$1
EMAIL=${2:-}
if [ -n "$EMAIL" ]; then
  EMAIL_ARGS="--email $EMAIL --no-eff-email"
else
  EMAIL_ARGS="--register-unsafely-without-email"
fi
CONF_PATH="./deploy/nginx/conf.d/app.conf"
DATA_PATH="./deploy/certbot"

echo "=== [1/5] Updating domain in $CONF_PATH ==="
if [ -f "$CONF_PATH" ]; then
  sed -i "s/capflow.yourdomain.com/$DOMAIN/g" "$CONF_PATH"
  echo "✓ Config updated with domain: $DOMAIN"
else
  echo "Error: $CONF_PATH not found!"
  exit 1
fi

echo "=== [2/5] Creating directory structure for Certbot ==="
mkdir -p "$DATA_PATH/conf/live/$DOMAIN"
mkdir -p "$DATA_PATH/www"

echo "=== [3/5] Creating temporary dummy certificate so Nginx can start ==="
openssl req -x509 -nodes -newkey rsa:2048 -days 1 \
  -keyout "$DATA_PATH/conf/live/$DOMAIN/privkey.pem" \
  -out "$DATA_PATH/conf/live/$DOMAIN/fullchain.pem" \
  -subj "/CN=localhost" 2>/dev/null

echo "=== [4/5] Starting Dockerized Nginx service ==="
docker compose up -d nginx

echo "=== [5/5] Requesting real Let's Encrypt SSL certificate ==="
docker compose run --rm --entrypoint "\
  certbot certonly --webroot -w /var/www/certbot \
    $EMAIL_ARGS \
    -d $DOMAIN \
    --rsa-key-size 4096 \
    --agree-tos \
    --force-renewal" certbot

echo "=== Reloading Nginx with new certificate ==="
docker compose exec nginx nginx -s reload

echo "=== Enabling the https profile so nginx + certbot start with every deploy ==="
if grep -q '^COMPOSE_PROFILES=' .env; then
  sed -i 's/^COMPOSE_PROFILES=.*/COMPOSE_PROFILES="https"/' .env
else
  echo 'COMPOSE_PROFILES="https"' >> .env
fi
docker compose up -d certbot

echo ""
echo "====================================================================="
echo "🎉 SSL setup complete! CapFlow is securely available at:"
echo "👉 https://$DOMAIN"
echo "====================================================================="
