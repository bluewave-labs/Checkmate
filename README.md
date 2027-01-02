<p align=center> <a href="https://trendshift.io/repositories/12443" target="_blank"><img src="https://trendshift.io/api/badge/repositories/12443" alt="bluewave-labs%2Fcheckmate | Trendshift" style="width: 250px; height: 55px;" width="250" height="55"/></a></p>

<p align="center">
  🇺🇸 <a href="README.md">English</a> |
  🇸🇦 <a href="docs/translations/README.ar.md">العربية</a> |
  🇪🇸 <a href="docs/translations/README.ca.md">Català</a> |
  🇨🇿 <a href="docs/translations/README.cs.md">Čeština</a> |
  🇩🇪 <a href="docs/translations/README.de.md">Deutsch</a> |
  🇪🇸 <a href="docs/translations/README.es.md">Español</a> |
  🇫🇮 <a href="docs/translations/README.fi.md">Suomi</a> |
  🇫🇷 <a href="docs/translations/README.fr.md">Français</a> |
  🇮🇹 <a href="docs/translations/README.it.md">Italiano</a> |
  🇯🇵 <a href="docs/translations/README.ja.md">日本語</a> |
  🇧🇷 <a href="docs/translations/README.pt-BR.md">Português (Brasil)</a> |
  🇷🇺 <a href="docs/translations/README.ru.md">Русский</a> |
  🇹🇭 <a href="docs/translations/README.th.md">ไทย</a> |
  🇹🇷 <a href="docs/translations/README.tr.md">Türkçe</a> |
  🇺🇦 <a href="docs/translations/README.uk.md">Українська</a> |
  🇻🇳 <a href="docs/translations/README.vi.md">Tiếng Việt</a> |
  🇨🇳 <a href="docs/translations/README.zh-CN.md">简体中文</a> |
  🇹🇼 <a href="docs/translations/README.zh-TW.md">繁體中文</a>
</p>

