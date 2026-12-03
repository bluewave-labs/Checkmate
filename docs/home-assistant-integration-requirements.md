# Home Assistant integration: requirements

Status: draft, 2026-12-02. Assumes Checkmate API keys exist (planned separately).

## Goal

Let a Home Assistant user see the state of their Checkmate monitors as Home Assistant
entities, so they can put them on dashboards and use them in automations (for example,
turn a light red when the NAS goes down).

## Where it ships

- Home Assistant Core stopped accepting new integrations on 2026-12-01; new ones only
  enter Core by invitation. The integration ships through the **Home Assistant
  Marketplace** (HACS, built into Home Assistant since 2026.11).
- Users can install it from a link on day one. Being listed for everyone needs a pull
  request to `hacs/default`, which the HACS team says takes months. Open it on the
  first release.

## Scope of v1

In:

- Config flow: instance URL, API key, "verify SSL certificate" toggle.
- One Home Assistant device per monitor, grouped under one config entry per Checkmate
  instance.
- Entities per monitor:
  - `sensor` status: `up`, `down`, `paused`, `initializing`, `maintenance`, `breached`
    (enum device class; the values are `MonitorStatuses` in
    `server/src/domain/monitors/monitor.type.ts`).
  - `sensor` response time (ms) of the latest check.
  - `sensor` uptime %. Today this is all-time (lifetime up checks / total checks in
    `monitorstats`), stored as a fraction 0 to 1; the integration multiplies by 100.
  - `binary_sensor` connectivity, `on` when status is `up`. Convenience for automations.
- Polling through one `DataUpdateCoordinator`, default every 60 seconds.
- Monitors added in Checkmate appear after the next poll; deleted monitors become
  unavailable (removal by the user, same as Uptime Kuma).

Out of v1 (later releases, one at a time):

- Infrastructure metrics (CPU, memory, disk, temperature) and Docker containers.
- Certificate and domain expiry (both are per-monitor calls today:
  `/monitors/certificate/:id`, `/monitors/domain/:id`).
- Actions: pause or resume a monitor. Needs a write-scoped key.
- Incidents, status pages, update entity for Checkmate itself.
- Reauthentication and reconfigure flows, diagnostics. Home Assistant asks for these
  to be added after the first version anyway.

## Requirements on Checkmate (server)

These come from reading the current API on `develop`.

1. **API keys work for read endpoints, read-only.** The integration never needs write
   access in v1. A key scoped to "read" must be enough, and the docs should tell users to
   create one.
2. **Keys survive SSO.** Linking a user to SSO or turning on "enforce SSO" must not
   revoke or block API keys, or the integration breaks for exactly the teams the SSO
   work targets. Revocation of a key must return 401 so the integration can show
   "API key no longer valid".
3. **One call for the state of every monitor.** `GET /monitors/team` already returns all
   monitors with `status` and `recentChecks`, unpaginated, but it does not include
   `uptimePercentage`, and it returns the full monitor config. `GET /monitors/team/with-checks`
   has the stats but pages at 100. Pick one:
   - (recommended) add a slim `GET /monitors/team/status` that returns, for every
     monitor: `id`, `name`, `type`, `url`, `status`, `isActive`, `lastResponseTime`,
     `lastCheckTimestamp`, `uptimePercentage`. All of these already sit on the monitor
     plus its `monitorstats` document (the same `$lookup` that `findByTeamIdWithStats`
     uses), so it is one aggregation. No pagination, no config.
   - or accept `/team` plus a second call for uptime.
4. **Do not expose secrets to a read key.** The monitor response omits `dockerTlsKey` but
   still carries `secret` (and TLS material for Docker monitors). A key handed to a
   home automation box should not be able to read them. The slim endpoint in (3) solves
   this; otherwise the read scope needs a redacted response.
5. **Expose the running version.** `GET /settings/version` returns the latest published
   release and `updateAvailable`, not the version the instance runs. The integration
   needs the running version to say "Checkmate 4.3 or later is required" during setup.
6. **Stable contract.** The endpoints the integration uses are covered by the generated
   OpenAPI spec (`server/openapi.json`); changing them is a breaking change for the
   integration and needs a note in the release notes.

## Requirements on the integration

- Repo: `bluewave-labs/ha-checkmate`, public, issues on, description
  and topics set. License MIT or Apache-2.0 (OSI-approved, required by the catalog).
- Layout: `custom_components/checkmate/` with `manifest.json` (`domain: checkmate`,
  `version`, `documentation`, `issue_tracker`, `codeowners`, `iot_class: local_polling`,
  `config_flow: true`), `translations/en.json`, `brand/icon.png` and `brand/logo.png`,
  `hacs.json`, `README.md`.
- CI: `hassfest` and the HACS action pass with no ignores. Full GitHub release per
  version, tag equal to `manifest.json` version.
- HTTP calls go through a small client module. Publishing it to PyPI as
  `checkmate-client` is optional for the Marketplace, but needed if Home Assistant ever
  invites it into Core.
- Setup errors are specific: cannot connect, invalid API key, Checkmate version too old,
  SSL error.
- Tests: config flow (success and each error) and coordinator setup, using
  `pytest-homeassistant-custom-component`. Follow the Bronze rules of the integration
  quality scale even though custom integrations are not graded.
- Tested against the Home Assistant beta each month; `homeassistant` minimum set in
  `hacs.json`.

## Who maintains it

gorkem-bwl owns it (see decisions). It is Python, outside the TypeScript and Go
codebases the team works in, and Home Assistant ships monthly. Deprecations get 12
months' notice, so the load is small but not zero.

## Decisions (2026-12-02)

- Uptime %: ship the all-time figure in v1. A 24-hour or 30-day figure comes in a later
  release, once the server provides one.
- Repo: `bluewave-labs/ha-checkmate`.
- Ownership: Claude builds v1 and its tests; gorkem-bwl is codeowner and approves
  releases.
- Catalog: gorkem-bwl opens the `hacs/default` pull request on the first release.

## Still open

- Slim status endpoint (recommended) or reuse `/monitors/team`? Decide with the API key
  work.
- Minimum Checkmate version: the release that ships API keys.
