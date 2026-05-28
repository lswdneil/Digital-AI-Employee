## Iteration 5: Employee #1 Server — Provider Advanced + Conversation Enhancement

Modify: `packages/desktop/src/process/services/employee1/server.ts`

Add 10 new routes. Follow all existing patterns (in-memory Map + JSON persistence + `{ success, data }` wrapping).

### Routes

#### Provider Advanced (2 routes)

**1. POST /api/providers/fetch-models — Fetch Models from API**
- Route: `POST /api/providers/fetch-models`
- Takes body: `{ platform: string; base_url?: string; api_key: string }`
- Stub: return a list of common models based on the platform
- Return: `{ success: true, data: { models: [...], fixed_base_url?: undefined } }`
- For known platforms, return known model IDs:
  - `openai`: gpt-4o, gpt-4o-mini, gpt-4-turbo, gpt-3.5-turbo
  - `anthropic`: claude-sonnet-4-20250514, claude-3-5-sonnet-latest, claude-3-opus-latest, claude-3-haiku-latest
  - `deepseek`: deepseek-chat, deepseek-reasoner
  - `gemini`/`google`: gemini-2.0-flash, gemini-2.5-pro, gemini-1.5-pro
  - default: return 4 generic model placeholders

**2. POST /api/providers/detect-protocol — Detect API Protocol**
- Route: `POST /api/providers/detect-protocol`
- Takes body: `{ base_url: string }`
- Stub: Return `{ success: true, data: { protocol: 'openai', fixed_base_url: '' } }`

#### Conversation Enhancement (8 routes)

The existing conversations are stored in a `Map<string, ConversationStub>`. The ConversationStub interface is:
```
interface ConversationStub {
  id: string;
  title: string;
  type: string;
  created_at: string;
  messages: Array<{ role: string; content: string; created_at: string }>;
}
```

**3. PATCH /api/conversations/:id — Update Conversation**
- Route: `PATCH /api/conversations/:id`
- Takes partial body (title, name, extra fields)
- Deep-merge into existing conversation
- 404 if not found
- Return `{ success: true, data: <updated conv> }`

**4. DELETE /api/conversations/:id — Delete Conversation**
- Route: `DELETE /api/conversations/:id`
- Remove from Map
- 404 if not found
- Return `{ success: true, data: null }`

**5. POST /api/conversations/:id/reset — Reset Conversation**
- Route: `POST /api/conversations/:id/reset`
- Clear messages array
- 404 if not found
- Return `{ success: true, data: <updated conv> }`

**6. POST /api/conversations/:id/cancel — Cancel**
- Route: `POST /api/conversations/:id/cancel`
- Stub: just return success
- Return `{ success: true, data: null }`

**7. POST /api/conversations/clone — Clone Conversation**
- Route: `POST /api/conversations/clone`
- Takes body: `{ conversation: { id, title, type, messages, ... } }`
- Create a new conversation with same title and messages but new id
- Return `{ success: true, data: <new conv> }`

**8. GET /api/conversations/:id/confirmations — List Confirmations**
- Route: `GET /api/conversations/:id/confirmations`
- 404 if conversation not found
- Return `{ success: true, data: [] }` (empty confirmations list)

**9. POST /api/conversations/:id/confirmations/:call_id/confirm — Confirm**
- Route: `POST /api/conversations/:id/confirmations/:call_id/confirm`
- Match: `/^\/api\/conversations\/([a-f0-9-]+)\/confirmations\/([^\/]+)\/confirm$/`
- Stub: return `{ success: true, data: null }`

**10. GET /api/conversations/:id/approvals/check — Approval Check**
- Route: `GET /api/conversations/:id/approvals/check`
- Query params: `action`, `command_type`
- Return `{ success: true, data: { approved: true } }` (auto-approve all)

### NOTE: Route Ordering

The `PATCH /api/conversations/:id` and `DELETE /api/conversations/:id` routes must come BEFORE the existing `GET /api/conversations/:id` route to avoid pathname conflicts. Insert them right after the POST /api/conversations block and before the existing GET /api/conversations/:id block.

Similarly, the `/api/conversations/clone` route must come BEFORE any `:id` matching routes.

### Verification
```
bunx tsc --noEmit
```
Must pass with zero new errors.

### Files to modify
1. MODIFY `packages/desktop/src/process/services/employee1/server.ts`
