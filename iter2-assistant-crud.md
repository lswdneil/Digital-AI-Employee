## Iteration 2: Employee #1 Server — Assistant CRUD Routes

Modify: `packages/desktop/src/process/services/employee1/server.ts`

Add 5 new API routes alongside the existing providers/conversations routes. Follow the exact same patterns as the provider CRUD from Iteration 1 (in-memory Map + JSON persistence + `{ success, data }` response wrapping).

### Data Types

```typescript
interface IAssistant {
  id: string;
  source: string;           // 'builtin' | 'custom' | 'store'
  name: string;
  name_i18n: Record<string, string>;
  description?: string;
  description_i18n: Record<string, string>;
  avatar?: string;
  enabled: boolean;
  sort_order: number;
  preset_agent_type: string;
  enabled_skills: string[];
  custom_skill_names: string[];
  disabled_builtin_skills: string[];
  context?: string;
  context_i18n: Record<string, string>;
  // Optional metadata set by the CRUD endpoints
  created_at?: string;
  updated_at?: string;
}
```

### Routes to Add

#### 1. GET /api/assistants — enhance existing stub
The existing route returns `{ success: true, data: [] }`. Change it to return real data from the in-memory Map (like GET /api/providers was enhanced).

#### 2. POST /api/assistants — Create Assistant
- Read body as JSON (`CreateAssistantRequest`)
- Auto-generate `id` if not provided (use existing `generateId()`)
- Set defaults: `source: 'custom'`, `enabled: true`, `sort_order: 0`, empty arrays for skills lists, empty objects for i18n
- Set `created_at` and `updated_at` to `new Date().toISOString()`
- Store in Map and persist
- Return `{ success: true, data: <assistant> }`

#### 3. PUT /api/assistants/:id — Update Assistant
- Extract `:id` from pathname via regex (`/^\/api\/assistants\/([a-f0-9-]+)$/`)
- Deep-merge partial update
- Update `updated_at`
- Persist and return
- 404 if not found

#### 4. DELETE /api/assistants/:id — Delete Assistant
- Remove from Map, persist
- Return `{ success: true, data: null }`
- 404 if not found

#### 5. PATCH /api/assistants/:id/state — Set State
- Match: `req.method === 'PATCH' && /^\/api\/assistants\/([a-f0-9-]+)\/state$/.test(pathname)`
- Extract `:id`, read body with optional `enabled` and `sort_order` fields (from `SetAssistantStateRequest`)
- Update only those fields on the existing assistant
- Persist and return updated assistant
- 404 if not found

#### 6. POST /api/assistants/import — Bulk Import
- Read body as `{ assistants: CreateAssistantRequest[] }`
- For each assistant, create with generated IDs
- Return `{ success: true, data: { imported: N, skipped: 0, failed: 0, errors: [] } }`

### Persistence
Use `employee1-assistants.json` file (same pattern as `employee1-providers.json`):
- Add `const ASSISTANTS_FILE = 'employee1-assistants.json'`
- Add `const assistants = new Map<string, IAssistant>()`
- Add `saveAssistants()` and `loadAssistants()` helpers
- Call `loadAssistants()` at startup alongside `loadProviders()`

### Verification
```
bunx tsc --noEmit
```
Must pass with zero errors.

### Files to modify
1. MODIFY `packages/desktop/src/process/services/employee1/server.ts`
