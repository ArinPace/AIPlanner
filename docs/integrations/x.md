# X API in Flow MCP

The temporary **+** at the right end of Flow's top toolbar, immediately left of the Flow chat logo, opens **API connections**. It contains the existing WHOOP connection control and an X API connection control. X opens the official authorization page in the default browser. Return to Flow afterward; connection status refreshes automatically. This UI does not require the standalone Flow Connect desktop prototype.

X uses the same authenticated Flow MCP at `https://flowgetapp.vercel.app/api/mcp` as WHOOP. `planner_x_read` returns saved authorization status. `planner_x_api_read` performs bounded reads of the connected user's profile, API-visible direct messages, X Chat conversation metadata or events. All tools are read-only, with no posting, sending or deletion capability. ChatGPT may need to refresh the Flow plugin's tool list after deployment.

OAuth access and refresh tokens are encrypted in the cloud, scoped to the Flow account and never returned through MCP. This route requires neither the laptop nor the separate Codex receiver to stay online. Refresh-token rotation uses an account connection lock. Disconnect removes Flow's saved authorization; users can additionally revoke the app in X.

The owner configures the registered X client ID and secret through authenticated `POST /api/flow-connect/x/app`. The callback must be exactly `https://flowgetapp.vercel.app/api/flow-connect/x/callback`. The temporary implementation stores app configuration per Flow account. Requested scopes are `dm.read tweet.read users.read offline.access`. No write scope is requested.

X authorization being saved does not prove that every data category is readable. X may require API credits or additional access. The app never buys credits. Legacy DM endpoints have provider history limits; encrypted X Chat events remain encoded without the official connected-app key setup. The API tools report that limitation rather than claiming plaintext coverage.
