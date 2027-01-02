# API keys

An API key lets another tool read from or manage your Checkmate without a user's email and password. Use one to show monitor status in Home Assistant, to feed a dashboard, or to change monitors from a deploy script.

## Create a key

You need to be an admin.

1. Open **Settings** and select the **API keys** tab.
2. Select **Create**.
3. Give the key a name you will recognise later, such as the tool that uses it.
4. Choose the key's **Role**:
   - **User** sees what any team member sees: monitors, monitor groups, checks, incidents, maintenance windows, notification channels, status pages and tags.
   - **Admin** also sees what only admins see: server diagnostics, Docker container logs and the monitor export. The export contains monitor secrets. An Admin key is needed to change anything.
5. Choose its **Scope**:
   - **Read-only** can view, and change nothing.
   - **Read and write** can also create, change and delete. It is offered only for an Admin key.
6. Save. Checkmate shows the key once. Copy it then: Checkmate stores a hash of the key and cannot show it again.

Use a **User** key unless the tool needs more. A User key is always read-only, because every change in Checkmate is for admins.

A key belongs to your team, not to the person who created it. It keeps working if that person leaves.

## Use a key

Send the key as a bearer token:

```bash
curl -H "Authorization: Bearer ckm_your_key" https://checkmate.example.com/api/v1/monitors/team/status
```

Every response has the same envelope:

```json
{
	"success": true,
	"msg": "Monitor status retrieved successfully",
	"data": []
}
```

The full list of endpoints is at `/api-docs` on your Checkmate. Each endpoint that accepts a key says so, and names the scope the key needs.

## What a key can reach

| Area                  | User | Admin, Read-only                         | Admin, Read and write                                                   |
| --------------------- | ---- | ---------------------------------------- | ----------------------------------------------------------------------- |
| Monitors              | View | View, export, read Docker container logs | View, export, read Docker container logs, create, change, pause, delete |
| Monitor groups        | View | View                                     | View, create, rename, delete                                            |
| Checks                | View | View                                     | View, delete                                                            |
| Geo checks            | View | View                                     | View                                                                    |
| Incidents             | View | View                                     | View, resolve                                                           |
| Maintenance windows   | View | View                                     | View, create, change, delete                                            |
| Notification channels | View | View                                     | View, create, change, test, delete                                      |
| Server diagnostics    |      | View                                     | View                                                                    |
| Status pages          | View | View                                     | View, create, change, delete                                            |
| Tags                  | View | View                                     | View, create, change, delete                                            |

A key has a role, as a user does: `user` for a member's view, or `admin`. A few things are closed to every key:

- User accounts, invitations, team settings, proxies and server settings.
- Creating or deleting API keys.
- Deleting every monitor at once, which needs a superadmin.
- For a User key: exporting monitors, reading Docker container logs and reading the server diagnostics. These are for admins in the app, so they need an Admin key.

An incident resolved with a key is recorded as resolved by `API key: <name>`.

A notification channel's credentials (a bot token, a webhook URL, an ntfy topic) are never returned, to a key or to anyone else. The response says whether one is stored: `accessTokenSet`, `webhookUrlSet` and `topicSet`. Testing a channel with a key sends a real message.

### Role and scopes

A key has a role and a list of scopes. Each does one job:

- The **role** is `user` or `admin`, and decides whose view the key has. An endpoint that is for admins in the app needs an admin key.
- A **scope** is written `resource:action`, and decides whether the key may read or also change, and in which areas. Reading needs `read`. Changing needs `write`. A `write` scope includes `read` for the same area.

Settings offers both roles, and two scopes:

| Scope in Settings | Scopes stored       |
| ----------------- | ------------------- |
| Read-only         | `*:read`            |
| Read and write    | `*:read`, `*:write` |

`*` means every area in the table above.

The API accepts more when a key is created with `POST /api-keys`:

- A narrower list of scopes, for example `["monitors:read", "incidents:read"]`.
- A `role`, `user` or `admin`, as in Settings.

If `role` is left out, a key with any `write` scope is an admin key and any other key is a member key.

An Admin key, even a Read-only one, can read every monitor's secret, header values and Docker TLS key through `GET /monitors/export/json`. Give one only to a tool you would trust with those.

## Responses to expect

| Status | Meaning                                                                                                               |
| ------ | --------------------------------------------------------------------------------------------------------------------- |
| 401    | The key is wrong, expired or deleted                                                                                  |
| 403    | The key is valid but may not call this endpoint: it lacks the scope or the role, or the endpoint does not accept keys |
| 429    | The key has made more than 300 requests in a minute. The `RateLimit` headers say when to try again                    |