![](https://img.shields.io/github/license/bluewave-labs/checkmate)
![](https://img.shields.io/github/repo-size/bluewave-labs/checkmate)
![](https://img.shields.io/github/commit-activity/m/bluewave-labs/checkmate)
![](https://img.shields.io/github/last-commit/bluewave-labs/checkmate)
![](https://img.shields.io/github/languages/top/bluewave-labs/checkmate)
![](https://img.shields.io/github/issues/bluewave-labs/checkmate)
![](https://img.shields.io/github/issues-pr/bluewave-labs/checkmate)

<h1 align="center"><a href="https://bluewavelabs.ca" target="_blank">Checkmate</a></h1>

<p align="center"><strong>An open source uptime and infrastructure monitoring application</strong></p>

<p align="center">
<img alt="Checkmate dashboard" src="https://checkmate.so/img/readme/dashboard.webp" />
</p>
<br>


This repository contains both the frontend and the backend of Checkmate, an open-source, self-hosted monitoring tool for tracking server hardware, uptime, response times, and incidents in real-time with beautiful visualizations. Checkmate regularly checks whether a server/website is accessible and performs optimally, providing real-time alerts and reports on the monitored services' availability, downtime, and response time.

Checkmate also has an agent, called [Capture](https://github.com/bluewave-labs/capture), to retrieve data from remote servers. While Capture is not required to run Checkmate, it provides additional insights about your servers' CPU, RAM, disk, and temperature status. Capture can run on Linux, Windows, Mac, Raspberry Pi, or any device that can run Go.

Using Home Assistant? The [Checkmate integration for Home Assistant](https://github.com/bluewave-labs/ha-checkmate) brings your monitors into Home Assistant, so you can show them on dashboards and use them in automations.

**Missing a feature?** Vote on ideas or suggest a new one on the [feature requests board](https://checkmate.so/requests). No GitHub account needed.


<table>
<tr>
<td>

## 🚀 Proven at scale

**Checkmate** is used in production to monitor **1,600+ servers** on a single deployment. 

✅ No reported performance bottlenecks  
✅ No significant operational issues

Checkmate also scales horizontally for more than 5000 servers: you can run dedicated [worker nodes](https://checkmate.so/docs/getting-started/distributed-workers) that share the check load through MongoDB.

</td>
</tr>
</table>


## 📚 Table of contents

- [📦 Demo](#demo)  
- [🔗 User's guide](#users-guide)  
- [🛠️ Installation](#installation)
- [☁️ Checkmate Connect](#checkmate-connect)
- [🚀 Performance](#performance)  
- [💚 Questions & Ideas](#questions--ideas)  
- [🧩 Features](#features)  
- [🏗️ Screenshots](#screenshots)  
- [🏗️ Tech stack](#tech-stack)  
- [🔗 A few links](#a-few-links)  
- [🤝 Contributing](#contributing)  


<a id="demo"></a>
## Demo

Click here to see the latest build of [Checkmate](https://checkmate.so/demo) in action. The username is demouser@demo.com and the password is Demouser1! 

<a id="users-guide"></a>
## User's guide

Usage instructions can be found [here](https://checkmate.so/docs). 

## Prerequisites
- [Docker](https://www.docker.com/) with Docker Compose installed
- [Git](https://git-scm.com/) only if you want to build the image yourself

<a id="installation"></a>
## Installation

The quickest way to run Checkmate is the reference Docker Compose file. It starts two services: the all-in-one Checkmate application image (`ghcr.io/bluewave-labs/checkmate`) and a separate MongoDB service.

> **What “all-in-one” means:** the Checkmate application is packaged in a single image; MongoDB is not embedded in that image and remains required. The reference Compose file starts MongoDB for you. For custom deployments, configure `DB_CONNECTION_STRING` to use an external MongoDB instance.

```bash
curl -O https://raw.githubusercontent.com/bluewave-labs/checkmate/master/docker/docker-compose.yaml
export JWT_SECRET="$(openssl rand -hex 32)" SETUP_TOKEN="$(openssl rand -hex 16)"
docker compose up -d
echo "Your setup token: $SETUP_TOKEN"
```

Then open http://localhost:52345 and create the first account with the setup token printed above. The token is only needed once; to replace a lost one, set a new `SETUP_TOKEN` and run `docker compose up -d` again. If the app is reached at another origin (domain or LAN IP), set `CLIENT_HOST` accordingly. To build the image yourself, run `docker build -f docker/Dockerfile -t checkmate .` from a checkout. For TLS, put any reverse proxy (Caddy, Traefik, nginx) in front of port 52345.

### Install with one click

You can also run Checkmate on any of these platforms:

<table>
  <tr>
    <td align="center" width="120"><a href="https://repocloud.io/details/Checkmate"><img src="https://checkmate.so/img/brands/hosts/repocloud.png" height="28" alt="RepoCloud"></a><br><sub><b>RepoCloud</b></sub></td>
    <td align="center" width="120"><a href="https://www.pikapods.com/pods?run=checkmate"><img src="https://checkmate.so/img/brands/hosts/pikapods.png" height="28" alt="PikaPods"></a><br><sub><b>PikaPods</b></sub></td>
    <td align="center" width="120"><a href="https://coolify.io/"><img src="https://checkmate.so/img/brands/hosts/coolify.png" height="28" alt="Coolify"></a><br><sub><b>Coolify</b></sub></td>
    <td align="center" width="120"><a href="https://elest.io/open-source/checkmate"><img src="https://checkmate.so/img/brands/hosts/elestio.png" height="28" alt="Elestio"></a><br><sub><b>Elestio</b></sub></td>
    <td align="center" width="120"><a href="https://easypanel.io/templates/checkmate"><img src="https://checkmate.so/img/brands/hosts/easypanel.svg" height="28" alt="Easypanel"></a><br><sub><b>Easypanel</b></sub></td>
    <td align="center" width="120"><a href="https://checkmate.so/docs/getting-started/installation#option-3-kubernetes-with-helm"><img src="https://checkmate.so/img/brands/hosts/kubernetes.svg" height="28" alt="Kubernetes"></a><br><sub><b>Kubernetes</b></sub></td>
    <td align="center" width="120"><a href="https://railyard.run/templates/checkmate"><img src="https://checkmate.so/img/brands/hosts/railyard.svg" height="28" alt="Railyard"></a><br><sub><b>Railyard</b></sub></td>
  </tr>
  <tr>
    <td align="center" width="120"><a href="https://sive.host"><img src="https://checkmate.so/img/brands/hosts/sivehost.png" height="28" alt="Sive Host"></a><br><sub><b>Sive Host</b></sub></td>
    <td align="center" width="120"><a href="https://cloudzy.com/marketplace/checkmate"><img src="https://checkmate.so/img/brands/hosts/cloudzy.svg" height="28" alt="Cloudzy"></a><br><sub><b>Cloudzy</b></sub></td>
    <td align="center" width="120"><a href="https://pethost.dev/templates/checkmate/"><img src="https://checkmate.so/img/brands/hosts/pethost.svg" height="28" alt="Pethost"></a><br><sub><b>Pethost</b></sub></td>
    <td align="center" width="120"><a href="https://xcloud.host/checkmate-hosting/"><img src="https://checkmate.so/img/brands/hosts/xcloud.png" height="28" alt="xCloud"></a><br><sub><b>xCloud</b></sub></td>
    <td align="center" width="120"><a href="https://ryvord.com/run/checkmate"><img src="https://checkmate.so/img/brands/hosts/ryvord.svg" height="28" alt="Ryvord"></a><br><sub><b>Ryvord</b></sub></td>
    <td align="center" width="120"><a href="https://zop.dev/zopday/app/deploy?image=ghcr.io/bluewave-labs/checkmate:latest&port=52345&name=checkmate&utm_source=github&utm_medium=one_click&utm_content=checkmate"><img src="https://checkmate.so/img/brands/hosts/zopday.svg" height="28" alt="ZopDay"></a><br><sub><b>ZopDay</b></sub></td>
    <td align="center" width="120"><a href="https://calibernode.com/cloud-apps/checkmate"><img src="https://checkmate.so/img/brands/hosts/calibernode.png" height="28" alt="Caliber Node"></a><br><sub><b>Caliber Node</b></sub></td>
  </tr>
  <tr>
    <td align="center" width="120"><a href="https://www.simafri.com/en/guides/self-host-checkmate/"><img src="https://checkmate.so/img/brands/hosts/simafri.png" height="28" alt="Simafri"></a><br><sub><b>Simafri</b></sub></td>
    <td align="center" width="120"><a href="https://podway.io/start?app=checkmate&ref=docs-checkmate"><img src="https://podway.io/icon.svg" height="28" alt="Podway"></a><br><sub><b>Podway</b></sub></td>
    <td align="center" width="120"><a href="https://cottage.host/deploy/checkmate"><img src="https://cottage.host/static/brand/logos/cottage-favicon.svg" height="28" alt="Cottage"></a><br><sub><b>Cottage</b></sub></td>
    <td align="center" width="120"><a href="https://dokploy.com/templates/checkmate"><img src="https://dokploy.com/apple-touch-icon.png" height="28" alt="Dokploy"></a><br><sub><b>Dokploy</b></sub></td>
    <td align="center" width="120"><a href="https://railway.com/deploy/checkmate-production"><img src="https://railway.com/apple-touch-icon.png" height="28" alt="Railway"></a><br><sub><b>Railway</b></sub></td>
    <td align="center" width="120"><a href="https://zeabur.com/templates/RX55P3"><img src="https://zeabur.com/apple-touch-icon.png" height="28" alt="Zeabur"></a><br><sub><b>Zeabur</b></sub></td>
    <td align="center" width="120"><a href="https://levelrail.glinr.com/templates/checkmate/"><img src="https://levelrail.glinr.com/apple-touch-icon.png" height="28" alt="Levelrail"></a><br><sub><b>Levelrail</b></sub></td>
  </tr>
  <tr>
    <td align="center" width="120"><a href="https://noderings.com/product/compute-instance/checkmate"><img src="https://checkmate.so/img/brands/hosts/noderings.png" height="28" alt="NodeRings"></a><br><sub><b>NodeRings</b></sub></td>
    <td align="center" width="120"><a href="https://appdonia.com/self-host/checkmate"><img src="https://appdonia.com/apple-touch-icon.png" height="28" alt="Appdonia"></a><br><sub><b>Appdonia</b></sub></td>
    <td align="center" width="120"><a href="https://weeny.cloud/recipes/checkmate"><img src="https://weeny.cloud/favicon.svg" height="28" alt="Weeny Cloud"></a><br><sub><b>Weeny Cloud</b></sub></td>
    <td align="center" width="120"><a href="https://nocthost.com/apps/checkmate"><img src="https://nocthost.com/icon.svg" height="28" alt="NoctHost"></a><br><sub><b>NoctHost</b></sub></td>
    <td align="center" width="120"><a href="https://automatio.ai/self-hosted/checkmate"><img src="https://automatio.ai/icons/icon_180x180.png" height="28" alt="Automatio"></a><br><sub><b>Automatio</b></sub></td>
  </tr>
</table>

Note that the Helm chart has not yet been migrated to the all-in-one image: it still deploys the legacy `checkmate-client`, `checkmate-backend` and `checkmate-mongo` images, pinned at v3.8.1.


### Configuration

The image is configured entirely through environment variables on the server container:

| Variable | Required | Description |
|---|---|---|
| `DB_CONNECTION_STRING` | Yes | MongoDB connection string, e.g. `mongodb://mongodb:27017/uptime_db` |
| `JWT_SECRET` | Yes | Secret used to sign auth tokens; generate one with `openssl rand -hex 32` |
| `CLIENT_HOST` | Yes | The URL users reach the app at, e.g. `https://checkmate.example.com`; used for CORS and for links in notifications and emails |
| `ENCRYPTION_KEY` | No | Encrypts stored secrets at rest: Docker TLS client keys and the Checkmate Connect credential. Required to use TLS Docker monitors or to enroll with Checkmate Connect. Generate one with `openssl rand -base64 32`. Comma-separated list: the first key encrypts, every key decrypts. Must be identical on the API and every worker. To rotate without downtime, deploy `OLD_KEY,NEW_KEY` everywhere, then `NEW_KEY,OLD_KEY` everywhere, wait for the worker to re-encrypt every row, then drop `OLD_KEY`. |
| `PORT` | No | Port the API and web client are served on (default `52345`) |
| `HEALTH_PORT` | No | Port for the `/livez`, `/readyz` and `/metrics` endpoints, served by any process that runs the job worker (default `52346`) |
| `NODE_ENV` | No | `development`, `production` or `test` (default `development`). `development` disables the general API rate limiter; set `production` on real deployments |
| `LOG_LEVEL` | No | Server log level: `error`, `warn`, `info`, or `debug` (default `info`) |
| `TOKEN_TTL` | No | Lifetime of issued auth tokens, e.g. `12h` or `7d` (default `99d`) |
| `QUEUE_MODE` | No | `primary` (default) runs the API, the web client and the job scheduler; `worker` runs a job-processing worker only, with no API |
| `QUEUE_PRIMARY_PROCESSES` | No | `true` (default) or `false`. Whether a `primary` node also processes monitoring jobs itself; set `false` when dedicated `worker` nodes handle all checks. Ignored in `worker` mode |
| `STATUS_PAGE_THEMES_ENABLED` | No | `true` (default) or `false`. When `false`, status pages ignore theme settings and always render the default theme |
| `TELEMETRY_ENABLED` | No | `true` (default) or `false`. Set `false` to stop sending the daily anonymous usage heartbeat; see [Telemetry](#telemetry) |
| `TELEMETRY_URL` | No | Where the heartbeat is sent. Only needed to point it at your own collector |
| `CONNECT_ALLOWED_HOSTS` | No | Comma-separated hostnames this server may enroll with Checkmate Connect against; an entry starting with `.` matches its subdomains (`.example.com` matches `connect.example.com`). Defaults to the official Checkmate Connect hosts; only needed if you run your own Connect service |
| `CONNECT_API_URL` | No | Overrides the Checkmate Connect API base URL used for cloud backups. When set, Checkmate also accepts any `http(s)` storage URL the Connect API returns. Only needed if you run your own Connect service |
| `CONNECT_MONGODUMP_BIN` | No | Path to `mongodump`, used for Checkmate Connect cloud backups. Defaults to `mongodump` on `PATH`; the Docker image includes it |
| `CONNECT_MONGORESTORE_BIN` | No | Path to `mongorestore`, used for Checkmate Connect cloud backups. Defaults to `mongorestore` on `PATH`; the Docker image includes it |

The web client needs no configuration by default: it calls the API on the same origin it was served from (`/api/v1`). For setups where the defaults don't apply — for example, the API is reached through a different origin than the page — the server renders overrides into the client at runtime via these optional variables:

| Variable | Description |
|---|---|
| `CLIENT_CONFIG_API_BASE_URL` | Full base URL the client calls the API at, e.g. `https://api.example.com/api/v1`; defaults to same-origin `/api/v1` |
| `CLIENT_CONFIG_CLIENT_HOST` | Origin used when the client builds absolute links (invites, status pages); defaults to the browser's current origin |
| `CLIENT_CONFIG_LOG_LEVEL` | Browser console log level: `error`, `warn`, `info`, or `debug` (default `error`) |

> **Upgrading from an older image?** The `UPTIME_APP_*` variables (`UPTIME_APP_API_BASE_URL`, `UPTIME_APP_CLIENT_HOST`, `UPTIME_APP_LOG_LEVEL`) are no longer read. In most setups no replacement is needed — the same-origin defaults cover them; if you pointed the client at a different origin, use the `CLIENT_CONFIG_*` equivalents above. The `checkmate-client`, `checkmate-backend`, `checkmate-mongo`, and `checkmate-backend-mono-multiarch` images are no longer updated — switch to `ghcr.io/bluewave-labs/checkmate`, keeping your existing MongoDB service and data volume.

See full installation instructions in the [Checkmate documentation portal](https://checkmate.so/docs). 

Alternatively, any of the [1-click installation options](#installation) listed above can spin up a Checkmate instance quickly. If you would like to monitor your server infrastructure, you'll need [Capture agent](https://checkmate.so/docs/infrastructure/installing-capture). Capture repository also contains the installation instructions.

<a id="telemetry"></a>
### Telemetry

Checkmate sends one small, anonymous report per installation once a day: a random installation ID, the Checkmate version, how it was installed (`docker` or `source`, primary or worker), Node.js version, operating system, CPU architecture and the number of monitors of each type. When it arrives, the receiving service adds an approximate country and city that Cloudflare derives from the IP address; the IP address itself is never stored. No URLs, hostnames, monitor names, check results, emails or anything else you've entered are sent.

To turn it off, set `TELEMETRY_ENABLED=false` on every server container and restart.

The full field list, why each field is collected, who can see the data and how to inspect the report your installation sends are on the [telemetry docs page](https://checkmate.so/docs/getting-started/telemetry).

### Using a Custom CA

If you need to monitor internal HTTPS endpoints with certificates from private Certificate Authorities (like Smallstep), see our [Custom CA Trust Guide](https://checkmate.so/docs/settings/custom-ca-trust) for Docker configuration options.

### Docker monitors

A Docker monitor reports on every container running on a host. It can connect to the Docker daemon directly or read container metrics from a Capture agent. Direct monitors use the daemon's ping response for availability and record container state, health, CPU and memory usage, restart count, published ports and mounts. Enabling **Collect container logs** additionally stores the latest 200 log lines per container on every direct check; logs are kept for 7 days.

The **Docker host** field accepts three forms:

| Host | Example | Notes |
|---|---|---|
| Local socket | `unix:///var/run/docker.sock` | Also accepts a bare absolute path such as `/var/run/docker.sock`. Use this for the daemon on the same machine Checkmate runs on. |
| Remote daemon | `tcp://docker.example.com:2376` | Always uses mutual TLS; the port defaults to `2376`. Unencrypted daemons on `2375` are not supported. |
| Capture agent | `https://capture.example.com/api/v1/metrics/docker` | Enter the full endpoint ending in `/metrics/docker` and its authorization secret. Checkmate requests `all=true` so stopped containers are included. |

Capture-backed monitors normalize Capture's container state, health, CPU, memory, start time and exposed ports into the same Docker pages. Capture does not currently provide restart counts, mounts, published host-port bindings or container logs, so those values are shown as unavailable. Capture also reports a container whose health check is still starting as healthy, so the `starting` health state only appears on direct monitors, and stopped containers carry no CPU or memory metrics.

**Monitoring the local socket.** The reference Compose file does not mount the socket, so add it and grant the container the host's `docker` group. The image runs as an unprivileged user and cannot read the socket otherwise. Find the group id with `stat -c %g /var/run/docker.sock`, then:

```yaml
services:
  checkmate:
    volumes:
      - /var/run/docker.sock:/var/run/docker.sock:ro
    group_add:
      - "989"   # the gid printed by stat
```

**Monitoring a remote daemon.** Set the host to `tcp://host:port` and fill in the **TLS credentials** section of the monitor form with the same PEM files you would pass to `docker --tlsverify`:

- **CA certificate**: the CA that signed the daemon's server certificate. Required unless **Ignore TLS/SSL errors** is on, which skips verifying the daemon's identity.
- **Client certificate**: the certificate the daemon uses to authenticate Checkmate.
- **Client key**: the matching private key, unencrypted (no passphrase). Checkmate checks that it matches the certificate, encrypts it with `ENCRYPTION_KEY`, and never shows it again. Leave the field blank when editing to keep the stored key.

TLS Docker monitors require `ENCRYPTION_KEY` to be set on the server (see [Configuration](#configuration)). Saving one without it fails with an error telling you so. If the key is ever removed or rotated incorrectly, affected checks fail with a decryption error until it is restored.

If the daemon's certificate is signed by a private CA that you also want the rest of Checkmate to trust, see the [Custom CA Trust Guide](https://checkmate.so/docs/settings/custom-ca-trust); for Docker monitors alone, the **CA certificate** field is enough.

### Securing the Docker daemon with TLS

The Docker daemon does not enable TLS by default. Follow these steps on the Docker host to generate a CA, a server certificate, and a client certificate for Checkmate. This is the procedure from [Docker's own guide](https://docs.docker.com/engine/security/protect-access/), condensed. Replace `docker.example.com` and `203.0.113.10` with your daemon's DNS name and IP.

**1. Create a CA.** The CA key gets a passphrase; keep it offline once the certificates are issued.

```bash
openssl genrsa -aes256 -out ca-key.pem 4096
openssl req -new -x509 -days 365 -key ca-key.pem -sha256 -subj "/CN=docker-ca" -out ca.pem
```

**2. Create the server certificate.** The subject alternative names must cover every name or address Checkmate will use to reach the daemon.

```bash
openssl genrsa -out server-key.pem 4096
openssl req -subj "/CN=docker.example.com" -sha256 -new -key server-key.pem -out server.csr
cat > server-ext.cnf <<EOF
subjectAltName = DNS:docker.example.com,IP:203.0.113.10
extendedKeyUsage = serverAuth
EOF
openssl x509 -req -days 365 -sha256 -in server.csr -CA ca.pem -CAkey ca-key.pem -CAcreateserial \
  -out server-cert.pem -extfile server-ext.cnf
```

**3. Create the client certificate for Checkmate.** Do not add a passphrase to this key; Checkmate cannot use encrypted private keys.

```bash
openssl genrsa -out key.pem 4096
openssl req -subj "/CN=checkmate" -new -key key.pem -out client.csr
echo "extendedKeyUsage = clientAuth" > client-ext.cnf
openssl x509 -req -days 365 -sha256 -in client.csr -CA ca.pem -CAkey ca-key.pem -CAcreateserial \
  -out cert.pem -extfile client-ext.cnf
rm client.csr server.csr server-ext.cnf client-ext.cnf
chmod 0400 ca-key.pem key.pem server-key.pem
chmod 0444 ca.pem server-cert.pem cert.pem
```

**4. Point the daemon at the certificates.** Move `ca.pem`, `server-cert.pem` and `server-key.pem` to `/etc/docker/certs/` and configure `/etc/docker/daemon.json`:

```json
{
  "hosts": ["unix:///var/run/docker.sock", "tcp://0.0.0.0:2376"],
  "tls": true,
  "tlsverify": true,
  "tlscacert": "/etc/docker/certs/ca.pem",
  "tlscert": "/etc/docker/certs/server-cert.pem",
  "tlskey": "/etc/docker/certs/server-key.pem"
}
```

On distributions where the systemd unit already passes `-H fd://` (Debian, Ubuntu and derivatives), the daemon refuses to start with `hosts` set in both places. Remove the flag from the unit with an override, then restart:

```bash
sudo systemctl edit docker.service
```

```ini
[Service]
ExecStart=
ExecStart=/usr/bin/dockerd
```

```bash
sudo systemctl daemon-reload && sudo systemctl restart docker
```

Open port `2376` on the host firewall only to the machine running Checkmate.

**5. Verify from the Checkmate host**, then paste `ca.pem`, `cert.pem` and `key.pem` into the monitor form:

```bash
docker --tlsverify --tlscacert=ca.pem --tlscert=cert.pem --tlskey=key.pem \
  -H=docker.example.com:2376 version
```

### Heartbeat monitors

A heartbeat monitor is passive: your job pings Checkmate when it runs, and the monitor goes down if no ping arrives within its alert window. Use it for cron jobs, backups and scheduled tasks.

Each ping URL combines the team's ping key with the monitor's slug:

```
https://<checkmate-host>/api/v1/heartbeat/<pingKey>/<slug>
```

- **Ping key**: one per team. Generate or rotate it in **Settings → Monitoring**. It is shown once, so copy it when it appears; rotating replaces it and the old key stops working.
- **Slug**: set when you create the monitor, for example `nightly-backup`. Lowercase letters, numbers and single hyphens.

| Route | Records |
|---|---|
| `GET` or `POST /<pingKey>/<slug>` | an up check |
| `GET` or `POST /<pingKey>/<slug>/fail` | a down check |
| `GET` or `POST /<pingKey>/<slug>/<exitCode>` | up for `0`, down for anything else |

Optional query parameters, on any route:

| Parameter | Effect |
|---|---|
| `duration=<ms>` | How long the run took, stored as the check's response time |
| `msg=<text>` | A message stored on the check |
| `create=true` | Creates the monitor if the slug doesn't exist yet (see below) |
| `interval=<ms>` | Alert window for a monitor created by `create=true` (default 1 day) |

```bash
# Report the exit code and how long the job took
START=$(date +%s); /path/to/job.sh; CODE=$?
curl -fsS -m 10 --retry 3 "https://<checkmate-host>/api/v1/heartbeat/<pingKey>/nightly-backup/$CODE?duration=$((($(date +%s) - START) * 1000))"
```

**Creating monitors from a job.** Add `create=true` and a ping to an unknown slug creates the heartbeat monitor, then records the ping. Later pings reuse it. The new monitor is named after the slug, owned by the admin who generated the ping key, and has no notifications until you add them in the UI. Requests with `create=true` are limited to 20 per hour per ping key, including pings to monitors that already exist, so remove the flag after the first run for jobs that ping more often than every 3 minutes. Without `create=true`, an unknown slug returns `404`, so a typo never creates a monitor silently.

```bash
curl -fsS "https://<checkmate-host>/api/v1/heartbeat/<pingKey>/nightly-backup?create=true&interval=3600000"
```

<a id="checkmate-connect"></a>
### Checkmate Connect

[Checkmate Connect](https://checkmate.so/connect) is an optional cloud service for self-hosted Checkmate, available from v4.0.0. It adds remote access to your installation without opening inbound ports, encrypted cloud backups with restore, and a watchdog that emails you when your server stops reporting. Checkmate runs fully without it. Connect is free during its beta.

To enroll a server:

1. Set `ENCRYPTION_KEY` on the server and every worker (see [Configuration](#configuration)). Enrolling requires it.
2. [Create a Connect account](https://connect.checkmate.so/sign-up) and add your server in the Connect dashboard. Copy the credential block it shows; it is shown only once.
3. As a superadmin, open **Settings → Checkmate Connect** in Checkmate and paste the block under **Enroll installation**.

Full guide: [checkmate.so/docs/connect](https://checkmate.so/docs/connect). The sections below cover the server-side details.

### Checkmate Connect remote access

Remote access keeps an outbound tunnel open from this server to Checkmate Connect, so you can reach the installation from its Connect address without opening inbound ports. A superadmin turns it on in **Settings → Checkmate Connect** after enrolling.

The tunnel forwards every request to this server's own `PORT`. The web UI loads over the Connect address only when this server serves it, which the default Docker image does. If you serve the client separately, for example from its own nginx or origin, only the API is reachable through Connect.

**Development.** `npm run dev` serves the client from Vite, so the API server has no UI to return and the Connect address answers `404`. To test remote access with the UI, have the server serve a production build of the client. From the repository root:

```bash
ln -s ../client/dist server/public
cd client && npx vite build --watch
```

`vite build --watch` rebuilds `client/dist` on every save; reload the Connect address to pick up changes. Both `server/public` and `client/dist` are gitignored.

To go back to the normal dev setup, stop `vite build --watch` and remove the link from the repository root:

```bash
rm server/public
```

This deletes only the link, not `client/dist`. Leave off the trailing slash: `rm server/public/` would target the linked directory instead of the link.

### Checkmate Connect backups

Cloud backups copy this installation's database to Checkmate Connect. Each backup is encrypted on this server before upload, so Connect only stores ciphertext.

- **Recovery key.** A superadmin generates it once in **Settings → Checkmate Connect**. It is shown only once and stored on this server encrypted with `ENCRYPTION_KEY`. No backup can be restored without it, so keep a copy somewhere other than this server.
- **What's backed up.** Only data you created: monitors and their check history, incidents, status pages, notifications, maintenance windows, users, teams and settings, plus the record of applied data migrations. Queue and worker state is never backed up; after a restore, the job queue is rebuilt from the restored monitors. A configuration backup also leaves out check history (`checks`, `monitorstats`, `geochecks`, `dockerlogs`).
- **Runs on the job queue.** "Back up now" queues the backup and whichever process runs jobs picks it up. With `QUEUE_PRIMARY_PROCESSES=false` and no worker running, it waits until a worker starts.
- **Scheduled backups.** A superadmin can turn them on in **Settings → Checkmate Connect** under **Scheduled backups** and choose how often (every 1, 3 or 7 days) and whether each backup is full or configuration only. The first scheduled backup starts as soon as they're turned on. Each one is queued like "Back up now", so exactly one process runs it; one that comes due while another backup, restore or key check is in progress is skipped until the next interval. Restarting Checkmate doesn't trigger an extra backup. Scheduled backups count towards your plan's backup versions like manual ones.
- **Tools.** Backups need `mongodump` and `mongorestore` from the MongoDB Database Tools on the processes that run jobs. The Docker image includes them. On a source install, install them and, if they aren't on `PATH`, set `CONNECT_MONGODUMP_BIN` and `CONNECT_MONGORESTORE_BIN`. The settings page shows the install steps until at least one job-processing process finds them.
- **Restore.** A superadmin picks a backup under **Restore a backup** in **Settings → Checkmate Connect** and confirms it. Checkmate downloads it, checks its size and checksum, decrypts it with the recovery key and replaces the current data with it, on whichever process runs jobs. User accounts are replaced too, so log in with an account from the backup afterwards. A backup can be restored into a database with a different name. Restoring a backup made by an older version of Checkmate brings back that version's migration record; restart Checkmate afterwards so the newer migrations run on the restored data.
- **Moving to a new server.** Enroll the new server with Checkmate Connect, then choose **I already have a recovery key** under **Recovery key** and enter the key from the original server. Checkmate decrypts one of your cloud backups to check the key before saving it, then lists the backups you can restore.

For more documentation, see the [Checkmate documentation portal](https://checkmate.so/docs).

<a id="performance"></a>
## Performance

Thanks to extensive optimizations, Checkmate operates with an exceptionally small memory footprint, requiring minimal memory and CPU resources. Here’s the memory usage of a Node.js instance running on a server that monitors 323 servers every minute:

![image](https://github.com/user-attachments/assets/37e04a75-d83a-488f-b25c-025511b492c9)

You can see the memory footprint of MongoDB on the same server (398Mb) for the same amount of servers:

![image](https://github.com/user-attachments/assets/3b469e85-e675-4040-a162-3f24c1afc751)

<a id="questions--ideas"></a>
## Questions & Ideas

If you have any questions, suggestions or comments, use [Discord channel](https://discord.gg/NAb6H3UTjK).

To suggest a feature or vote on what we build next, use the [feature requests board](https://checkmate.so/requests).

Feel free to ask questions or share your ideas - we'd love to hear from you!

<a id="features"></a>
## Features

- Completely open source, deployable on your servers or home devices (e.g Raspberry Pi 5)
- Several monitoring options: HTTP (with SSL certificate expiry), Ping, Port, DNS, Docker, gRPC, WebSocket, Game server
- Heartbeat monitors for cron jobs, backups and other scheduled tasks
- Page speed monitoring
- Infrastructure monitoring (memory, disk usage, CPU performance, network etc) - requires [Capture](https://github.com/bluewave-labs/capture) agent
  - Selective disk monitoring with mountpoint selection
- Incidents at a glance
- Dashboard with monitor status, uptime, currently down monitors, job queue and server health cards that you can rearrange and hide
- Status pages with 5 beautiful themes
- E-mail, Webhooks, Discord, Slack, PagerDuty, Matrix, Rocket.Chat, Mattermost, Microsoft Teams, Telegram, Pushover, ntfy, SignalGrid, Twilio (SMS) notifications
- Scheduled maintenance
- JSON query monitoring
- [Checkmate Connect](https://checkmate.so/docs/connect) (optional): remote access without opening inbound ports, encrypted cloud backups with scheduled runs and restore, and a watchdog that emails you when your server stops reporting
- Multi-language support for Arabic, Catalan, Chinese (Simplified), Chinese (Traditional, Taiwan), Czech, English, Finnish, French, German, Italian, Japanese, Polish, Portuguese (Brazil), Russian, Spanish, Swedish, Thai, Turkish, Ukrainian, and Vietnamese


## Monitor Lifecycle

1. A monitor executes a check (HTTP / ping / port / hardware via Capture agent)
2. The result is stored (success/failure + response time)
3. Recent check results are evaluated against the monitor's configured status change threshold
4. If the monitor's status change threshold is met and the current status is not equal to the previous status, the monitor's state changes (e.g. `up`, `down`, `breached`). New monitors start as `initializing`; monitors inside a maintenance window are set to `maintenance` and are not checked
5. Upon a state change: an incident is either created or resolved, depending on the monitor's current status
6. Notifications are triggered based on configuration

<a id="screenshots"></a>
## Screenshots

<p>
<img alt="Uptime monitors" src="https://checkmate.so/img/readme/uptime-list.webp" />
</p>
<p>
<img alt="Uptime monitor details" src="https://checkmate.so/img/readme/uptime-details.webp" />
</p>
<p>
<img alt="Infrastructure monitor details" src="https://checkmate.so/img/readme/infrastructure-details.webp" />
</p>
<p>
<img alt="PageSpeed monitor details" src="https://checkmate.so/img/readme/pagespeed-details.webp" />
</p>
<p>
<img alt="Public status page" src="https://checkmate.so/img/readme/status-page.webp" />
</p>



<a id="tech-stack"></a>
## Tech stack

- [ReactJs](https://react.dev/)
- [MUI (React framework)](https://mui.com/)
- [Node.js](https://nodejs.org/en)
- [MongoDB](https://mongodb.com)
- [Recharts](https://recharts.org)
- Lots of other open source components!

<a id="a-few-links"></a>
## A few links

- If you would like to support us, please consider giving it a ⭐ and click on "watch".
- Have a question or suggestion for the roadmap/featureset? Check our [Discord channel](https://discord.gg/NAb6H3UTjK) or [Discussions](https://github.com/bluewave-labs/checkmate/discussions) forum.
- Need a ping when there's a new release? Use [Newreleases](https://newreleases.io/), a free service to track releases.
- Watch a Checkmate [installation and usage video](https://www.youtube.com/watch?v=GfFOc0xHIwY)

<a id="contributing"></a>
## Contributing

We are [Alex](http://github.com/ajhollid) (team lead), [Gorkem](http://github.com/gorkem-bwl/), [Aryaman](https://github.com/Br0wnHammer), [Malena](https://github.com/malenacaroline) and [Mert](https://github.com/mertssmnoglu) helping individuals and businesses monitor their infra and servers.

We pride ourselves on building strong connections with contributors at every level. Despite being a young project, Checkmate has already earned more than 11K stars and attracted 150+ contributors from around the globe.

Our repo is starred by employees from **Google, Microsoft, Intel, Cisco, Tencent, Electronic Arts, ByteDance, JP Morgan Chase, Deloitte, Accenture, Foxconn, Broadcom, China Telecom, Barclays, Capgemini, Wipro, Cloudflare, Dassault Systèmes and NEC**, so don’t hold back — jump in, contribute and learn with us!

Here's how you can contribute:

0. Star this repo :)
1. Check [Contributor's guideline](https://checkmate.so/docs/getting-started/contributing). First timers are encouraged to check `good-first-issue` tag.
2. Read a detailed structure of [Checkmate](https://deepwiki.com/bluewave-labs/Checkmate) if you would like to deep dive into the architecture.
3. Open an issue if you believe you've encountered a bug.
4. Check for good-first-issue's if you are a newcomer.
5. Make a pull request to add new features/make quality-of-life improvements/fix bugs.
6. Check out this interactive walkthrough of the `Checkmate` codebase on CodeCanvas [here](https://www.code-canvas.com/?session=unauthenticatedGithub&repo=Checkmate&owner=bluewave-labs&branch=develop&OnboardingTutorial=true). To refine existing dataflow simulation or create new ones, follow the quick tutorial [here](https://docs.code-canvas.com/updating-diagram).

<a href="https://github.com/bluewave-labs/checkmate/graphs/contributors">
  <img src="https://contrib.rocks/image?repo=bluewave-labs/checkmate" />
</a>

[![Star History Chart](https://api.star-history.com/svg?repos=bluewave-labs/checkmate&type=Date)](https://star-history.com/#bluewave-labs/Checkmate&Date)

