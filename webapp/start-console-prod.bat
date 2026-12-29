@echo off
rem Build new console (webapp-next) - refactor plan section 5.1
rem Output: apps\console\dist (including route-manifest.json); assembly scripts copy it as webapp-next\
cd /d %~dp0

where pnpm >nul 2>nul || npm i -g pnpm

call pnpm install --frozen-lockfile
IF ERRORLEVEL 1 (
    ECHO Failed to install console dependencies.
    EXIT /B 1
)

call pnpm --config.verify-deps-before-run=false --dir apps\console run build
IF ERRORLEVEL 1 (
    ECHO Failed to build console webapp.
    EXIT /B 1
)
