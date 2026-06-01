# Plan: Refactor Employee #1 Session Memory to Match Pi Project

**Date**: 2026-06-01
**Status**: Draft
**Origin**: Direct comparison between Employee #1 implementation and pi-project SessionManager

---

## 1. Problem

Employee #1 currently maintains its own session metadata management alongside Pi SDK's `SessionManager`, creating a **dual-persistence** problem:

```
Pi SDK SessionManager (JSONL)          Employee1 .meta.json
├── {sessionId}.jsonl                    ├── {sessionId}.meta.json
│   ├── session header (cwd, id)              ├── id
│   ├── messages (auto-appended)              ├── name
│   └── compaction entries                    ├── model info
│                                             ├── createdAt
│                                             └── messageCount
```

This dual approach causes:
- **Desync**: `.meta.json` can get out of sync with `.jsonl` (messageCount drifts, model info stale)
- **No session list API**: Frontend can't list/resume sessions because Employee1 doesn't expose `SessionManager.list()`
- **No session management UI**: Users can't see past sessions, navigate between them, or delete them
- **Meta.json saved every prompt**: The `saveSession()` finally block runs after EVERY prompt, even when nothing changed
- **`_savedSessionsCount` never re-scans**: Hardcoded `P2` bug

## 2. Solution

Replace Employee1's separate `.meta.json` with Pi SDK's `SessionManager` as the **single source of truth**, and expose its full capabilities (list, open, continueRecent, delete) through the Employee1 REST API and frontend.

## 3. Architecture

```
                    ┌──────────────────────┐
                    │   Frontend UI         │
                    │  (SessionListPanel,   │
                    │   SessionSelector)    │
                    └──────────┬───────────┘
                               │ IPC / REST
                    ┌──────────▼───────────┐
                    │  Employee1 Server     │
                    │  /api/sessions/*      │
                    └──────────┬───────────┘
                               │
                    ┌──────────▼───────────┐
                    │  Employee1AgentService│
                    │  wraps SessionManager │
                    └──────────┬───────────┘
                               │
                    ┌──────────▼───────────┐
                    │  Pi SDK SessionManager│
                    │  (single source of    │
                    │   truth)              │
                    │  ~/.pi/agent/sessions/│
                    │  └── <encoded-cwd>/   │
                    │      └── *.jsonl      │
                    └──────────────────────┘
```

## 4. Implementation Units

### U1. Eliminate `.meta.json`, Use SessionManager Metadata

**Goal**: Remove all `saveSession()`, `loadSession()`, `deleteSession()` and associated `.meta.json` file I/O. Replace with SessionManager's built-in `session_info` entries and `getSessionName()`.

**Files**:
- `packages/desktop/src/process/services/employee1/agent-service.ts` — major refactor

