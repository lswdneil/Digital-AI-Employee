## Iteration 1: Employee #1 Server — Provider CRUD Routes

Modify: `packages/desktop/src/process/services/employee1/server.ts`

Add 4 new API routes to the existing Employee #1 HTTP server. All routes sit alongside the existing 14 routes. Follow the existing patterns exactly.

### Data Types (from the codebase)

```typescript
interface IProvider {
  id: string;
  platform: string;
  name: string;
  base_url: string;
  api_key: string;
  models: string[];
  capabilities?: string[];
  context_limit?: number;
  model_protocols?: Record<string, string>;
  model_enabled?: Record<string, boolean>;
  model_health?: Record<string, 'healthy' | 'unhealthy' | 'unknown'>;
  bedrock_config?: { auth_method: 'accessKey' | 'profile'; region: string; ... };
  is_full_url?: boolean;
  enabled?: boolean;
}
```

### Routes to Add

#### 1. POST /api/providers — Create Provider

- Read body as JSON (`CreateProviderRequest`)
- Auto-generate `id` if not provided: `'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => { const r = (Math.random() * 16) | 0; return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16); })`
- Store in an in-memory Map<string, IProvider> (like the existing `conversations` map)
- Also persist to a JSON file at `{dataPath}/employee1-providers.json` (use `getDataPath()` from `@process/utils/utils`)
- Return the created provider wrapped in `{ success: true, data: <IProvider> }`

#### 2. PUT /api/providers/:id — Update Provider

- Extract `:id` from pathname via regex
- Read body as partial `UpdateProviderRequest`
- Deep-merge the partial update into existing provider (Object.assign or spread)
- Persist to JSON file
- Return `{ success: true, data: <updated IProvider> }`
- 404 if id not found

#### 3. DELETE /api/providers/:id — Delete Provider

- Extract `:id` from pathname
- Remove from Map and persist
- Return `{ success: true, data: null }`
- 404 if not found (return `{ success: false, error: 'Not found' }`)

#### 4. GET /api/providers — Enhance existing stub

The existing `GET /api/providers` returns an empty array. Change it to return the in-memory providers:
- Return `{ success: true, data: Array.from(providersMap.values()) }`
- The `ipcBridge` unwraps the `data` field (see `httpRequest` in `httpBridge.ts`)

### Load on startup

When `startEmployee1Server()` is called, try to load existing providers from `{dataPath}/employee1-providers.json`:
```typescript
const { getDataPath } = require('@process/utils/utils');
// Actually - use dynamic import since server.ts doesn't import it
// Or just use a try-catch with fs.readFileSync
```

Since the server is in `packages/desktop/src/process/services/employee1/server.ts`, it can use `import { getDataPath } from '@process/utils/utils'` (the path alias `@process` is configured in tsconfig.json).

### Persistence helper pattern

Match the existing in-memory Map pattern used for `conversations`:
```typescript
const providers = new Map<string, IProvider>();
const PROVIDERS_FILE = 'employee1-providers.json';

function saveProviders(): void {
  try {
    const { getDataPath } = await import('@process/utils/utils');
    const filePath = path.join(getDataPath(), PROVIDERS_FILE);
    fs.writeFileSync(filePath, JSON.stringify(Array.from(providers.values()), null, 2), 'utf-8');
  } catch (e) {
    console.error('[Employee1Server] Failed to save providers:', e);
  }
}

function loadProviders(): void {
  try {
    const { getDataPath } = await import('@process/utils/utils');
    const filePath = path.join(getDataPath(), PROVIDERS_FILE);
    if (fs.existsSync(filePath)) {
      const data = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
      for (const p of data) providers.set(p.id, p);
    }
  } catch (e) {
    console.error('[Employee1Server] Failed to load providers:', e);
  }
}
```

### Verification
After changes, run from project root:
```
bunx tsc --noEmit
```
Must pass with zero errors.

### Files to modify
1. MODIFY `packages/desktop/src/process/services/employee1/server.ts`
