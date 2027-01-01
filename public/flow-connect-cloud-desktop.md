# Sign in on the cloud desktop

The original Flow Connect sign-in popup used a macOS-only WebKit bridge. `cloud-desktop.mjs` supplies that bridge for a visible Chrome/Chromium window on Linux. It does not use the paid X API or copy a session from the user's Mac.

On the cloud computer where Flow Connect is already prepared:

```sh
cd /workspace/FlowConnect
npm ci --prefix flow --ignore-scripts
node flow/cloud-desktop.mjs
```

Open the cloud desktop to view the window. Click **Connect** or **Reconnect** and sign in yourself in the X browser window. Complete any X verification there. If Flow Connect requests your existing X Chat PIN, enter it only in that desktop form, never in chat.

The launcher reads the existing private `flow/.env` without displaying it and starts/reuses the prepared Docker services. It creates a separate browser profile under `flow/.desktop-profile` (0700). Both the X browser and Flow Connect run on the same cloud machine; the two local login cookies are submitted only to that machine's authenticated loopback connector. No remote receiver is involved. The connector stores its existing encrypted account state in the existing Docker volume. Do not delete the volume, replace the encryption secret or include either private store in an archive or environment template.

After login, verify `flow_connect_status` and an actual read using the on-demand task MCP. Closing the browser is okay after the connector has verified the account; later tasks start/reuse the local services using `flow/task-mcp.mjs`. Test a service restart on the actual cloud machine before claiming persistence. A fresh machine or discarded workspace does not inherit these credentials. X can still require reauthentication or refuse a cloud network connection.

This launcher requires Node 22+, `playwright-core`, installed Chrome/Chromium, a visible desktop and the project's prepared Docker setup. It does not alter system browser profiles, browser controller services, sandbox settings or paid API settings.
