# Comprehensive AionUi ↔ Employee #1 Feature Gap Analysis

> Generated: 2026-05-29 03:04
> Source: `ipcBridge.ts` (141 unique paths) vs `server.ts` (41 route patterns)
> Status: Employee #1 is a **partial replacement** with stub coverage

---

## Summary

| Area | ipcBridge Paths | server.ts Coverage | Gap |
|------|:-:|:-:|:-:|
| Agents | 5 | 5 | ✅ Covered |
| Assistants | 2 | 2 | ✅ Covered |
| Auth | 3 | 3 | ✅ Covered (webui iteration) |
| **Conversations** | 20+ | 4 | ❌ **14 missing** |
| Providers | 3 | 3 | ✅ Covered |
| MCP | 9 | 4 | ❌ 5 missing (->stub) |
| Remote Agents | 4 | 2 | ❌ 2 missing (->stub) |
| Filesystem | 20+ | 1 (catch-all) | ❌→stub |
| Skills | 18 | 3 (catch-all) | ❌→stub |
| Extensions | 14 | 1 (catch-all) | ❌→stub |
| Channel | 9 | 1 (catch-all) | ❌→stub |
| WebUI | 4 | 2 | ❌ 2 stubbed |
| Cron | 2 | 0 | ❌→stub |
| Teams | 1+ | 1 (catch-all) | ❌→stub |
| Shell | 5 | 1 (catch-all) | ❌→stub |
| System | 1 | 1 | ✅ Covered |
| Hub | 6 | 1 (catch-all) | ❌→stub |
| Others | ~10 | ~10 | ✅→stub |

---

## 1. AGENTS (`/api/agents/*`) — ✅ COMPLETE

| Path | Method | Status | Notes |
|------|--------|--------|-------|
| `/api/agents` | GET | ✅ | Returns `[employee1, ...custom]` |
| `/api/agents/refresh` | POST | ✅ | Stub response |
| `/api/agents/custom` | POST | ✅ | Creates custom agent |
| `/api/agents/custom/:id` | PUT | ✅ | Updates custom agent |
| `/api/agents/custom/:id` | DELETE | ✅ | Deletes custom agent |
| `/api/agents/custom/try-connect` | POST | ✅ | `{step:'success'}` |
| `/api/agents/:id/enabled` | PATCH | ✅ | Toggle enabled state |
| `/api/agents/health-check` | POST | ✅ | `{available:true, latency:0}` |

---

## 2. ASSISTANTS (`/api/assistants/*`) — ✅ COMPLETE (with pending seed fix)

| Path | Method | Status | Notes |
|------|--------|--------|-------|
| `/api/assistants` | GET | ⚠️ **Empty without seed** | Returns `[]` (seed sub-agent pending) |
| `/api/assistants` | POST | ✅ | Create |
| `/api/assistants/:id` | PUT | ✅ | Update |
| `/api/assistants/:id` | DELETE | ✅ | Delete |
| `/api/assistants/:id/state` | PATCH | ✅ | Set state |
| `/api/assistants/import` | POST | ✅ | Bulk import |

---

## 3. AUTH (`/api/auth/*`) — ✅ COMPLETE

| Path | Method | Status | Notes |
|------|--------|--------|-------|
| `/api/auth/status` | GET | ✅ | `needs_setup: true` |
| `/api/auth/login` | POST | ✅ | Login handler |
| `/api/auth/internal/users/system` | GET | ✅ | System user info |

---

## 4. CONVERSATIONS (`/api/conversations/*`) — ❌ MAJOR GAP

