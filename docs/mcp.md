# MCP server

Checkmate has a built-in [Model Context Protocol](https://modelcontextprotocol.io) (MCP) server. It lets an AI agent, such as Claude Code or Codex, read your monitors, incidents, checks and maintenance windows, so you can ask "which monitors are down?" or "why did the API go down last night?" and have the agent look it up.

The server is read-only. An agent cannot create, change or delete anything through it.

## Turn it on

The MCP server is off by default. Set `MCP_ENABLED=true` in the server's environment and restart it.

In Docker Compose:

```yaml
services:
  checkmate:
    environment:
      - MCP_ENABLED=true
```

The endpoint is `/api/v1/mcp` on your Checkmate, for example `https://checkmate.example.com/api/v1/mcp`.

## Connect an agent

An agent signs in with a Checkmate [API key](api-keys.md). A read-only key is all it needs.

### From the app

1. Open **Settings** and select the **API keys** tab.
2. Select **Create**, name the key after the agent, choose **Read-only** and save.
3. The page that shows the new key also shows **Connect an AI agent**, with the setup for your agent already filled in. Copy it.

The same panel is on the **API keys** tab for a key you saved earlier. There it has `<your-api-key>` in place of the key, because Checkmate cannot show a key again after it is created.

The panel appears only when the MCP server is on.

### Claude Code

Run this in a terminal, in the project you want to use it from:

```bash
claude mcp add --transport http checkmate https://checkmate.example.com/api/v1/mcp --header "Authorization: Bearer ckm_your_key"
```

In Claude Code, run `/mcp` to confirm that `checkmate` is connected, then ask a question such as "list my Checkmate monitors".

### Codex

Add this to `~/.codex/config.toml`:

```toml
[mcp_servers.checkmate]
url = "https://checkmate.example.com/api/v1/mcp"
http_headers = { "Authorization" = "Bearer ckm_your_key" }
```

Restart Codex. `codex mcp list` shows the server.

### Other agents

Any MCP client works if it can do all three of these:

- Connect to a remote server over Streamable HTTP.
- Send a custom `Authorization` header.
- Reach your Checkmate over the network.

Give it the endpoint address and the header `Authorization: Bearer ckm_your_key`. Keep the space between `Bearer` and the key.

A client that only signs in with OAuth cannot connect. That includes the connector settings of most hosted chat apps, which also connect from their provider's servers and so cannot reach a Checkmate on a private network.

## What an agent can do

| Tool                       | What it returns                                                         | Scope                     |
| -------------------------- | ----------------------------------------------------------------------- | ------------------------- |
| `list_monitors`            | The team's monitors with their configuration and status                 | `monitors:read`           |
| `get_monitor`              | One monitor's configuration and status                                  | `monitors:read`           |
| `get_monitor_statuses`     | Status, uptime and response time of every monitor                       | `monitors:read`           |
| `get_uptime_details`       | Uptime history and response-time statistics for one uptime monitor      | `monitors:read`           |
| `list_incidents`           | The team's incidents, a page at a time, filtered by status or monitor   | `incidents:read`          |
| `get_incident`             | One incident with its monitor and, if resolved by hand, who resolved it | `incidents:read`          |
| `list_checks`              | The individual check results for one monitor over a date range          | `checks:read`             |
| `list_maintenance_windows` | The team's maintenance windows                                          | `maintenance-window:read` |

Each tool returns what the matching REST endpoint returns to the same key, as JSON.

You do not call a tool by name. Ask the agent a question and it chooses:

- "Give me a health overview of my monitors."
- "What incidents are ongoing right now?"
- "Show the failed checks for the API monitor over the last day."
- "Is any maintenance scheduled?"

## What a key allows

An agent sees only the tools its key's scopes allow.

- A **Read-only** or **Read and write** key from Settings holds `*:read` and sees all eight.
- A key created through the API with narrower scopes sees fewer. A key with `["incidents:read"]` sees `list_incidents` and `get_incident` and nothing else.

A tool always reads the team the key belongs to. The agent has no way to name another team.

Only API keys are accepted. A user's session token is refused.

The [rate limits for API keys](api-keys.md#responses-to-expect) apply: 300 requests a minute for each key.

## If it does not work

| What you see                                    | Cause                                                                                                   |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| 404 from `/api/v1/mcp`                          | The MCP server is off, or the server was not restarted after `MCP_ENABLED` was set                      |
| 401 "An API key is required"                    | The `Authorization` header is missing or malformed. Check for the space after `Bearer`                  |
| 401 "Invalid API key"                           | The key is wrong, expired, deleted, or belongs to a different Checkmate                                 |
| The connection times out                        | The address is wrong. Use the address you open Checkmate at, with `/api/v1/mcp` added and no extra port |
| The agent lists no tools, or "Method not found" | The key has no scope that any tool accepts                                                              |
| A tool the agent should have is missing         | The key lacks that tool's scope. See the table above                                                    |
| A tool returns "Internal server error"          | The server failed while answering. The cause is in the server log; it is not sent to the agent          |

To test the endpoint without an agent:

```bash
curl -X POST https://checkmate.example.com/api/v1/mcp -H "Content-Type: application/json" -d '{}'
```

A 401 means the MCP server is on and waiting for a key. A 404 means it is off.

## Keep it safe

- Give each agent its own read-only key. You can then delete one without breaking the others, and the key list shows when each was last used.
- An agent can read everything a read-only key can, including monitor addresses and the details of whoever resolved an incident. Connect only agents you trust with that.
- What the agent reads is sent to the AI provider behind it. Check that this fits your organisation's rules before you connect one.
- Deleting the key disconnects the agent at once.
