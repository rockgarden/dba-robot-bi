#!/usr/bin/env bash
# P7（2026-12-28 定案）：本文件不得入库任何真实凭据——真实 DB 连接由部署侧注入。
# 注入方式（可并存，local 文件后 source 覆盖外部环境）：
#   1) 部署机环境变量直接导出下方 S2_DB_* 变量；
#   2) 同目录 git-ignored 本地文件 supersonic-env.local.sh（存在即 source，勿提交）。
# S2_DB_TYPE 同时是 profile 缺省（application.yaml active: ${S2_DB_TYPE:h2}）：
# 未注入时走 h2；生产 postgres 示例（值由部署侧填写）：
#   export S2_DB_TYPE=postgres
#   export S2_DB_HOST=<db-host>
#   export S2_DB_PORT=5432
#   export S2_DB_USER=<db-user>
#   export S2_DB_PASSWORD=<db-password>
#   export S2_DB_DATABASE=<db-name>
_envDir=$(cd "$(dirname "$0")" && pwd)
if [ -f "$_envDir/supersonic-env.local.sh" ]; then
  # shellcheck disable=SC1091
  source "$_envDir/supersonic-env.local.sh"
fi
unset _envDir
# profile 缺省兜底：daemon 脚本以 S2_DB_TYPE 作 profile 回退，空串会使
# -Dspring.profiles.active= 空值覆盖 application.yaml——未注入时显式落 h2
if [ -z "${S2_DB_TYPE:-}" ]; then
  export S2_DB_TYPE=h2
fi
