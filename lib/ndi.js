/*
 * NDI 输出（不用 OBS）：每个屏幕开一个 Tractus HtmlToNdi（放在主目录 Tractus/app/，要另外下载，不进 git、不在 exe 里）。
 * 控制端「屏幕输出」按 NDI 开关（维护者定 2026-12-22：方法 A，由本程序在后台开关）。NDI 从运行服务端的这台电脑送出去。
 * ⚠ Tractus 的 --url 遇到「=」会把网址切断（密钥就丢了），所以先开空白页，再 POST /seturl 送真正的网址。
 * ⚠ 不 require sse.js（sse → views → ndi 会绕圈）：状态变了就叫 rt.hooks.ndiChange()（sse.js 注册）。
 * 独立启动脚本 Tractus/start-ndi.ps1（服务端在别的电脑时用）做同样的事：改端口、名称、参数要两边一起改。
 */
'use strict';
const fs = require('fs'), net = require('net'), path = require('path');
const { spawn, execFile, spawnSync } = require('child_process');
const { TRACTUS_DIR } = require('./env');
const { audit } = require('./util');
const { screens } = require('./config');
const rt = require('./runtime');

const EXE = 'Tractus.HtmlToNdi.exe', START_MS = 40000;
const running = new Map();   // 屏幕名 → { state: 'starting' | 'on' | 'error', err, child, port }
let stopping = Promise.resolve();   // 正在关的：关好之前不开新的（端口、缓存还没放开）

// 找程序：Tractus/app/ 里面，或 zip 解压时多出来的那一层文件夹里
function findExe() {
  try {
    if (fs.existsSync(path.join(TRACTUS_DIR, EXE))) return path.join(TRACTUS_DIR, EXE);
    for (const d of fs.readdirSync(TRACTUS_DIR, { withFileTypes: true })) if (d.isDirectory() && fs.existsSync(path.join(TRACTUS_DIR, d.name, EXE))) return path.join(TRACTUS_DIR, d.name, EXE);
  } catch { /* 没有这个文件夹 */ }
  return '';
}
const kill = pid => process.platform === 'win32' ? ['taskkill', ['/PID', String(pid), '/T', '/F']] : ['kill', [String(pid)]];
// 第一个屏幕用 port，后面的 +1、+2…；测试会换掉这几项（假的 Tractus）
const io = { port: 9999, findExe, spawn: (exe, args) => spawn(exe, args, { cwd: path.dirname(exe), windowsHide: true, stdio: 'ignore' }) };

