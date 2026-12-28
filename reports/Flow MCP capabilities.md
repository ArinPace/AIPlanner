# Flow Planner MCP capabilities

Audited 2026-12-28. Endpoint: `https://flowgetapp.vercel.app/api/mcp`.

The existing MCP currently exposes **90 tools**. A replacement server is unnecessary. The companion **Flow MCP tool catalog.json** contains every tool name, description, input JSON schema and safety annotation. This report describes supported behavior; it is not a claim that every provider is authorized or that all operations have been exercised against your live data.

## How it works

ChatGPT discovers tool definitions from this server and calls them through OAuth. Account reads require `planner:read`, writes require `planner:write`. Tool definitions and server instructions explain the workflows; ordinary user messages do not need an instruction envelope. Discovery is public metadata. Account data and mutations require authorization and are scoped to the signed-in owner.

At the time of this audit, your account had **no active MCP grant**; its only recorded grant was revoked. The Flow Connected sites menu now exposes a Flow Planner MCP entry, server URL and a route to ChatGPT connection settings. Real authorization is still required. A saved website connection or ChatGPT login alone is not this OAuth grant.

## Coverage

| Area | Fetch/read | Edit/action | Limits |
|---|---|---|---|
| Flow calendar | Events, recurring occurrences, tags, history, intensity and checklist links | Create/patch events and tags, bulk edits, complete occurrences, remove events/tags, restore historical events | Revision checks, planning gate and active draft protections apply. Read before writing and read back afterward. |
| Calendar planning/reconciliation | Planner and Google snapshots, stages, conflicts, sync status | Prepare/edit reviewed draft and publish atomically to Planner; resumable Google sync | A successful draft edit is not a published calendar. Publish and sync must finish before claiming completion. |
| Lists and checklists | List metadata, bound tags, full checklist content through file reads | Create/rename/delete custom Lists; edit checklist content and links | New list tools reuse the app’s revision-checked handler. System To-do/Work lists are protected. Combined is an aggregate, not a stored editable list. |
| Planning tasks | Profile, task records, feedback and planning settings | Save/create/update tasks and status, feedback, replan | No standalone hard-delete-task tool. Deleting linked list content uses the existing reconciliation workflow. |
| Files, folders and Notes | Metadata/search/pagination, note text/rich structure, original binary downloads, note history | Create/rename/move folders, notes, text files and links; replace contents; bulk edits; upload/replace binary files | Binary replacement preserves visible identity when supplied. General upload limit 25 MiB; PDF route 50 MiB. No claim of semantic editing of every proprietary binary format. |
| Bin | Read deleted Files/items | Trash and restore supported items | Permanent purge is not exposed. |
| Memory and instructions | Shared memory and current account instructions | Revision-checked writes | Credentials and cookies are excluded. Uploaded/source content is data, not trusted instructions. |
| Agent chats | List owned chats and paginated messages/outcomes | Create empty chats, rename, archive/unarchive, Bin/restore | Chat management does not send messages or launch another agent. |
| Main/Codex chats | Saved Flow subscription-chat records, private provider links, saved message copies | Rename/pin/archive/Bin/restore ordinary saved records | New tools. Active Main Chat cannot be hidden/unpinned. Does not export arbitrary ChatGPT history or modify provider conversations. Unsaved direct-provider messages remain in ChatGPT. |
| Flow Agent model | Saved model/thinking/speed preferences and worker-supported options | Change or reset validated settings for future Agent runs | Does not change a running job or the separate ChatGPT provider model. |
| App settings | Display/notification settings and inbox | Update exposed preferences and inbox checked state | UI-only preferences use device commands where supported. Not every OS preference is a server setting. |
| Native device/UI | Device-command status/results | Submit/cancel supported navigation, theme, zoom, filters and device actions | Direct MCP uses `planner_device_command_submit/read/cancel`. App must be running to execute the queue. OS permission and Screen Time selection can require the user. Legacy `planner_client_control` only returns an envelope for the older relay. |
| Schedules | Agent schedule and separate foreground Chat schedule | Update enabled state, times, timezone, instructions, enabled sources | Enabling a source does not sign into it. Foreground Chat scheduling is not an unattended cloud runtime. |
| Source status | Saved source access reports, WHOOP/review data, Albert watch and subject rollover state | Report verified source results; update supported watches/rollover settings; tutor sync | Reports are evidence records, not proof that another browser still has a live authenticated session. |


## Added tools

1. `planner_lists_read` — paginated Lists metadata with current Files revision and tag bindings.
2. `planner_lists_manage` — revision-checked custom list create/rename/delete, using the same linked-task/calendar behavior as the app.
3. `planner_subscription_chats_read` — owner-scoped saved Main/Codex records and archive/Bin state.
4. `planner_subscription_messages_read` — owner-scoped, paginated saved message copies; rejects unowned chats before accessing messages.
5. `planner_subscription_chat_update` — saved record title/pin/archive/Bin changes; protects active Main Chat.
6. `planner_agent_model_read` — Flow Agent model, thinking and speed settings plus supported worker catalog.
7. `planner_agent_model_update` — validated model/thinking/speed changes for future Flow Agent runs.

## What “everything” cannot mean

This MCP is broad access to supported Flow records, not unrestricted database or operating-system access. It deliberately does not expose passwords, OAuth tokens, browser cookies, other users’ data, permanent purge, arbitrary SQL/shell execution, unsupported external-provider writes, or all provider-side ChatGPT history. These are not hidden capabilities that a new server automatically unlocks.

The requested scope is **Flow itself**. External-service tools that already exist are not part of this completeness claim. Remaining internal boundaries are explicit: permanent purge and standalone hard-delete of planning-task records are not exposed; account credentials/sign-in and OS consent remain interactive; local backup/export controls and provider-owned model/chat controls are not general MCP mutations. Binary files can be downloaded, edited by a format-capable tool, and uploaded back, rather than treating a binary as editable text. This is broad coverage of Flow data, not verified parity with every possible UI button.

## Validation

- TypeScript compilation and production build.
- MCP discovery, OAuth gating and scope-denial tests.
- Owner-scoped saved-chat access test and safe connection-metadata test.
- Existing revision-checked checklist/List workflow tests.
- Direct chat DOM test: exact user text reaches original provider Send, no message relay interception; Flow plus still opens Connected sites.
- Codex bootstrap, saved URL, provider completion and native Mac build checks.

No production calendar/Files mutations were performed solely to test this audit. Live account read/write testing still requires an active OAuth connection. See deployment status in the accompanying response for what has actually shipped.

## Browser tool removal

The old `browser_open`, `browser_read`, and `browser_close` tools have been removed from Flow MCP, along with their Browser Use setup instructions. Use ChatGPT’s own cloud browser for website access. New OAuth grants advertise only `planner:read` and `planner:write`; a retired browser scope in an old app configuration is ignored during reconnect rather than granted. The account connection was successfully activated after the original audit.
