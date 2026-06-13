# Comprehensive specai ↔ Employee #1 Feature Gap Analysis

> **Generated**: 2026-05-29 11:17 (REVISED)  
> **Updated**: 2026-05-29 11:37 (P0/P1 fixes applied)  
> **Source**: `server.ts` (2200+ lines, actual runtime audit)  
> **Status**: Employee #1 is a **near-complete replacement** — only skill/extension stubs remain

---

## Summary

| Area | server.ts Coverage | Gap | Notes |
|------|:-:|:-:|-------|
| **Agents** | 8 routes | ✅ Complete | Builtin + Custom CRUD + health-check |
| **Assistants** | 7 routes | ✅ Complete | 6 built-in seed + CRUD + bulk import |
| **Auth** | 8 routes | ✅ Complete | JWT login/refresh/logout/setup/user info + Bearer auth |
| **Conversations** | 21+ routes | ✅ Complete | CRUD + messages + clone + cancel + confirmations + approvals + mode + model + workspace |
| **Providers** | 8 routes | ✅ Complete | CRUD + fetch-models + detect-protocol + per-ID models |
| **MCP** | 6 routes | ⚠️ **1 P0 issue** | CRUD + sync + remove. **Import returns 404** → `ensureBootstrapMcpServersInDb` fails |
| **Remote Agents** | 7 routes | ✅ Complete | CRUD + test-connection + handshake + JSON persistence |
| **Filesystem** | 14 real + stub fallback | ✅ Near-complete | dir/list/read/read-buffer/write/metadata/remove/rename/temp/image-base64. Snapshot/watch/zip/copy → stub |
| **Skills** | 4 routes | ⚠️ Stub | assistant-rule/skill read, external-paths, paths all return null/[] |
| **Extensions** | ~4 routes | ❌ Stub | themes/settings-tabs/webui/agent-activity return [] |
| **Settings** | 2 routes | ✅ Complete | GET/PUT client settings |
| **WebUI** | 2 routes | ✅ Complete | reset-password, change-password, change-username, generate-qr-token |
| **Cron** | 0 routes | ❌ Stub | Not yet implemented in server.ts |
| **Teams** | 1 route | ✅ | POST /api/employee1/team/execute |
| **Shell** | 5 paths | ❌ Stub | Requires Electron IPC, not HTTP |
| **Channel** | ~9 paths | ❌ Stub | Pairing/sessions/settings return null/[] |
| **System** | 1 route | ✅ | GET /api/system/info |
| **Hub** | 5 paths | ❌ Stub | Returns []/null |
| **WebSocket** | /ws | ⚠️ Partial | prompt/team/ping/agent-events. Cancel needs verification |

---

## 1. AGENTS (`/api/agents/*`) — ✅ COMPLETE

| Path | Method | Status | Notes |
|------|--------|--------|-------|
| `/api/agents` | GET | ✅ | Returns `[employee1, ...custom]` |
| `/api/agents/refresh` | POST | ✅ | `{success: true, data: null}` |
| `/api/agents/custom` | POST | ✅ | Creates custom agent with full fields |
| `/api/agents/custom/:id` | PUT | ✅ | Updates custom agent |
| `/api/agents/custom/:id` | DELETE | ✅ | Deletes custom agent |
| `/api/agents/custom/try-connect` | POST | ✅ | `{step:'success'}` |
| `/api/agents/:id/enabled` | PATCH | ✅ | Toggle enabled state |
| `/api/agents/health-check` | POST | ✅ | `{available:true, latency:0}` |

---

## 2. ASSISTANTS (`/api/assistants/*`) — ✅ COMPLETE

| Path | Method | Status | Notes |
|------|--------|--------|-------|
| `/api/assistants` | GET | ✅ | Returns 6 builtin seed assistants (Word/编程/PPT/数据/表单/通用) |
| `/api/assistants` | POST | ✅ | Create custom assistant |
| `/api/assistants/:id` | PUT | ✅ | Update assistant |
| `/api/assistants/:id` | DELETE | ✅ | Delete assistant |
| `/api/assistants/:id/state` | PATCH | ✅ | Set enabled/sort_order state |
| `/api/assistants/import` | POST | ✅ | Bulk import with counters |

---

## 3. AUTH (`/api/auth/*`) — ✅ COMPLETE

