## Replace sidebar SVG logo with Employee #1 logo image

**File:** `C:\Users\wd_al\workspace.neil\opc-employee-1-v3\src\AionUi\packages\desktop\src\renderer\components\layout\Layout.tsx`

### Step 1: Add import at the top (after the last import, around line 14)

Add:
```typescript
import appLogo from '@renderer/assets/logos/brand/app.png';
```

### Step 2: Replace the inline SVG logo (lines ~474-493)

Replace this block:
```tsx
                <div
                  className={classNames('bg-black shrink-0 size-32px relative rd-0.5rem', {
                    '!size-24px': collapsed,
                  })}
                  onClick={onClick}
                >
                  <svg
                    className={classNames('w-5.5 h-5.5 absolute inset-0 m-auto', {
                      'scale-140': !collapsed,
                    })}
                    viewBox='0 0 80 80'
                    fill='none'
                  >
                    <path
                      key='logo-path-1'
                      d='M40 20 Q38 22 25 40 Q23 42 26 42 L30 42 Q32 40 40 30 Q48 40 50 42 L54 42 Q57 42 55 40 Q42 22 40 20'
                      fill='white'
                    ></path>
                    <circle key='logo-circle' cx='40' cy='46' r='3' fill='white'></circle>
                    <path
                      key='logo-path-2'
                      d='M18 50 Q40 70 62 50'
                      stroke='white'
                      strokeWidth='3.5'
                      fill='none'
                      strokeLinecap='round'
                    ></path>
                  </svg>
                </div>
```

With:
```tsx
                <div
                  className={classNames('shrink-0 size-32px relative rd-0.5rem flex items-center justify-center', {
                    '!size-24px': collapsed,
                  })}
                  onClick={onClick}
                >
                  <img
                    src={appLogo}
                    alt='Employee #1'
                    className={classNames('w-full h-full object-contain', {
                      'scale-75': !collapsed,
                    })}
                  />
                </div>
```

### Step 3: Also replace "AionUi" text (around line 494)

Replace:
```tsx
                <div className='text-16px text-t-primary collapsed-hidden font-semibold'>AionUi</div>
```
With:
```tsx
                <div className='text-16px text-t-primary collapsed-hidden font-semibold'>Employee #1</div>
```

### Files to modify:
- `Layout.tsx`

### Verification:
The build uses Vite HMR, so the change will be picked up automatically on the running dev server. No typecheck needed for this change (image imports).
