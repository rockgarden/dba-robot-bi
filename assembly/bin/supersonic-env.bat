:: P7（2026-12-28 定案）：本文件不得入库任何真实凭据——真实 DB 连接由部署侧注入。
:: 注入方式（可并存，local 文件后 call 覆盖外部环境）：
::   1) 部署机环境变量直接 set 下方 S2_DB_* 变量；
::   2) 同目录 git-ignored 本地文件 supersonic-env.local.bat（存在即 call，勿提交）。
:: S2_DB_TYPE 同时是 profile 缺省（application.yaml active: ${S2_DB_TYPE:h2}）：
:: 未注入时走 h2；生产 postgres 示例（值由部署侧填写）：
::   set "S2_DB_TYPE=postgres"
::   set "S2_DB_HOST=<db-host>"
::   set "S2_DB_PORT=5432"
::   set "S2_DB_USER=<db-user>"
::   set "S2_DB_PASSWORD=<db-password>"
::   set "S2_DB_DATABASE=<db-name>"
set "envLocalBat=%~dp0supersonic-env.local.bat"
if exist "%envLocalBat%" call "%envLocalBat%"
set "envLocalBat="
rem profile 缺省兜底：daemon 脚本以 S2_DB_TYPE 作 profile 回退，空值有边界风险——未注入时显式落 h2
if not defined S2_DB_TYPE set "S2_DB_TYPE=h2"