**Changes**:
1. Delete `saveSession()` method and all calls (the finally block in `prompt()`)
2. Delete `loadSession()` method (move to U2 as API endpoint)
3. Delete `deleteSession()` method (move to U3 as API endpoint)
4. Delete `getSessionDir()`, `getDefaultSessionDir()`, `_savedSessionsCount`
5. Replace `getState().sessionName` with `this.sessionManager?.getSessionName()`
6. Replace `getState().memoryUsageBytes` with null (Pi SDK doesn't expose this directly)
7. Remove `getSessionMeta()` and `listSessions()` internal methods (will be replaced by API)
8. Track `sessionManager` reference: add `private sessionManager: SessionManager | null = null` field, set it after `createAgentSession()` returns

**Patterns**: Pi SDK's `SessionManager` already provides `getSessionName()`, `appendSessionInfo(name)` — use these instead of file I/O.

**Test scenarios**:
- Session metadata (name, messageCount) is available via SessionManager after prompt
- No `.meta.json` files created after migration
- getState().sessionName returns the correct name from session_info entries

**Verification**: Run existing tests; verify no `.meta.json` files in data dir.

---

### U2. Add Session Listing API

**Goal**: Expose `GET /api/sessions` that returns all sessions via `SessionManager.listAll()`, supporting pagination and search.

**Files**:
- NEW: `packages/desktop/src/process/services/employee1/routes/sessions.ts`
- Modify: `packages/desktop/src/process/services/employee1/server.ts`
- Modify: `packages/desktop/src/process/services/employee1/routes/registry.ts` (add `sessionDir` to RouteCtx)

**API Design**:
```
GET /api/sessions?page=1&limit=20&search=keyword
→ {
    success: true,
    data: [
      {
        id: "abc123",
        name: "Debug auth bug",        // from getSessionName()
        cwd: "/home/user/project",     // from header.cwd
        created: "2026-06-01T...",     // header timestamp
        modified: "2026-06-01T...",    // last activity time
        messageCount: 42,              // count of message entries
        firstMessage: "How do I fix..." // first user message text
      }
    ],
    total: 150
  }
```

**Implementation**:
1. Create `routes/sessions.ts` with `registerHandler()`
2. Use `SessionManager.listAll(sessionDir)` which returns `SessionInfo[]`
3. Add pagination support (slice after fetch)
4. Add search support (filter by name/firstMessage text match)
5. Add `sessionDir` and `listSessions` to `RouteCtx` in `registry.ts`
6. Initialize `sessionDir` from `getDataPath()` in `server.ts`

**Patterns**: Follow existing route pattern (e.g., `routes/providers.ts`).

**Test scenarios**:
- `GET /api/sessions` returns 200 with sessions array
- Each session has id, name, cwd, created, modified, messageCount
- Pagination works (page/limit params)
- Search filters by name substring match
- Empty list returns `{ data: [], total: 0 }`

---

### U3. Add Session CRUD API

**Goal**: Expose endpoints to get, delete, resume, and rename sessions.

**API Design**:
```
GET  /api/sessions/:id        → SessionInfo (or 404)
DELETE /api/sessions/:id      → deletes the .jsonl file
POST /api/sessions/:id/resume → creates agent session from that file, returns session info
PUT  /api/sessions/:id/name   → appendSessionInfo(newName)
```

**Files**:
- `packages/desktop/src/process/services/employee1/routes/sessions.ts` — extend

**Implementation**:
1. `GET /api/sessions/:id` — scan session files for matching ID, return SessionInfo or 404
2. `DELETE /api/sessions/:id` — delete the `.jsonl` file from disk
3. `POST /api/sessions/:id/resume` — call `SessionManager.open(filePath)`, build session context, return info
4. `PUT /api/sessions/:id/name` — call `sessionManager.appendSessionInfo(name)` and persist

**Test scenarios**:
- `GET /api/sessions/:id` returns 200 for existing session, 404 for missing
- `DELETE /api/sessions/:id` removes file from disk, subsequent GET returns 404
- `POST /api/sessions/:id/resume` returns session state with messages

---

### U4. Wire Session Resume into Conversation Flow

**Goal**: When opening a conversation page with an existing session ID, auto-resume the session instead of creating new.

**Files**:
- `packages/desktop/src/process/services/employee1/agent-service.ts` — modify `initialize()`
- `packages/desktop/src/process/services/employee1/routes/conversations.ts` — modify POST handler

**Changes**:
1. In `initialize()`, accept `sessionId` option:
   - If `sessionId` provided, find the `.jsonl` file and call `SessionManager.open(filePath)`
   - If `restoreLastSession` (current behavior), keep `SessionManager.continueRecent()`
   - Otherwise create new via `SessionManager.create()`

2. In `conversations.ts` POST /api/conversations handler:
   - Accept optional `session_id` in request body
   - Pass it to `agentService.initialize()` when creating session

3. Add `restoreSession(sessionId)` method that loads session from file and builds context

**Test scenarios**:
- Initialize with sessionId opens correct JSONL file
- Initialize without sessionId creates new session
- Session messages are loaded correctly from file

---

### U5. Add Session Management UI (Frontend)

**Goal**: Create a session list panel in the conversation page sidebar, showing past sessions with search, navigation, and delete capabilities.

**Files**:
- NEW: `packages/desktop/src/renderer/pages/conversation/components/SessionList.tsx`
- NEW: `packages/desktop/src/renderer/pages/conversation/hooks/useSessionList.ts`
- Modify: `packages/desktop/src/renderer/pages/conversation/components/ChatConversation.tsx` — integrate sidebar

**Components**:
1. `SessionList.tsx` — renders list of session cards with:
   - Session title (from session name or first message)
   - Model info icon
   - Message count
   - Last modified time (relative: "2h ago")
   - Click to navigate to conversation
   - Delete button with confirmation

2. `useSessionList.ts` — hook that:
   - Fetches `GET /api/sessions` with pagination
   - Provides `deleteSession(id)`, `renameSession(id, name)` actions
   - Provides infinite scroll / load more
   - SWR caching with revalidateOnFocus

**Integration**:
- Add collapsible "Past Sessions" section to the conversation sidebar
- Show session list below the current conversation
- When clicking a session, navigate to `/conversation/{sessionId}`

**Test scenarios** (unit via vitest):
- Session list renders correctly with mock data
- Delete button triggers confirmation and removes session
- Search filters list in real-time
- Click navigates to correct conversation URL

---

### U6. Remove Legacy Dual-Persistence Code

**Goal**: Clean up all remaining aioncore-era persistence code that was left behind.

**Files**:
- `packages/desktop/src/process/services/employee1/agent-service.ts` — final cleanup
- `packages/desktop/src/process/services/employee1/server.ts` — remove conversation persistence (handled by SessionManager)

**Changes**:
1. Remove `saveConversations()` from `server.ts` — conversations are now SessionManager-managed
2. Remove `employee1-conversations.json` file handling
3. Remove `CONVERSATIONS_FILE` constant
4. Remove `saveConversations` from `RouteCtx`
5. Simplify `conversations.ts` — conversations are read from SessionManager, not from in-memory Map

---

## 5. Dependencies

```
U1 ──→ U2 ──→ U3 ──→ U4 ──→ U5
  │                    │
  └──→ U6 (can run     └── depends on U3 for resume API
       after U1)
```

U1 and U6 can be done together. U2-3 can be done after U1. U4 requires U3. U5 requires U2-3.

## 6. Risks

| Risk | Likelihood | Impact | Mitigation |
|------|-----------|--------|------------|
| SessionManager.listAll lists sessions across ALL project dirs, not just current | Medium | Low | Filter by cwd in the frontend or add cwd query param |
| Breaking existing conversation create/send flow | Low | High | Keep backward compatibility: new sessions still work without sessionId |
| Session file format changes in Pi SDK upgrade | Low | Medium | Unit tests validate JSONL format; integration tests validate full pipeline |
| Large number of session files impacts performance | Low | Medium | Add pagination; SessionManager.listAll uses concurrency-limited loading |

## 7. Deferred

- **Session forking/branching UI**: Pi's SessionManager supports branching, but the UI for visualizing/selecting branches is complex. Defer to follow-up.
- **Compaction UI**: Pi SDK auto-compacts at 30 messages, but there's no visual indicator or manual trigger. Defer.
- **Session export/import**: Pi SDK has export-html. Defer.
- **Cross-project session view**: SessionManager.listAll() shows all projects. Defer UI for cross-project filtering.
