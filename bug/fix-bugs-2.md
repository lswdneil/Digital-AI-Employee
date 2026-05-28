## Bug 收尾: BUG-05 + BUG-07 + BUG-08

### BUG-05: `autoDetect` 开关不生效 (P1)

**File:** `packages/desktop/src/process/services/employee1/provider-pool.ts`

In `initialize()`, check `this.options.autoDetect` before calling `loadFromStorage()`:

```typescript
async initialize(): Promise<void> {
    if (this.options.autoDetect) {
      await this.loadFromStorage();
    }

    // Resolve the current model from the configured default
    ...
```

### BUG-07: LOGOS_DIR 路径遍历可被 symlink 绕过 (P1)

**File:** `packages/desktop/src/process/services/employee1/server.ts` — in the logo route handler (~line 732-759)

Replace the `startsWith` check with resolved real path comparison:

```typescript
if (req.method === 'GET' && logoMatch) {
  const filePath = path.resolve(LOGOS_DIR, logoMatch[1]);
  // Security: resolve symlinks before comparing paths
  try {
    const resolvedLogosDir = fs.realpathSync(LOGOS_DIR);
    const resolvedFilePath = fs.realpathSync(filePath);
    if (!resolvedFilePath.startsWith(resolvedLogosDir)) {
      res.writeHead(403);
      res.end('Forbidden');
      return;
    }
  } catch {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }
```

### BUG-08: LOGOS_DIR 打包后路径不可用 (P1)

**File:** `packages/desktop/src/process/services/employee1/server.ts` — at the top (~line 17)

Replace single `LOGOS_DIR` with a function that tries multiple fallback paths:

```typescript
function findLogosDir(): string {
  // Dev mode: relative to __dirname
  const devPath = path.resolve(__dirname, '../../../../src/renderer/assets/logos');
  if (fs.existsSync(devPath)) return devPath;

  // ESM chunk dev mode: __dirname is in out/main/chunks
  const chunkDevPath = path.resolve(__dirname, '../../../../../src/renderer/assets/logos');
  if (fs.existsSync(chunkDevPath)) return chunkDevPath;

  // Fallback: userData path
  try {
    const dataPath = getDataPath();
    const dataLogoPath = path.join(dataPath, 'logos');
    if (!fs.existsSync(dataLogoPath)) {
      fs.mkdirSync(dataLogoPath, { recursive: true });
    }
    return dataLogoPath;
  } catch {
    return devPath; // Last resort
  }
}

const LOGOS_DIR = findLogosDir();
```

### Files to modify:
1. `packages/desktop/src/process/services/employee1/provider-pool.ts`
2. `packages/desktop/src/process/services/employee1/server.ts`

### Verification
```
cd src/AionUi && bunx tsc --noEmit
```
Must pass with zero errors.
