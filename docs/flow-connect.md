# Flow Connect desktop preview

The personal X-only prototype is a separate licensed source fork at `../FlowConnect` (upstream ConnectChats selfhost, AGPL-3.0). Its native Mac portal is installed as `~/Applications/Flow Connect.app`. See `../FlowConnect/flow/README.md` for startup, storage and tests.

Flow's native Mac host exposes two trusted-page actions: `openFlowConnect` opens that installed app, and `flowConnectStatus` retrieves sanitized X connection state from its authenticated loopback API. The connections menu shows this only when the desktop installation exists. When available, X's Connect button opens the portal and its status uses the connector's actual account state rather than the old browser's saved ready bit. Other platforms retain their current behavior.

The connector and Postgres run in the existing local Colima spur-codex profile. Only the portal is published, on loopback port 8787. No credentials are returned through Flow's JS bridge. The local desktop capability lives in a mode-0600 file under Application Support/Flow Connect. Do not commit it. Message reads use a separately authenticated, read-only local MCP endpoint.

This preview does not add tools to Planner MCP, publicly expose the desktop, or automatically attach the local MCP to remote ChatGPT. Remote AI access needs a separately configured secure transport. Desktop sleep pauses synchronization. A production multiuser service needs isolated accounts and user-scoped permissions; do not share this personal instance between Flow users.

Checks: TypeScript build, `scripts/test-flow-connect-ui.mjs`, native Mac signed self-test, fork desktop authorization unit tests and `flow/smoke.mjs`. Live X login and sync require the account owner to finish sign-in, possibly including their existing X Chat PIN. Never infer connected status from a build passing or browser cookies alone.