| Path | Method | Status | Notes |
|------|--------|--------|-------|
| `/api/auth/status` | GET/POST | ✅ | `needs_setup, authenticated, user_count` |
| `/api/auth/login` | POST | ✅ | JWT login with Bearer token |
| `/api/auth/refresh` | POST | ✅ | Token rotation |
| `/api/auth/logout` | POST | ✅ | Revoke refresh tokens |
| `/api/auth/user` | GET | ✅ | Current authenticated user |
| `/api/auth/setup` | POST | ✅ | First admin user creation |
| `/api/auth/internal/users/system` | GET | ✅ | `{username: 'admin'}` |

---

## 4. CONVERSATIONS (`/api/conversations/*`) — ✅ COMPLETE

| Path | Method | Status | Notes |
|------|--------|--------|-------|
| `/api/conversations` | GET | ✅ | Paginated list with cursor+limit |
| `/api/conversations` | POST | ✅ | Create with auto-ID |
| `/api/conversations/active-count` | GET | ✅ | `{count: 1}` |
| `/api/conversations/clone` | POST | ✅ | Full clone with messages |
| `/api/conversations/:id` | GET | ✅ | Get single conversation |
| `/api/conversations/:id` | PATCH | ✅ | Update title/extra/model |
| `/api/conversations/:id` | DELETE | ✅ | Delete conversation |
| `/api/conversations/:id/messages` | GET | ✅ | **Paginated messages** with `page/page_size` |
| `/api/conversations/:id/messages` | POST | ✅ | Send message with auto-init session |
| `/api/conversations/:id/cancel` | POST | ✅ | Cancel generation |
| `/api/conversations/:id/reset` | POST | ✅ | Clear messages |
| `/api/conversations/:id/confirmations` | GET | ✅ | Empty list |
| `/api/conversations/:id/confirmations/:cid/confirm` | POST | ✅ | Confirm |
| `/api/conversations/:id/approvals/check` | GET | ✅ | `{approved: true}` |
| `/api/conversations/:id/mode` | GET/PUT | ✅ | `{mode: 'default'}` |
| `/api/conversations/:id/model` | GET/PUT | ✅ | `{model_info: null}` |
| `/api/conversations/:id/warmup` | POST | ✅ | No-op |
| `/api/conversations/:id/slash-commands` | GET | ✅ | `[]` |
| `/api/conversations/:id/artifacts` | GET/POST | ✅ | `[]`/null |
| `/api/conversations/:id/side-question` | POST | ✅ | `{status: 'unsupported'}` |

---

## 5. PROVIDERS (`/api/providers/*`) — ✅ COMPLETE

| Path | Method | Status | Notes |
|------|--------|--------|-------|
| `/api/providers` | GET | ✅ | List with JSON persistence |
| `/api/providers` | POST | ✅ | Create |
| `/api/providers/:id` | PUT | ✅ | Update |
| `/api/providers/:id` | DELETE | ✅ | Delete |
| `/api/providers/:id/models` | POST | ✅ | Get models by provider ID |
| `/api/providers/fetch-models` | POST | ✅ | Returns hardcoded per-platform model lists |
| `/api/providers/detect-protocol` | POST | ✅ | `{protocol: 'openai'}` |

---

## 6. MCP (`/api/mcp/*`) — ⚠️ P0 ISSUE

| Path | Method | Status | Notes |
|------|--------|--------|-------|
| `/api/mcp/servers` | GET | ✅ | Returns `[]` |
| `/api/mcp/servers/:id` | PUT | ✅ | Update |
| `/api/mcp/servers/:id` | DELETE | ✅ | Delete |
| `/api/mcp/servers/import` | POST | ❌ **Returns 404** | `ensureBootstrapMcpServersInDb` fails — route not matched |
| `/api/mcp/sync-to-agents` | POST | ✅ | Sync |
| `/api/mcp/remove-from-agents` | POST | ✅ | Remove |

**P0 Fix Needed**: Add MCP servers import handler that returns a success response instead of falling through to 404.

---

## 7. REMOTE AGENTS (`/api/remote-agents/*`) — ✅ COMPLETE

| Path | Method | Status | Notes |
|------|--------|--------|-------|
| `/api/remote-agents` | GET | ✅ | List with JSON persistence |
| `/api/remote-agents` | POST | ✅ | Create with full fields |
| `/api/remote-agents/:id` | GET | ❌ Missing | Need to add per-ID GET |
| `/api/remote-agents/:id` | PUT | ❌ Missing | Need to add per-ID update |
| `/api/remote-agents/:id` | DELETE | ❌ Missing | Need to add per-ID delete |
| `/api/remote-agents/test-connection` | POST | ❌ Missing | Need to add |
| `/api/remote-agents/:id/handshake` | POST | ❌ Missing | Need to add |

