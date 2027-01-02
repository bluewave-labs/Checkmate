# MCP server

Checkmate has a built-in [Model Context Protocol](https://modelcontextprotocol.io) (MCP) server. It lets an AI agent, such as Claude or Codex, work with your monitors, incidents, checks and maintenance windows. You can ask "which monitors are down?" or "why did the API go down last night?" and have the agent look it up, or tell it "add a monitor for example.com" or "schedule maintenance for the API tomorrow at 2am" and have it make the change.

What an agent may do depends on its API key. With a read-only key it can only look.

## Turn it on

The MCP server is off by default. An admin turns it on in the app:

1. Open **Settings** and select the **API keys** tab.
2. Switch on **MCP server**.

It takes effect at once, with no restart. Switch it off the same way, and every agent is refused from its next request.

The endpoint is `/api/v1/mcp` on your Checkmate, for example `https://checkmate.example.com/api/v1/mcp`.

## Connect an agent

An agent signs in with a Checkmate [API key](api-keys.md). Choose the key by what the agent should be able to do:

- **User** for an agent that answers questions about your monitors. A User key is always read-only.
- **Admin**, **Read-only** for an agent that should also report on the health of the Checkmate server itself, without being able to change anything.
- **Admin**, **Read and write** for an agent that should also create, change and delete things.

### From the app

1. Open **Settings** and select the **API keys** tab.
2. Select **Create**, name the key after the agent, choose its role and scope and save.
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

### Claude on the web, desktop and mobile

Claude connects from Anthropic's servers, not from your computer, so your Checkmate must be reachable from the internet over HTTPS. A Checkmate on a private network or behind a VPN cannot be connected this way; use Claude Code instead.

1. In Claude, open **Settings**, then **Connectors**, and add a custom connector.
2. Enter a name and the endpoint address, for example `https://checkmate.example.com/api/v1/mcp`.
3. Choose to authenticate with a request header, not OAuth. Set the header name to `Authorization` and its value to `Bearer ckm_your_key`.
4. Save, then switch the connector on in a conversation and ask a question such as "list my Checkmate monitors".

On a Team or Enterprise plan an owner adds the connector once, and everyone in the organisation then uses the same key.

### Other agents

Any MCP client works if it can do all three of these:

- Connect to a remote server over Streamable HTTP.
- Send a custom `Authorization` header.
- Reach your Checkmate over the network.

Give it the endpoint address and the header `Authorization: Bearer ckm_your_key`. Keep the space between `Bearer` and the key.

A client that only signs in with OAuth cannot connect. ChatGPT's custom connectors are one: they offer OAuth or no sign-in, and cannot send an API key.

Hosted apps connect from their provider's servers, so they cannot reach a Checkmate on a private network. Agents that run on your own computer, such as Claude Code and Codex, can.

## What an agent can do

Tools that read:

| Tool                         | What it returns                                                                                      | Scope                     |
| ---------------------------- | ---------------------------------------------------------------------------------------------------- | ------------------------- |
| `list_monitors`              | The team's monitors with their configuration and status, optionally only those in one group          | `monitors:read`           |
| `get_monitor`                | One monitor's configuration and status                                                               | `monitors:read`           |
| `get_monitor_statuses`       | Status, uptime and response time of every monitor                                                    | `monitors:read`           |
| `get_uptime_details`         | Uptime history and response-time statistics for one uptime monitor                                   | `monitors:read`           |
| `list_incidents`             | The team's incidents, a page at a time, filtered by status or monitor                                | `incidents:read`          |
| `get_incident`               | One incident with its monitor and, if resolved by hand, who resolved it                              | `incidents:read`          |
| `list_checks`                | The individual check results for one monitor over a date range                                       | `checks:read`             |
| `list_maintenance_windows`   | The team's maintenance windows                                                                       | `maintenance-window:read` |
| `list_notification_channels` | The team's notification channels, without their credentials                                          | `notifications:read`      |
| `get_notification_channel`   | One notification channel, without its credentials                                                    | `notifications:read`      |
| `list_status_pages`          | The team's status pages with their settings                                                          | `status-page:read`        |
| `list_groups`                | The team's monitor groups, ordered by name                                                           | `groups:read`             |
| `get_group`                  | One monitor group                                                                                    | `groups:read`             |
| `list_tags`                  | The team's tags                                                                                      | `tags:read`               |
| `get_tag`                    | One tag                                                                                              | `tags:read`               |
| `get_system_diagnostics`     | The health of the Checkmate server itself: CPU, memory, uptime and database size. Needs an admin key | `diagnostic:read`         |

Tools that change something:

| Tool                           | What it does                                                                | Scope                      |
| ------------------------------ | --------------------------------------------------------------------------- | -------------------------- |
| `create_monitor`               | Creates a monitor, which starts checking at once                            | `monitors:write`           |
| `edit_monitor`                 | Changes a monitor's settings                                                | `monitors:write`           |
| `pause_monitors`               | Pauses or resumes one or more monitors                                      | `monitors:write`           |
| `delete_monitor`               | Deletes a monitor with its check history and incidents                      | `monitors:write`           |
| `update_monitor_notifications` | Attaches or detaches notification channels on several monitors at once      | `monitors:write`           |
| `resolve_incident`             | Marks an ongoing incident as resolved, with an optional comment             | `incidents:write`          |
| `create_maintenance_window`    | Schedules a maintenance window for one or more monitors                     | `maintenance-window:write` |
| `edit_maintenance_window`      | Changes a maintenance window, or switches it off                            | `maintenance-window:write` |
| `delete_maintenance_window`    | Deletes a maintenance window                                                | `maintenance-window:write` |
| `create_notification_channel`  | Creates a notification channel of any type                                  | `notifications:write`      |
| `edit_notification_channel`    | Changes a notification channel; credentials it is not sent are kept         | `notifications:write`      |
| `delete_notification_channel`  | Deletes a notification channel and detaches it from its monitors            | `notifications:write`      |
| `test_notification_channel`    | Sends a real test alert through one channel, saved or not                   | `notifications:write`      |
| `test_monitor_notifications`   | Sends a real test alert through every channel on a monitor                  | `notifications:write`      |
| `create_status_page`           | Creates a status page, without a logo                                       | `status-page:write`        |
| `edit_status_page`             | Changes a status page, or removes its logo                                  | `status-page:write`        |
| `delete_status_page`           | Deletes a status page                                                       | `status-page:write`        |
| `create_group`                 | Creates a monitor group                                                     | `groups:write`             |
| `rename_group`                 | Renames a monitor group                                                     | `groups:write`             |
| `delete_group`                 | Deletes a monitor group. Its monitors are kept and are no longer in a group | `groups:write`             |
| `create_tag`                   | Creates a tag for labelling monitors                                        | `tags:write`               |
| `edit_tag`                     | Renames a tag or changes its color                                          | `tags:write`               |
| `delete_tag`                   | Deletes a tag and removes it from every monitor                             | `tags:write`               |

Each tool does what the matching REST endpoint does for the same key, and returns the same data as JSON.

A monitor is put in a group with `create_monitor` or `edit_monitor`, which take the group's id as `groupId`. A monitor can be in one group. `list_monitors` takes a group's id as `group` to return only that group's monitors.

You do not call a tool by name. Ask the agent a question or give it a task, and it chooses:

- "Give me a health overview of my monitors."
- "What incidents are ongoing right now?"
- "Show the failed checks for the API monitor over the last day."
- "Add an HTTP monitor for https://example.com that checks every five minutes."
- "Pause the staging monitors."
- "Schedule maintenance for the API tomorrow from 2am to 3am."
- "Which monitors have no notification channel?"
- "Tag every monitor on the payments service as production."
- "Create a group called Websites and put the three marketing site monitors in it."
- "Send a test alert through the on-call Slack channel."

## What a key allows

An agent sees only the tools its key's scopes allow.

- A **User** key sees the fifteen read tools open to every team member.
- An **Admin** key with **Read-only** sees sixteen: the same fifteen and `get_system_diagnostics`. It can change nothing.
- An **Admin** key with **Read and write** sees all thirty-nine.
- A key created through the API with narrower scopes sees fewer. A key with `["incidents:read"]` sees `list_incidents` and `get_incident` and nothing else.

An agent sees a tool when its key has both the scope and the role the tool needs. A `write` scope includes `read` for the same resource, so an agent that may change monitors can also look them up.

A tool always works on the team the key belongs to. The agent has no way to name another team.

What an agent changes is recorded as the key's doing. An incident it resolves shows as resolved by `API key: <name>`.

Only API keys are accepted. A user's session token is refused.

The [rate limits for API keys](api-keys.md#responses-to-expect) apply: 300 requests a minute for each key.

## If it does not work

| What you see                                     | Cause                                                                                                   |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------------- |
| 404 from `/api/v1/mcp`                           | The MCP server is off. Turn it on in Settings, on the API keys tab                                      |
| 401 "An API key is required"                     | The `Authorization` header is missing or malformed. Check for the space after `Bearer`                  |
| 401 "Invalid API key"                            | The key is wrong, expired, deleted, or belongs to a different Checkmate                                 |
| The connection times out                         | The address is wrong. Use the address you open Checkmate at, with `/api/v1/mcp` added and no extra port |
| The agent lists no tools, or "Method not found"  | The key has no scope that any tool accepts                                                              |
| A tool the agent should have is missing          | The key lacks that tool's scope. See the tables above                                                   |
| The agent says it cannot create or change things | The key is read-only. Create a **Read and write** key and connect the agent with that                   |
| Claude on the web starts an OAuth sign-in        | The connector was saved without the request header. Edit it and add `Authorization`                     |
| A tool returns "Internal server error"           | The server failed while answering. The cause is in the server log; it is not sent to the agent          |

To test the endpoint without an agent:

```bash
curl -X POST https://checkmate.example.com/api/v1/mcp -H "Content-Type: application/json" -d '{}'
```

A 401 means the MCP server is on and waiting for a key. A 404 means it is off.

## Keep it safe

- Give each agent its own key. You can then delete one without breaking the others, and the key list shows when each was last used.
- Give an agent a read-only key unless it needs to change things.
- An agent with a write key can delete monitors and their history, and that cannot be undone. Most agents ask before they act, but that is the agent's choice: Checkmate cannot make it ask.
- Each call of a tool that changes something is written to the server log with the tool's name and the key's id.
- An agent can read everything its key can, including monitor addresses and the details of whoever resolved an incident. Connect only agents you trust with that.
- What the agent reads and what you tell it are sent to the AI provider behind it. That includes any secret you give it for a monitor, such as a request header value. Check that this fits your organisation's rules before you connect one.
- A notification channel's credentials (a bot token, a webhook URL, an ntfy topic) cannot be read back by an agent or anyone else. An agent can replace one, and any credential you give it to do so is sent to the AI provider behind it.
- The two test tools send real messages to real channels. An agent with `notifications:write` can also make the server send a test alert to a webhook URL of its choosing.
- An agent with an Admin key can read the server diagnostics, which include the database's host and name and the size of every collection.
- An Admin key can also read monitor secrets through the REST API's monitor export, even with the Read-only scope. No tool does that, so an agent using the key only through MCP cannot, but anything else holding the key can.
- An agent with `status-page:write` can publish a status page, which shows the monitors on it to anyone with the address. It cannot upload a logo.
- Deleting the key disconnects the agent at once.
