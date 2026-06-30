@echo off
setlocal
cd /d "%~dp0.."
for /d %%i in ("node_modules\.bun\@electron+rebuild*") do (
  if exist "%%i
ode_modules\.bin\electron-rebuild.exe" (
    "%%i
ode_modules\.bin\electron-rebuild.exe" -f -w better-sqlite3
    goto :done
  )
)
:done
endlocal
