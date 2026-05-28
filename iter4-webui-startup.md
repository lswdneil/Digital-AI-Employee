## Iteration 4: Employee #1 Server — WebUI Startup Routes

Modify: `packages/desktop/src/process/services/employee1/server.ts`

Add 3 routes + enhance 1 existing route to support WebUI startup flow. Follow established patterns.

### WebUI Startup Flow (from webuiBridge.ts)

```
Settings → Enable WebUI →
  GET /api/auth/status (check needs_setup)
  if needs_setup:
    POST /api/webui/reset-password → returns new_password
  GET /api/auth/internal/users/system → returns username
  → startDesktopWebUI()
```

### Routes

#### 1. ENHANCE: GET /api/auth/status — Add needs_setup flag

The existing stub returns `{ success: true, data: { authenticated: false } }`.  
Enhance to include `needs_setup`:

```json
{ "success": true, "data": { "authenticated": false, "needs_setup": true } }
```

Also support reading the response body at both `data.needs_setup` and top-level `needs_setup` (the bridge checks both paths with fallback).

#### 2. POST /api/webui/reset-password — Generate Initial Password

- Route: `POST /api/webui/reset-password`
- Generate a random 16-char password: use `Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 10)` for simplicity
- Store in memory variable `let _webuiPassword = ''`
- Return `{ success: true, data: { new_password: '<the password>' } }`

Also support the flat `{ new_password: '...' }` format (the bridge tries both `data.new_password` and `new_password`).

#### 3. GET /api/auth/internal/users/system — Get Admin Username

- Route: `GET /api/auth/internal/users/system`
- Return `{ success: true, data: { username: 'admin' } }`

#### 4. POST /api/auth/login — Login (WebUI Browser Mode)

- Route: `POST /api/auth/login`
- Accept body: `{ username: string, password: string }`
- For now, accept any non-empty username and password (stub)
- Return:
```json
{ "success": true, "data": { "token": "employee1-session-token", "username": "admin" } }
```

### Verification
```
bunx tsc --noEmit
```
Must pass with zero new errors.

### Files to modify
1. MODIFY `packages/desktop/src/process/services/employee1/server.ts`