Each key has its own limit of 300 requests a minute. The limit of 600 a minute per address applies as well.

## Endpoints for integrations

### Check a key

`GET /api/v1/api-keys/current` describes the key that made the request. Any valid key can call it.

```json
{
	"success": true,
	"msg": "API key retrieved successfully",
	"data": {
		"version": "4.1.0",
		"teamId": "65f1c2a4d8b9e01234567890",
		"name": "Home Assistant",
		"role": "user",
		"scopes": ["*:read"]
	}
}
```

Call it once at setup to confirm the address and the key, to read the server version, and to tell one Checkmate from another by `teamId`.

### Status of every monitor

`GET /api/v1/monitors/team/status` returns one entry for each monitor in the team, ordered by name, in a single response.

```json
{
	"success": true,
	"msg": "Monitor status retrieved successfully",
	"data": [
		{
			"id": "65f1c2a4d8b9e01234567891",
			"name": "API",
			"type": "http",
			"status": "up",
			"uptimePercentage": 0.9987,
			"avgResponseTime": 154.34,
			"lastResponseTime": 242,
			"lastCheckTimestamp": 1796333992428
		}
	]
}
```

| Field                                 | Notes                                                               |
| ------------------------------------- | ------------------------------------------------------------------- |
| `status`                              | `up`, `down`, `paused`, `initializing`, `maintenance` or `breached` |
| `uptimePercentage`                    | A fraction from 0 to 1. Multiply by 100 for a percentage            |
| `avgResponseTime`, `lastResponseTime` | Milliseconds                                                        |
| `lastCheckTimestamp`                  | Milliseconds since 1 January 1970 UTC                               |

The last four fields are missing for a monitor that has not been checked yet.

This is the endpoint to poll. `GET /api/v1/monitors/team` returns full monitor configuration and is far larger.

## Home Assistant

### Show monitor status

This polls the status endpoint once a minute and creates three sensors for a monitor named `API`. It uses Home Assistant's RESTful integration.

In `secrets.yaml`:

```yaml
checkmate_authorization: "Bearer ckm_your_key"
```

In `configuration.yaml`:

```yaml
rest:
  - resource: https://checkmate.example.com/api/v1/monitors/team/status
    scan_interval: 60
    headers:
      Authorization: !secret checkmate_authorization
    sensor:
      - name: "Checkmate API status"
        value_template: >-
          {{ (value_json.data | selectattr('name', 'eq', 'API') | first).status }}
      - name: "Checkmate API response time"
        unit_of_measurement: "ms"
        value_template: >-
          {{ (value_json.data | selectattr('name', 'eq', 'API') | first).lastResponseTime }}
      - name: "Checkmate API uptime"
        unit_of_measurement: "%"
        value_template: >-
          {{ ((value_json.data | selectattr('name', 'eq', 'API') | first).uptimePercentage * 100) | round(2) }}
```

Replace `API` with the name of your monitor, and repeat the three sensors for each monitor you want. One request serves them all.

A read-only key is enough. At one request a minute it stays far below the limit.

### React when a monitor goes down

Polling notices a change within the polling interval. For an immediate reaction, have Checkmate call Home Assistant.

In Home Assistant, create an automation with a webhook trigger:

```yaml
alias: "Checkmate alert"
triggers:
  - trigger: webhook
    webhook_id: "a-long-random-id"
    allowed_methods:
      - POST
    local_only: true
actions:
  - action: notify.send_message
    target:
      entity_id: notify.my_device
    data:
      message: "{{ trigger.json.monitor.name }} is {{ trigger.json.monitor.status }}"
```

In Checkmate, create a **Webhook** notification channel with the address `http://<home-assistant>:8123/api/webhook/a-long-random-id` and add it to the monitors you want alerts for.

Checkmate sends a JSON body with these fields:

| Field       | Notes                                                 |
| ----------- | ----------------------------------------------------- |
| `type`      | What happened, such as `monitor_down` or `monitor_up` |
| `severity`  | `critical`, `warning`, `info` or `success`            |
| `monitor`   | `id`, `name`, `url` and `status`                      |
| `text`      | A readable summary                                    |
| `timestamp` | When it happened                                      |

Treat the webhook id like a password: anyone who knows it can trigger the automation. `local_only: true` limits it to your local network, so Checkmate must be on that network or you must set it to `false`.

This direction needs no API key.

## Keep keys safe

- A key is as powerful as its access level. Store it the way you store a password, and keep it out of source control.
- Give each tool its own key. You can then delete one without breaking the others, and the list shows when each was last used.
- "Last used" is updated at most once an hour.
- Deleting a key takes effect at once. The next request made with it gets a 401.
- If a key may have leaked, delete it and create a new one.