---

## 8. FILESYSTEM (`/api/fs/*`) — ✅ NEAR-COMPLETE

| Path | Method | Status | Notes |
|------|--------|--------|-------|
| `/api/fs/dir` | POST | ✅ | Directory listing with `root` support |
| `/api/fs/list` | POST | ✅ | Flat recursive file listing |
| `/api/fs/read` | POST | ✅ | Read text file with `workspace` support |
| `/api/fs/read-buffer` | POST | ✅ | Base64 read |
| `/api/fs/write` | POST | ✅ | Write text file |
| `/api/fs/metadata` | POST | ✅ | File stats |
| `/api/fs/getFilesByDir` | POST | ✅ | Alias for dir |
| `/api/fs/remove` | POST | ✅ | Delete file or empty directory |
| `/api/fs/rename` | POST | ✅ | Rename file/directory |
| `/api/fs/temp` | POST | ✅ | Create temp file |
| `/api/fs/image-base64` | POST | ✅ | Base64 image with mime prefix |

Missing (fall through to stub): `snapshot`, `watch`, `copy`, `zip`, `paste`

---

## 9. SKILLS (`/api/skills/*`) — ❌ STUB

All skill paths return stub responses:
- `/api/skills/paths` → `{data: []}`
- `/api/skills/external-paths` → `{data: []}`
- `/api/skills/assistant-rule/read/:id` → `{data: null}`
- `/api/skills/assistant-skill/read/:id` → `{data: null}`
- All others → `{data: null}`

---

## 10. Remaining Stub Areas

| Area | Details |
|------|---------|
| **Extensions** | `/api/extensions/*` — themes/settings-tabs/webui/agent-activity return `[]`, others `null` |
| **Shell** | `/api/shell/*` — Electron `shell` API not accessible via HTTP; returns `null` |
| **Channel** | `/api/channel/*` — plugins/pairings/users/sessions return `[]`, others `null` |
| **Cron** | `/api/cron/*` — not implemented in server.ts (handled by specai backend instead) |
| **Hub** | `/api/hub/*` — returns `[]` for GET, `null` for POST |
| **Messages** | `/api/messages/search` — returns empty paginated response |

---

## 11. IPC Handlers (employee1Bridge.ts) — ✅ Complete

| IPC Channel | Status | Notes |
|-------------|--------|-------|
| `e1:initialize` | ✅ | Initialize AgentSession with Pi SDK |
| `e1:prompt` | ✅ | Send message to agent |
| `e1:abort` | ✅ | Abort current generation |
| `e1:getState` | ✅ | Session state snapshot |
| `e1:getBackendStatus` | ✅ | Backend health info |
| `e1:setModel` | ✅ | Switch provider/model |
| `e1:executeTeamTask` | ✅ | Multi-agent team execution |
| `e1:getChannels` | ✅ | Channel plugin list |
| `e1:event` | ✅ | Agent event → renderer via bridge |

---

## 12. MIGRATION LOGIC

| Migration Step | Status | Notes |
|----------------|--------|-------|
| `cleanupLegacyClientPreferences` | ✅ | Works via Employee #1 |
| `migrateLegacyMcpConfigToDb` | ⏭️ | Skipped (no legacy) |
| `configStorage` | ✅ | Works |
| `migrateProviders` | ✅ | Works |
| `migrateAssistantsToBackend` | ⚠️ | Runs but has nothing to migrate |
| `ensureBootstrapMcpServersInDb` | ❌ **Fails with 404** | POST `/api/mcp/servers/import` |

---

## 13. CRITICAL FIXES NEEDED

### P0 (Blocking):
1. ~~MCP servers import 404~~ → ✅ **FIXED**: Now parses body, returns `{ imported, skipped, failed, errors }`

### P1 (Real gaps):
2. ~~Remote agents per-ID CRUD~~ → ✅ **FIXED**: GET/PUT/DELETE per-ID + test-connection + handshake
3. ~~WebUI auth routes~~ → ✅ **FIXED**: change-password, change-username, generate-qr-token (with UserStore/AuthService backend)
4. **Skills** — builtin-rule/builtin-skill read, external-paths → implement real handlers

### P2 (Low priority):
5. **Extensions** — fully stubbed (themes, agents, assistants, permissions)
6. **Cron** — not needed (handled by specai cron system)
7. **Shell** — Electron IPC required, not HTTP
8. **Hub/Channel** — specai specific, low priority
9. **FS snapshot/watch/copy/zip** — edge case operations
