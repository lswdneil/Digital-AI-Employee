# First-Run Setup Wizard — Technical Plan

**Version**: 1.0  
**Last Updated**: 2026-06-12  
**Status**: Proposed  
**Related PRD Section**: Section 9 (new) — First-Run Experience

---

## 1. Overview

### 1.1 Problem

New users who install 1号员工 for the first time are dropped directly into the `/guid` page (main chat interface) after login, with no guidance on:

- Configuring AI Provider (API Key + Base URL)
- Selecting a default assistant/agent
- Setting language and theme preferences
- Understanding 1号员工's core capabilities

This results in:
- High initial confusion ("what do I do now?")
- Users closing the app before completing setup
- Support burden ("how do I add my API key?")

### 1.2 Solution

A **First-Run Setup Wizard** — a multi-step guided onboarding flow that automatically launches after first login and guides the user through essential configuration. The wizard is:

- **Mandatory on first run** — cannot be dismissed without completing core steps
- **Resumable** — progress is saved per-step, survive refresh/navigation
- **Re-openable from settings** — accessible later via Settings → System → Setup Wizard
- **Step-based** — each step collects one category of configuration

### 1.3 Design Reference

DeepSeek-GUI's `InitialSetupDialog` (see analysis in `docs/refer/deepseek-gui-initial-setup-analysis.md`) provides the primary reference:

| Feature | DeepSeek-GUI | 1号员工 (proposed) |
|---------|-------------|-------------------|
| Trigger | API Key empty check on boot | `onboardingCompleted` flag check after auth |
| Mode | Modal overlay | Dedicated route `/setup` + redirect |
| Persistence | IPC → JSON file | `configService.set()` → backend API |
| Theme preview | Live applyTheme() | Same pattern |
| Language switching | Live applyI18n() | Same pattern, 8 languages |
| Steps | Single form (all fields) | Multi-step wizard (4 steps) |

---

## 2. User Flow

```
┌─────────────────────────────────────────────────────────────────┐
│                        User Flow                                 │
│                                                                   │
│  App Launch                                                       │
│     │                                                              │
│     ▼                                                              │
│  AuthContext.boot()                                                │
│     │                                                              │
│     ├── Desktop Runtime? ──▶ auto-auth succeeds                   │
│     │                          │                                    │
│     │                          ▼                                    │
│     │                    Check `onboardingCompleted`                │
│     │                          │                                    │
│     │                          ├── false ──▶ Redirect to /setup    │
│     │                          │                │                    │
│     │                          │                ▼                    │
│     │                          │      ┌──────────────────────┐      │
│     │                          │      │ Step 1: Welcome      │      │
│     │                          │      │ - Brand intro        │      │
│     │                          │      │ - Overview video/gif │      │
│     │                          │      │ - "Get Started" btn  │      │
│     │                          │      └────────┬─────────────┘      │
│     │                          │               ▼                    │
│     │                          │      ┌──────────────────────┐      │
│     │                          │      │ Step 2: AI Provider  │      │
│     │                          │      │ - Base URL input     │      │
│     │                          │      │ - API Key input      │      │
│     │                          │      │ - "Test Connection"  │      │
│     │                          │      │ - Provider auto-detect│     │
│     │                          │      │ - Model fetch        │      │
│     │                          │      │ - Auto-select model  │      │
│     │                          │      └────────┬─────────────┘      │
│     │                          │               ▼                    │
│     │                          │      ┌──────────────────────┐      │
│     │                          │      │ Step 3: Preferences  │      │
│     │                          │      │ - Language (8 opts)  │      │
│     │                          │      │ - Theme (light/dark/ │      │
│     │                          │      │          system)     │      │
│     │                          │      │ - Default assistant  │      │
│     │                          │      └────────┬─────────────┘      │
│     │                          │               ▼                    │
│     │                          │      ┌──────────────────────┐      │
│     │                          │      │ Step 4: Tour         │      │
│     │                          │      │ - Feature highlights │      │
│     │                          │      │ - Quick tips cards   │      │
│     │                          │      │ - "Start Using" btn  │      │
│     │                          │      └────────┬─────────────┘      │
│     │                          │               │                    │
│     │                          │      ┌────────▼────────────┐       │
│     │                          │      │ Save & Complete     │       │
│     │                          │      │ configService.set(  │       │
│     │                          │      │   onboardingCompleted, true)│
│     │                          │      │ Navigate → /guid    │       │
│     │                          │      └─────────────────────┘       │
│     │                          │                                    │
│     │                          └── true ──▶ Navigate to /guid      │
│     │                                                              │
│     └── Web Runtime? ──▶ Login page → Auth → Check → /setup or /guid
└─────────────────────────────────────────────────────────────────────┘
```

