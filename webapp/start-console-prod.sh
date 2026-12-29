#!/bin/bash

# 构建新控制台（webapp-next）—— 重构计划 §5.1
# 产物：apps/console/dist（含 route-manifest.json），由 assembly 构建脚本复制为发布目录中的 webapp-next/

start=$(date +%s)

if ! command -v pnpm >/dev/null 2>&1; then
  npm i -g pnpm
fi

pnpm install --frozen-lockfile
if [ $? -ne 0 ]; then
    echo "Failed to install console dependencies."
    exit 1
fi

pnpm --config.verify-deps-before-run=false --dir apps/console run build
if [ $? -ne 0 ]; then
    echo "Failed to build console webapp."
    exit 1
fi

end=$(date +%s)

take=$(( end - start ))

echo Time taken to execute commands is ${take} seconds.
