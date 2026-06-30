#!/usr/bin/env bash
# 1号员工 — 一键验证脚本
# 运行所有测试：单元测试 + E2E UI 测试
#
# 用法:
#   DEEPSEEK_KEY=sk-xxx bash tests/run-all-verification.sh

set -e

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$SCRIPT_DIR/.."

echo "========================================"
echo "  1号员工 — 全链路验证"
echo "========================================"
echo ""

# 1. 编译
echo "📦 [1/4] 编译..."
npx electron-vite build --config packages/desktop/electron.vite.config.ts 2>&1 | tail -1
echo ""

# 2. Provider 单元测试
echo "🧪 [2/4] Provider 单元测试 ($(date +%H:%M:%S))..."
if [ -n "$DEEPSEEK_KEY" ]; then
  DEEPSEEK_KEY=$DEEPSEEK_KEY npx vitest run tests/unit/provider-system 2>&1 | tail -3
else
  echo "   (DEEPSEEK_KEY 未设置，跳过真实 API 测试)"
  npx vitest run tests/unit/provider-system/provider-system.test.ts 2>&1 | tail -3
fi
echo ""

# 3. 全部单元测试
echo "🧪 [3/4] 全部单元测试..."
npx vitest run tests/unit 2>&1 | tail -3
echo ""

# 4. E2E UI 测试 (需要 Playwright + Electron)
echo "🧪 [4/4] E2E UI 测试..."
if command -v npx playwright &> /dev/null; then
  if [ -n "$DEEPSEEK_KEY" ]; then
    DEEPSEEK_KEY=$DEEPSEEK_KEY npx playwright test tests/e2e/specs/model-provider.e2e.ts --reporter=list 2>&1 | tail -10
  else
    echo "   (DEEPSEEK_KEY 未设置，跳过 E2E UI 测试)"
  fi
else
  echo "   (Playwright 未安装，跳过 E2E 测试)"
fi

echo ""
echo "========================================"
echo "  ✅ 验证完成"
echo "========================================"
