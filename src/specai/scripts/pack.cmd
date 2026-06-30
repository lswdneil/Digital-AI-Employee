@echo off
cd /d "C:\Users\wd_al\workspace.neil\opc-employee-1-v3\src\specai"
set ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/
set ELECTRON_BUILDER_BINARIES_MIRROR=https://npmmirror.com/mirrors/electron-builder-binaries/
"C:\Program Files\nodejs\node.exe" node_modules/electron-builder/cli.js --config packages/desktop/electron-builder.yml --win nsis --x64 --publish=never --config.win.signAndEditExecutable=false --config.npmRebuild=false
pause
