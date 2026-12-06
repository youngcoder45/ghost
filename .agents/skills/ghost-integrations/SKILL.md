---

name: ghost-integrations
description: Build software that talks to Ghost, the GitHub-compatible code host. Use when writing or porting an OAuth app, a webhook receiver, a Ghost App (bot, like a GitHub App), or a Probot or Octokit integration against Ghost.
---

# Building on Ghost

Ghost speaks GitHub's OAuth, REST and GraphQL, so GitHub libraries (Octokit, Probot, OAuth clients) work once pointed at Ghost's API host. Read the `ghost` skill first for the hosts. Below, `api.<domain>` is the API host (`api.ghost.procrastinator.fyi` on the hosted instance) and `<web>` is the web host.

Base URLs for libraries:

- REST: `https://api.<domain>/api/v3`
- GraphQL: `https://api.<domain>/api/graphql`
- Probot: set `GHE_HOST=api.<domain>`

Each section below holds the facts that differ from GitHub. Read the linked page before writing code for that part.

## OAuth apps

Docs: https://docs.ghost.procrastinator.fyi/oauth-apps

- The user registers the app under **Settings → OAuth apps**, or `<web>/<org>/settings/oauth-apps` for an organization. Ghost shows the client secret once.
- Authorize: `https://api.<domain>/login/oauth/authorize`. Token exchange: `https://api.<domain>/login/oauth/access_token`.
- Callback URLs must be `https://`, or `http://` on `localhost`, `127.0.0.1` or `[::1]`. At most 10. A `redirect_uri` must match a callback's scheme, host and port, with a path equal to or under it.
- PKCE with `S256` is supported. A client secret is always required.
- Device flow (CLIs): the app setting **Enable device flow** must be on. `POST https://api.<domain>/login/device/code`, then poll the token endpoint. No secret needed.
- **Expire user authorization tokens** gives 8-hour tokens with refresh tokens.
- Scopes use GitHub's names. Only `repo`, `public_repo` and the `*:public_key` scopes are enforced. Unknown scopes such as `workflow` are dropped.
- An organization can restrict OAuth apps. A blocked app sees the organization's repositories as nonexistent, public ones included, until an admin approves it.

## Webhooks

Docs: https://docs.ghost.procrastinator.fyi/webhooks and https://docs.ghost.procrastinator.fyi/webhooks/verifying-deliveries

- Headers: `X-Ghost-Event`, `X-Ghost-Delivery`, `X-Ghost-Timestamp`, `X-Ghost-Signature-256`, plus GitHub's `X-Hub-Signature-256`.
- Verify `X-Ghost-Signature-256`: HMAC-SHA256 with the `whsec_…` secret over `<timestamp>.<raw body>`, hex, prefixed `sha256=`. Use the raw bytes, reject timestamps more than 5 minutes off, compare in constant time.
- Deduplicate on `X-Ghost-Delivery`: delivery is at least once.
- Answer 2xx within 10 seconds and do slow work after. 410 turns the webhook off. Ghost does not follow redirects.
- Event names are Ghost's `noun.verb` form (`issue.opened`, `pull_request.synchronized`), and payloads are Ghost's format, not GitHub's.

## Ghost Apps

Docs: https://docs.ghost.procrastinator.fyi/apps

A Ghost App is a bot like a GitHub App: it acts as `<slug>[bot]` with fine-grained permissions on the repositories it is installed on.

- The user registers it under **Settings → Ghost Apps**, or `<web>/<org>/settings/apps`, and generates a `.pem` private key there. Ghost keeps no copy of the private key.
- App JWT: RS256, `iss` = App ID, `exp` at most 10 minutes after `iat`. It calls only `/app` endpoints.
- Installation tokens (`ghs_`, 1 hour): `POST /app/installations/{id}/access_tokens`. They work on REST, GraphQL, and as the git password with user `x-access-token`.
- Permissions: `metadata`, `contents`, `pull_requests`, `issues`, `statuses`, `members`, `administration`. No Checks API: a CI app posts commit statuses.
- User-to-server tokens do not work on GraphQL.
- One webhook URL per app.

### Porting from GitHub

Docs: https://docs.ghost.procrastinator.fyi/apps/porting-probot

Authentication ports unchanged. Webhook routing does not: Probot's `app.on("issues.opened")` never fires, because Ghost sends its own event names and payloads. Write a small handler that verifies the signature, reads `event.event`, and mints an installation token from `event.installation.id`. The docs page has the handler and the event name table.
