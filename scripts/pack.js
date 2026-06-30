const { execSync } = require('child_process');
const path = require('path');

const projectDir = 'C:\\Users\\wd_al\\workspace.neil\\opc-employee-1-v3\\src\\specai';
process.chdir(projectDir);

const args = [
  'node_modules/electron-builder/cli.js',
  '--config', 'packages/desktop/electron-builder.yml',
  '--win', 'nsis', '--x64',
  '--publish=never',
  '--config.win.signAndEditExecutable=false',
  '--config.npmRebuild=false',
];

const result = execSync(`"${process.execPath}" ${args.join(' ')}`, {
  cwd: projectDir,
  stdio: 'inherit',
  timeout: 900_000,
  env: {
    ...process.env,
    ELECTRON_MIRROR: 'https://npmmirror.com/mirrors/electron/',
    ELECTRON_BUILDER_BINARIES_MIRROR: 'https://npmmirror.com/mirrors/electron-builder-binaries/',
  },
});