---

## 3. State Management

### 3.1 Configuration Keys (New)

Add to configService's key registry:

```typescript
// ConfigKeyMap additions
{
  onboardingCompleted: boolean      // default: false
  onboardingStep: number            // 0-4, for resume support (default: 0)
  setupProviderUrl: string          // temporary, used during setup
  setupProviderKey: string          // temporary, used during setup
}
```

### 3.2 Setup State (React State)

```typescript
interface SetupWizardState {
  currentStep: 0 | 1 | 2 | 3 | 4       // 0=welcome, 1=provider, 2=preferences, 3=tour, 4=complete
  provider: {
    baseUrl: string
    apiKey: string
    detectedProvider: string | null
    availableModels: ModelInfo[]
    selectedModel: string
    connectionTested: boolean
    connectionOk: boolean | null
  }
  preferences: {
    locale: string
    theme: 'light' | 'dark' | 'system'
    defaultAssistant: string
  }
  isSubmitting: boolean
  error: string | null
}
```

### 3.3 Resume/Skip Logic

- `onboardingStep` persists after each step via `configService.set()`
- If user closes tab/browser mid-setup, next login resumes at the saved step
- Steps 1-3 auto-save on "Next", Step 4 triggers final save + redirect

---

## 4. Component Tree

```
SetupWizard (page wrapper)
├── SetupWizardLayout (shared shell)
│   ├── StepIndicator (progress bar: 4 dots + labels)
│   ├── StepContent (slot for active step)
│   │   ├── WelcomeStep
│   │   │   ├── BrandLogo + AppTitle
│   │   │   ├── FeatureIntroCards (3 cards: Chat, Team, Office)
│   │   │   └── PrimaryButton ("开始设置 / Get Started")
│   │   │
│   │   ├── ProviderStep
│   │   │   ├── SectionTitle ("AI Provider 配置")
│   │   │   ├── BaseUrlInput (text field, placeholder: https://api.openai.com)
│   │   │   ├── ApiKeyInput (password field + show/hide toggle)
│   │   │   ├── ProviderAutoDetectBadge (auto-detected provider name)
│   │   │   ├── TestConnectionButton
│   │   │   │   └── ConnectionStatusIndicator (loading/spinner/checkmark/cross)
│   │   │   ├── ModelSelector (dropdown, populated after connection test)
│   │   │   └── NavigationButtons (Back / Next)
│   │   │
│   │   ├── PreferencesStep
│   │   │   ├── SectionTitle ("偏好设置 / Preferences")
│   │   │   ├── LanguageSelector (8-option grid/radio)
│   │   │   ├── ThemeSelector (3-option: 跟随系统/浅色/深色)
│   │   │   ├── DefaultAssistantSelector (dropdown, from GET /api/assistants)
│   │   │   └── NavigationButtons (Back / Next)
│   │   │
│   │   └── TourStep
│   │       ├── SectionTitle ("欢迎使用 1号员工!")
│   │       ├── FeatureCards (4 cards: 对话/团队/定时任务/设置)
│   │       │   ├── Icon + Title + Description
│   │       │   └── Link to relevant docs
│   │       ├── TipBanner ("提示: 你可以随时在设置中修改所有配置")
│   │       └── PrimaryButton ("开始使用 / Start Using")
│   │
│   └── Footer
│       ├── SkipLink (only on steps 2-4, "跳过设置 / Skip Setup")
│       └── PoweredBy
```

---

## 5. Data Flow

### 5.1 Read Flow (on mount)

```
SetupWizard mounts
  → AuthContext confirms authenticated
  → configService.get('onboardingStep')  // resume support
      ├── 0 → start from WelcomeStep
      ├── 1 → start from ProviderStep
      ├── 2 → start from PreferencesStep
      ├── 3 → start from TourStep
      └── 4 → redirect to /guid
  → If provider step: fetch configService.get('setupProviderUrl|Key') for prefill
  → If preferences step: fetch current locale/theme from configService
```

### 5.2 Write Flow (on step complete)

```
User clicks "Next" on ProviderStep
  → validate: baseUrl not empty, apiKey not empty
  → (optional) POST /api/providers/detect { baseUrl } for auto-detect
  → (optional) POST /api/providers/fetch-models { baseUrl, apiKey } for model list
  → configService.set('setupProviderUrl', baseUrl)
  → configService.set('setupProviderKey', apiKey)
  → configService.set('onboardingStep', 2)
  → advance to next step
```

