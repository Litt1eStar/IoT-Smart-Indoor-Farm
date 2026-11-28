#!/bin/sh
set -eu

if [ -z "${MQTT_USER:-}" ] || [ -z "${MQTT_PASSWORD:-}" ]; then
  echo "[mosquitto-entrypoint] ERROR: MQTT_USER and MQTT_PASSWORD must be set." >&2
  exit 1
fi

if [ "$MQTT_PASSWORD" = "CHANGE_ME_STRONG_MQTT_PASSWORD" ]; then
  echo "[mosquitto-entrypoint] ERROR: Refusing to start with placeholder MQTT_PASSWORD from .env.example." >&2
  exit 1
fi

PASSWD_FILE="/mosquitto/config/passwd"
mosquitto_passwd -c -b "$PASSWD_FILE" "$MQTT_USER" "$MQTT_PASSWORD"
chown mosquitto:mosquitto "$PASSWD_FILE"
chmod 0600 "$PASSWD_FILE"

mkdir -p /mosquitto/data /mosquitto/log
chown -R mosquitto:mosquitto /mosquitto/data /mosquitto/log

exec /usr/sbin/mosquitto -c /mosquitto/config/mosquitto.conf