| Path | Method | Status | Notes |
|------|--------|--------|-------|
| `/api/conversations` | GET | ✅ | List (paginated) |
| `/api/conversations` | POST | ✅ | Create |
| `/api/conversations/active-count` | GET | ✅ | Active count |
| `/api/conversations/clone` | POST | ✅ | Clone |
| `/api/conversations/:id` | GET | ✅ | Get single conversation |
| `/api/conversations/:id` | PATCH | ❌→stub | Update (title, extra, model) |
| `/api/conversations/:id` | DELETE | ❌→stub | Delete conversation |
| `/api/conversations/:id/messages` | GET | **Missing** | Message list (paginated) |
| `/api/conversations/:id/messages` | POST | ✅ | Send message (auto-init session) |
| `/api/conversations/:id/associated` | GET | ❌→stub | Associated conversations |
| `/api/conversations/:id/slash-commands` | GET | ❌→stub | Slash commands |
| `/api/conversations/:id/side-question` | POST | ❌→stub | Side question |
| `/api/conversations/:id/artifacts` | GET | ❌→stub | List artifacts |
| `/api/conversations/:id/artifacts/:aid` | PATCH | ❌→stub | Update artifact |
| `/api/conversations/:id/confirmations` | GET | ❌→stub | List confirmations |
| `/api/conversations/:id/confirmations/:cid/confirm` | POST | ❌→stub | Confirm |
| `/api/conversations/:id/approvals/check` | GET | ✅ | Hardcoded `approved:true` |
| `/api/conversations/:id/reset` | POST | ❌→stub | Reset conversation |
| `/api/conversations/:id/cancel` | POST | ❌→stub | Stop generation |
| `/api/conversations/:id/warmup` | POST | ❌→stub | Warmup |
| `/api/conversations/:id/mode` | GET | ❌→stub | Get mode |
| `/api/conversations/:id/model` | GET | ❌→stub | Get model |
| `/api/conversations/:id/model` | PUT | ❌→stub | Set model |
| `/api/conversations/:id/workspace` | GET | ❌→stub | Workspace files |
| `/api/messages/search` | GET | ❌→stub | Search messages |
| WS `/ws` | WS | ⚠️ Partial | prompt/team/ping only |

---

## 5. PROVIDERS (`/api/providers/*`) — ✅ COMPLETE

| Path | Method | Status | Notes |
|------|--------|--------|-------|
| `/api/providers` | GET | ✅ | List (with enhanced) |
| `/api/providers` | POST | ✅ | Create |
| `/api/providers/:id` | PUT | ✅ | Update |
| `/api/providers/:id` | DELETE | ✅ | Delete |
| `/api/providers/fetch-models` | POST | ✅ | Fetch models |
| `/api/providers/detect-protocol` | POST | ✅ | Detect protocol |

---

## 6. MCP (`/api/mcp/*`) — ❌ PARTIAL

| Path | Method | Status | Notes |
|------|--------|--------|-------|
| `/api/mcp/servers` | GET | ✅ | List |
| `/api/mcp/servers/:id` | PUT | ✅ | Update |
| `/api/mcp/servers/:id` | DELETE | ✅ | Delete |
| `/api/mcp/servers/import` | POST | ⚠️ **Returns 404 for bootstrap** | `ensureBootstrapMcpServersInDb` fails |
| `/api/mcp/sync-to-agents` | POST | ✅ | Sync to agents |
| `/api/mcp/remove-from-agents` | POST | ✅ | Remove from agents |
| `/api/mcp/agent-configs` | GET | ❌→stub | Agent configs |
| `/api/mcp/oauth/check-status` | POST | ❌→stub | OAuth check |
| `/api/mcp/oauth/login` | POST | ❌→stub | OAuth login |
| `/api/mcp/oauth/logout` | POST | ❌→stub | OAuth logout |
| `/api/mcp/oauth/authenticated` | GET | ❌→stub | List authenticated |
| `/api/mcp/test-connection` | POST | ❌→stub | Test connection |

---

## 7. REMOTE AGENTS (`/api/remote-agents/*`) — ❌ PARTIAL

| Path | Method | Status | Notes |
|------|--------|--------|-------|
| `/api/remote-agents` | GET | ✅ | List (with persistence) |
| `/api/remote-agents` | POST | ✅ | Create |
| `/api/remote-agents/:id` | GET | ❌→stub | Get single |
| `/api/remote-agents/:id` | PUT | ❌→stub | Update |
| `/api/remote-agents/:id` | DELETE | ❌→stub | Delete |
| `/api/remote-agents/test-connection` | POST | ❌→stub | Test |
| `/api/remote-agents/:id/handshake` | POST | ❌→stub | Handshake |

---

## 8. FILESYSTEM (`/api/fs/*`, `/api/skills/*`) — ❌→STUB

18+ fs paths + 18 skill paths → **all stubbed**. The `fs` stubs cover the common paths but miss:
- `/api/fs/list` — directory listing
- `/api/fs/copy` — file copy
- `/api/fs/dir` — directory operations
- `/api/fs/zip` — zip files
- `/api/skills/builtin-auto` — list auto-injected skills
- `/api/skills/detect-external` — detect external skills
- `/api/skills/detect-paths` — detect skill paths
- `/api/skills/market/enable` / `disable` — skills market
- `/api/skills/materialize-for-agent` — materialize skills for agent
- `/api/skills/scan` — scan for skills
- `/api/skills/info` — skill info

---

## 9. EXTENSIONS (`/api/extensions/*`) — ❌→STUB