### 5.3 Complete Flow (on finish)

```
User clicks "Start Using" on TourStep
  → configService.set('providerBaseUrl', state.provider.baseUrl)
  → configService.set('providerApiKey', state.provider.apiKey)  // AES encrypted
  → configService.set('locale', state.preferences.locale)
  → configService.set('theme', state.preferences.theme)
  → configService.set('defaultAssistant', state.preferences.defaultAssistant)
  → configService.set('onboardingCompleted', true)
  → configService.set('onboardingStep', 4)
  → navigate('/guid')
```

---

## 6. Route & Auth Integration

### 6.1 New Route

**File**: `Router.tsx`

```typescript
// Add inside ProtectedLayout:
<Route path='/setup' element={withRouteFallback(SetupWizard)} />
```

### 6.2 Guard Logic

**File**: `Router.tsx` → `ProtectedLayout`

```typescript
// After authentication check, add onboarding redirect:
if (status === 'authenticated') {
  // Check if onboarding is pending (only for desktop auto-auth or after login)
  const isOnboarded = getConfig('onboardingCompleted')
  if (!isOnboarded && location.pathname !== '/setup') {
    return <Navigate to='/setup' replace />
  }
}
```

> ⚠️ **Important**: Must use synchronous or eagerly cached config read here to avoid flash-of-wrong-page. The configService initializes in `main.tsx` before Router mounts, so `configService.get('onboardingCompleted')` should return a value synchronously after init.

### 6.3 Guard Logic — Detailed Implementation

```typescript
// In ProtectedLayout, AFTER AuthContext confirms authenticated:
const [pendingSetup, setPendingSetup] = useState<boolean | null>(null)

useEffect(() => {
  if (status !== 'authenticated') {
    setPendingSetup(null)
    return
  }
  // Check both configService cache and (for safety) nudge a refresh
  const cached = configService.get('onboardingCompleted')
  if (cached === true) {
    setPendingSetup(false)
    return
  }
  // If cache says undefined/false, trigger a fresh fetch to be sure
  configService.initialize()
    .then(() => {
      const fresh = configService.get('onboardingCompleted')
      setPendingSetup(fresh !== true)  // null/undefined/false → show setup
    })
    .catch(() => {
      setPendingSetup(false)  // On fetch error, allow access
    })
}, [status])

// In render:
if (status === 'checking') return <AppLoader />
if (status !== 'authenticated') return <Navigate to='/login' replace />
if (pendingSetup === null) return <AppLoader />  // Wait for config check
if (pendingSetup && location.pathname !== '/setup') {
  return <Navigate to='/setup' replace />
}
```

### 6.3 Desktop Auto-Auth Flow

In Electron desktop mode, `AuthContext` auto-authenticates (`isDesktopRuntime`). The onboarding check fires immediately after `ready=true`:

```
desktop app starts
  → AuthContext sets status='authenticated', ready=true immediately
  → ProtectedLayout sees authenticated → checks onboardingCompleted
  → If false → redirects to /setup
  → If true → renders normally
```

### 6.4 WebUI Flow

In browser/WebUI mode:

```
browser opens
  → AuthContext checks JWT token
  → If no token → redirect to /login
  → User logs in → AuthContext sets status='authenticated'
  → ProtectedLayout checks onboardingCompleted
  → If false → redirects to /setup
  → If true → renders normally
```

---

## 7. Persistence Layer

### 7.1 Backend API Changes

A new `/api/settings/onboarding` endpoint (or reuse existing `/api/settings/client`):

| Method | Path | Body | Purpose |
|--------|------|------|---------|
| GET | `/api/settings/client` | — | Returns all client settings including `onboardingCompleted` |
| PUT | `/api/settings/client` | `{ onboardingCompleted: true, onboardingStep: 4 }` | Marks onboarding complete |
| PUT | `/api/settings/client` | `{ onboardingStep: 1 }` | Saves progress mid-wizard |

### 7.2 Config Keys to Add

```typescript
// In configKeys.ts
export const CONFIG_KEYS = {
  // ... existing keys ...
  onboardingCompleted: { type: 'boolean', default: false, persist: true },
  onboardingStep: { type: 'number', default: 0, persist: true },
} as const
```

### 7.3 Provider Credentials

Provider API Key should be persisted through the existing provider system (`POST /api/providers`), not stored in onboarding config. The wizard should call the provider CRUD API to save credentials.

