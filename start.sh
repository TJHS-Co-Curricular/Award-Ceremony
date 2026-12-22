#!/usr/bin/env bash
# 表扬大会 · 颁奖公布系统 —— Linux / macOS 启动脚本（Windows 用 start.bat）
#   ./start.sh    启动服务端（sh start.sh / bash start.sh 也可以）
# 用 sh start.sh 执行时（Ubuntu / Debian 的 sh 是 dash，不认 bash 语法）：自动改用 bash 重新执行
if [ -z "${BASH_VERSION:-}" ]; then
  command -v bash >/dev/null 2>&1 || { echo "需要 bash：请先安装 bash，或执行 bash start.sh"; exit 1; }
  exec bash "$0" "$@"
fi
set -euo pipefail
cd "$(dirname "$0")"

command -v node >/dev/null 2>&1 || { echo "未检测到 Node.js，请先安装 Node.js 18 或更新版本：https://nodejs.org"; exit 1; }
NODE_MAJOR=$(node -p 'process.versions.node.split(".")[0]')
[ "$NODE_MAJOR" -ge 18 ] || { echo "Node.js 版本太旧（$(node -v)），请安装 18 或更新版本"; exit 1; }
exec node server.js "$@"
