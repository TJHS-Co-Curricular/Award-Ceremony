/*
 * 控制端 · 启动：已登录就直接进入，否则显示登录框。
 */
"use strict";

$("hVer").textContent = "v" + CLIENT_VERSION; // 标题后面的版本号（维护者 2026-11-26）
boot().catch(() => showLogin());
