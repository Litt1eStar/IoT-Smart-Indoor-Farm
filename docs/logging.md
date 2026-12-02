# Central Logging — Grafana Cloud (Loki)

The Droplet has only 458 MiB of RAM, so Loki and Grafana are not self-hosted. The Docker **`loki` logging plugin**, which runs inside `dockerd` and adds no container, pushes the logs of the 4 smartfarm containers to the **Grafana Cloud free tier** (50 GB/month, 14-day retention).

```
smartfarm-* containers ─stdout─► dockerd (loki plugin) ─HTTPS─► Grafana Cloud Loki ─► Grafana (browser)
```

Other projects on the Droplet are not affected. The override applies only to this Compose project.

## 1. One-time setup

1. Create a free account at grafana.com and a stack. Choose a region close to `sgp1`, e.g. Singapore.
2. In the stack, open **Loki → Send logs** (or **Connections → Loki**). Note the **URL**, the **User** (a number) and create an **API token** with the `logs:write` scope.
3. On the Droplet, in `/root/IoT-Smart-Indoor-Farm/.env`, set:
   ```
   LOKI_URL=https://<USER_ID>:<API_TOKEN>@logs-prod-XXX.grafana.net/loki/api/v1/push
   ```
   `.env` is never committed. Treat the token like a password.
4. Install the plugin. The Droplet is amd64:
   ```bash
   docker plugin install grafana/loki-docker-driver:3.3.2-amd64 --alias loki --grant-all-permissions
   docker plugin ls    # loki should be ENABLED
   ```

## 2. Run

```bash
cd /root/IoT-Smart-Indoor-Farm
git pull
docker compose -f docker-compose.yml -f docker-compose.logging.yml up -d
```

Changing the logging driver **recreates** the 4 containers, which means a few seconds of downtime. The database data is kept in volumes.

## 3. Verify

```bash
docker compose ps                                   # all Up / healthy
curl -s -o /dev/null -w "%{http_code}\n" http://localhost:8080/api/health   # 200 (Droplet: frontend is on 8080, Caddy owns 80)
docker inspect smartfarm-backend --format '{{.HostConfig.LogConfig.Type}}'   # loki
docker compose logs --tail 5 backend                # still works locally
free -h
```

In Grafana → **Explore** → choose the Loki data source:

| Query | Shows |
| --- | --- |
| `{project="smartfarm"}` | Everything |
| `{compose_service="backend"}` | Backend (Fastify JSON + MQTT/scheduler/LINE messages) |
| `{compose_service="backend"} \|= "error"` | Backend errors |
| `{compose_service="backend"} \| json \| res_statusCode >= 500` | Failed API requests |
| `{compose_service="mosquitto"} \|= "disconnected"` | ESP32 disconnects |
| `{compose_service="frontend"}` | Nginx access log |

Optional: add an alert in Grafana on `count_over_time({compose_service="backend"} |= "error" [5m]) > 5`.

## 4. Behaviour & limits

- `mode: non-blocking`: if Grafana Cloud or the internet is unreachable, log lines are buffered (4 MB) and then dropped. The app never stalls.
- The local copy (10 MB × 3 per container) is kept, so `docker compose logs` still works.
- Do not log secrets. The current code logs no passwords or tokens.

## 5. Rollback

```bash
docker compose -f docker-compose.yml up -d     # back to plain json-file logs
```