---

## 8. File Change Summary

### 8.1 New Files

| File | Purpose | Est. Lines |
|------|---------|------------|
| `src/renderer/pages/setup/index.tsx` | SetupWizard page — step container | 80 |
| `src/renderer/pages/setup/SetupWizardLayout.tsx` | Shared shell (progress bar, footer) | 60 |
| `src/renderer/pages/setup/WelcomeStep.tsx` | Step 1: Welcome + brand intro | 80 |
| `src/renderer/pages/setup/ProviderStep.tsx` | Step 2: AI Provider config | 150 |
| `src/renderer/pages/setup/PreferencesStep.tsx` | Step 3: Language/Theme/Assistant | 120 |
| `src/renderer/pages/setup/TourStep.tsx` | Step 4: Feature tour + complete | 100 |
| `src/renderer/pages/setup/hooks/useSetupWizard.ts` | Step state management + persist | 100 |
| `src/renderer/pages/setup/setup.css` | Component-specific styles | 80 |

**Total new: ~770 lines**

### 8.2 Modified Files

| File | Change | Est. Lines |
|------|--------|------------|
| `Router.tsx` | Add `/setup` route + onboarding guard in ProtectedLayout | +30 |
| `configKeys.ts` (or equivalent) | Add `onboardingCompleted`, `onboardingStep` keys | +5 |
| i18n locales (8 files) | Add setup wizard translation strings (~30 keys each) | +240 |

**Total modified: ~275 lines**

### 8.3 No Changes Required

- `AuthContext.tsx` — No changes needed; auto-auth already works
- `main.tsx` — No changes; configService.initialize() already runs before render
- Backend provider API — Already supports CRUD via existing endpoints
- `Layout.tsx` / `Sider.tsx` — No changes; setup page is stand-alone

---

## 9. UI/UX Specifications

### 9.1 Visual Style

- **Arco Design** components throughout (matching existing app)
- Full-page layout (not modal), centered card with max-width ~600px
- Step indicator: 4 dots with labels at top ("Welcome" · "Provider" · "Preferences" · "Tour")
- Smooth fade/slide transitions between steps
- Dark mode support (Arco's built-in dark theme)
- Responsive: works on desktop + WebUI mobile

### 9.2 Error States

| Scenario | Handling |
|----------|----------|
| Provider connection fails | Show error inline with "Retry" button. Allow "Skip & configure later" |
| Model fetch fails | Show warning, allow user to enter model name manually |
| Network error on save | Show retry dialog, preserve all form state |
| Backend unavailable | Show "Backend starting up..." with loading spinner + auto-retry |

### 9.3 Edge Cases

| Case | Handling |
|------|----------|
| User refreshes mid-setup | Resume from `onboardingStep` saved in config |
| User navigates away | Same resume behavior |
| All providers already configured | Auto-skip ProviderStep |
| Language already set from browser | Pre-select detected language |
| Setup completed but later factory reset | `onboardingCompleted` → false → wizard reopens |

---

## 10. Integration with Existing Features

### 10.1 Provider Auto-Detect

Use existing `POST /api/providers/detect` endpoint. During ProviderStep:

1. User enters Base URL
2. On blur/change with debounce (500ms), call `/api/providers/detect { baseUrl }`
3. If detected, show badge: "✅ Detected: OpenAI" / "✅ Detected: Ollama (no key needed)"
4. If not detected, show: "Custom provider — please enter API key"

### 10.2 Model Discovery

After successful connection test, call existing `POST /api/providers/fetch-models`:

1. Auto-populate model dropdown
2. Show model count badge
3. Pre-select first available model
4. Fallback: allow manual entry

### 10.3 Default Assistant

After saving provider, call `GET /api/assistants` and populate the default assistant selector with available assistants from the system.

---

## 11. Testing Strategy

| Test Type | Scope | Tools |
|-----------|-------|-------|
| Unit tests | `useSetupWizard` hook — state transitions, validation | Vitest |
| Component tests | Each step — render, interact, validate | Vitest + DOM testing |
| E2E | Full wizard flow — login → setup → /guid redirect | Playwright |
| Edge case | Refresh mid-setup, validation errors, connection failures | Playwright |

---

## 12. Success Metrics

| Metric | Target |
|--------|--------|
| First-run completion rate | > 90% of new users complete all 4 steps |
| Time to complete | < 90 seconds average |
| Support tickets reduction | > 30% reduction in "how to configure" tickets |
| Provider setup success | > 95% of connection tests succeed on first try |