14 paths all stubbed. Extension system is entirely absent (themes, webui, i18n, agents, assistants, acp-adapters, mcp-servers, skills, settings-tabs, permissions, risk-level, enable/disable).

---

## 10. CHANNEL (`/api/channel/*`) — ❌→STUB

9 paths all stubbed. Channel pairing, users, sessions, settings all stubbed.

---

## 11. CRON (`/api/cron/jobs/*`) — ❌→STUB

- `/api/cron/jobs` GET — stubbed
- `/api/cron/jobs/:id/conversations` GET — stubbed
- `/api/cron/jobs/:id` GET — stubbed
- etc.

---

## 12. TEAMS (`/api/teams/*`) — ❌→STUB

Teams API entirely stubbed. The Employee #1 team orchestration is separate (via `POST /api/employee1/team/execute`).

---

## 13. SHELL (`/api/shell/*`) — ❌→STUB

5 paths stubbed. Shell operations (open-file, show-in-folder, open-external, check-tool-installed, open-folder-with) require IPC to Electron `shell` API, not HTTP responses.

---

## 14. WEBUI (`/api/webui/*`) — ❌→STUB

- `/api/webui/reset-password` — ✅ implemented
- `/api/webui/change-password` — ❌→stub
- `/api/webui/change-username` — ❌→stub
- `/api/webui/generate-qr-token` — ❌→stub

---

## 15. OTHER STUBBED AREAS

| Area | Paths | Notes |
|------|-------|-------|
| Preview History | 3 | list/save/get-content → stub |
| Document | 1 | convert → stub |
| Office Previews | 6 | ppt/word/excel start/stop → stub |
| Star Office | 1 | detect → stub |
| Google | 1 | subscription-status → stub |
| Bedrock | 1 | test-connection → stub |
| System Info | 1 | Covered ✅ |
| STT | 1 | Speech-to-text → stub |

---

## 16. IPC Handlers (employee1Bridge.ts)

| IPC Channel | Status | Notes |
|-------------|--------|-------|
| `e1:getBackendStatus` | ✅ | Returns status |
| `e1:getState` | ✅ | Returns session state |
| `e1:setModel` | ✅ | WIP - ProviderPool.setModel |
| `e1:executeTeamTask` | ✅ | Forwards to AgentTeamEngine |
| `e1:getChannels` | ✅ | Returns channel list |

**Missing IPC handlers** (used by renderer via Electron IPC, bypassing HTTP):
- Window controls (minimize/maximize/close)
- Application lifecycle (quit, restart, version)
- Dialog (file dialogs)
- Update (auto-update)
- Deep links
- Notifications

These are handled by `applicationBridge.ts`, not Employee #1.

---

## 17. MIGRATION LOGIC

| Migration Step | Status | Notes |
|----------------|--------|-------|
| `cleanupLegacyClientPreferences` | ✅ | Works via Employee #1 |
| `migrateLegacyMcpConfigToDb` | ✅ | Skipped (no legacy) |
| `configStorage` | ✅ | Works |
| `migrateProviders` | ✅ | Works |
| `migrateAssistantsToBackend` | ⚠️ | Runs but has nothing to migrate (no backend database) |
| `ensureBootstrapMcpServersInDb` | ❌ **Fails with 404** | POST `/api/mcp/servers/import` returns 404 |

---

## 18. CRITICAL FIXES NEEDED

### P0 (Blocking user experience):
1. **Assistants seed data** — being fixed by sub-agent
2. **`ensureBootstrapMcpServersInDb` 404** — POST `/api/mcp/servers/import` returns 404
3. **Conversation GET messages** — `/api/conversations/:id/messages` not implemented, breaks message history

### P1 (Broken features):
4. **File system operations** — /api/fs/list, /api/fs/copy, /api/fs/zip, /api/fs/dir all stubbed
5. **Skills reading** — `/api/skills/builtin-auto`, `/api/skills/builtin-rule`, `/api/skills/builtin-skill`, `/api/skills/info`, `/api/skills/import` all stubbed
6. **Conversation CRUD** — `/api/conversations/:id` PATCH, DELETE, associated, slash-commands, side-question, artifacts all stubbed
7. **Cron job CRUD** — all stubbed

### P2 (Edge case):
8. **WebUI** — change-password, change-username, generate-qr-token stubbed
9. **Remote agents** — get/put/delete/handshake per ID stubbed
10. **MCP OAuth** — all stubbed
11. **Extensions** — fully stubbed (themes, agents, assistants, permissions)
12. **Channel** — pairing approve/reject, settings/sync stubbed