const ndiName = i => 'AWARD-' + (i === 0 ? 'MAIN' : i === 1 ? 'SIDE' : 'SCREEN' + (i + 1));   // 和 obs.js 一样，接收端不用改
const changed = () => rt.hooks.ndiChange?.();
const sleep = ms => new Promise(r => setTimeout(r, ms));
const portOpen = port => new Promise(ok => { const s = net.connect(port, '127.0.0.1', () => { s.destroy(); ok(true); }).on('error', () => ok(false)); });
// Tractus 的浏览器缓存里有名字和照片：全部关掉后清掉（只清它自己的 cache 文件夹）
function clearCache() {
  const exe = io.findExe(); if (!exe) return;
  try { fs.rmSync(path.join(path.dirname(exe), 'cache'), { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch { /* 还被占用：下次再清 */ }
}

// 黑色窗口版（start-ndi.bat）可能正在用同一个文件夹：有任何一个端口开着就不清
async function clearIdle() { for (let i = 0; i < screens().length; i++) if (await portOpen(io.port + i)) return; clearCache(); }
const busy = () => [...running.values()].filter(r => r.state !== 'error').length;
function ndiView() {
  return { ready: process.platform === 'win32' && !!io.findExe(), list: screens().map((s, i) => { const r = running.get(s.name); return { screen: s.name, ndi: ndiName(i), state: r?.state || 'off', err: r?.err || '' }; }) };
}

// 开一个屏幕。回传错误文字；'' = 已经在启动（启动好、失败都经 ndiChange 通知）
async function ndiStart(name, who) {
  await stopping;
  const list = screens(), i = list.findIndex(s => s.name === name), exe = io.findExe();
  if (i < 0) return '没有这个屏幕';
  if (!exe) return '找不到 Tractus。请把下载的 zip 解压到主目录的 Tractus\\app 文件夹';
  if (['starting', 'on'].includes(running.get(name)?.state)) return '';
  const r = { state: 'starting', err: '', child: null, port: io.port + i };
  running.set(name, r); changed();
  run(r, list[i], ndiName(i), exe).then(() => { if (running.get(name) === r) { r.state = 'on'; audit('NDI+', who, `${name} ${ndiName(i)}`); changed(); } }, e => fail(name, r, e.message));
  return '';
}
async function run(r, s, ndi, exe) {
  if (await portOpen(r.port)) throw new Error(`端口 ${r.port} 已被占用。请先关掉已经开着的 Tractus（start-ndi 的黑色窗口），再试一次`);
  if (busy() === 1) await clearIdle();   // 上次没有正常关掉时留下的
  if (r.gone) return;
  const child = r.child = io.spawn(exe, [`--ndiname=${ndi}`, `--port=${r.port}`, `--w=${s.width}`, `--h=${s.height}`, '--url=about:blank']);
  let dead = '';
  child.on('error', e => { dead = 'Tractus 打不开：' + e.message; });
  child.on('exit', () => { dead ||= 'Tractus 自己关掉了'; if (r.state === 'on') fail(s.name, r, dead); });
  for (const t = Date.now(); !(await portOpen(r.port)); await sleep(300)) {
    if (dead || r.gone) throw new Error(dead);
    if (Date.now() - t > START_MS) throw new Error('Tractus 40 秒还没启动好');
  }
  const { host, port, displayKey } = rt.cfg, ip = !host || host === '0.0.0.0' ? '127.0.0.1' : host;
  // 名称后面的「·NDI」：控制端分得出是哪一种输出页；大屏（fxconf.js）会去掉它，套用这个屏幕的效果设定
  const url = `http://${ip}:${port}/display?k=${displayKey}&res=${s.width}x${s.height}&name=${encodeURIComponent(s.name + '·NDI')}`;
  const res = await fetch(`http://127.0.0.1:${r.port}/seturl`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url }), signal: AbortSignal.timeout(10000) });
  if (!res.ok) throw new Error(`Tractus 没有接受网址（HTTP ${res.status}）`);
  if (dead) throw new Error(dead);
}
function fail(name, r, err) {
  if (running.get(name) !== r) return;   // 是我们自己关掉的，不算出错
  Object.assign(r, { state: 'error', err }); audit('NDI-FAIL', name, err);
  if (r.child?.pid && r.child.exitCode === null) execFile(...kill(r.child.pid), { windowsHide: true }, () => {});
  changed();
}

// 关一个屏幕（name 空 = 全部），等程序真的结束
function ndiStop(name, who) {
  const list = [...running].filter(([n]) => !name || n === name);
  for (const [n, r] of list) { running.delete(n); r.gone = true; if (r.state !== 'error') audit('NDI-', who, n); }
  changed();
  const job = Promise.all(list.map(([, r]) => new Promise(ok => {
    if (!r.child?.pid || r.child.exitCode !== null || r.child.signalCode) return ok();
    r.child.once('exit', ok); setTimeout(ok, 5000).unref();
    execFile(...kill(r.child.pid), { windowsHide: true }, () => {});
  }))).then(() => { if (list.length && !busy()) return clearIdle(); });
  stopping = Promise.all([stopping, job]);
  return job;
}

// 服务端结束（按 Ctrl+C、关掉黑色窗口、出错退出）时一起关掉，不留在后台
function ndiExit() {
  const live = [...running.values()].filter(r => r.child?.pid && r.child.exitCode === null);
  running.clear();
  for (const r of live) spawnSync(...kill(r.child.pid), { windowsHide: true, stdio: 'ignore' });
  if (live.length) clearCache();
}
function ndiHookExit() {
  process.on('exit', ndiExit);
  for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK']) try { process.on(s, () => process.exit(0)); } catch { /* 这个系统没有这种信号 */ }
}

module.exports = { ndiView, ndiStart, ndiStop, ndiHookExit, io };
