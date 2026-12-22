/* NDI 输出开关（维护者定 2026-12-22：控制端一键开关 Tractus）。用假的 Tractus（Node 小程序），不需要下载真的 */
'use strict';
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), path = require('path'), net = require('net');
const { spawn } = require('child_process');
const { tempApp, startServer } = require('./helper');

const dir = tempApp(), rt = require(dir + '/lib/runtime'), ndi = require(dir + '/lib/ndi');
rt.cfg = { host: '0.0.0.0', port: 8123, displayKey: 'a=b', screens: [{ name: '主屏', width: 4096, height: 1280 }, { name: '副屏', width: 1216, height: 896 }] };
const log = path.join(dir, 'fake.log'), cache = path.join(dir, 'cache');
const FAKE = `const fs=require('fs'),a=process.argv.slice(1);if(a.includes('--h=896')&&fs.existsSync(${JSON.stringify(dir + '/crash')}))process.exit(3);
fs.appendFileSync(${JSON.stringify(log)},JSON.stringify(a)+'\\n');fs.mkdirSync(${JSON.stringify(cache)},{recursive:true});
require('http').createServer((q,r)=>{let b='';q.on('data',d=>b+=d).on('end',()=>{fs.appendFileSync(${JSON.stringify(log)},q.method+' '+q.url+' '+b+'\\n');r.end('true')})}).listen(+a.find(x=>x.startsWith('--port=')).slice(7))`;
const kids = [];
ndi.io.port = 21990 + process.pid % 1000 * 2;   // 不用 9999：维护者可能正开着真的 Tractus
const P0 = ndi.io.port;
ndi.io.findExe = () => path.join(dir, 'Tractus.HtmlToNdi.exe');
ndi.io.spawn = (exe, args) => { const c = spawn(process.execPath, ['-e', FAKE, '--', ...args], { stdio: 'ignore', windowsHide: true }); kids.push(c); return c; };
process.on('exit', () => kids.forEach(c => c.kill()));
const st = n => ndi.ndiView().list.find(x => x.screen === n);
const until = async f => { for (let i = 0; !f(); i++) { if (i > 200) throw new Error('等太久：' + JSON.stringify(ndi.ndiView())); await new Promise(r => setTimeout(r, 50)); } };
const busyPort = p => new Promise(ok => { const s = net.connect(p, '127.0.0.1', () => { s.destroy(); ok(true); }).on('error', () => ok(false)); });

test('NDI 开关：启动、送网址、出错、关闭', async () => {
  let pushes = 0; rt.hooks.ndiChange = () => pushes++;
  assert.equal(await ndi.ndiStart('没有的屏幕', 't'), '没有这个屏幕');
  assert.equal(await ndi.ndiStart('主屏', 't'), ''); assert.equal(st('主屏').state, 'starting');
  await until(() => st('主屏').state === 'on'); assert.equal(st('副屏').state, 'off'); assert.ok(pushes >= 2);
  const [args, post] = fs.readFileSync(log, 'utf8').trim().split('\n');
  assert.ok(JSON.parse(args).includes('--ndiname=AWARD-MAIN') && JSON.parse(args).includes('--w=4096') && JSON.parse(args).includes('--h=1280'));
  assert.doesNotMatch(args, /a=b/, '密钥不可以放在启动参数里（遇到 = 会被切断，也会出现在任务管理器）');
  assert.equal(JSON.parse(post.replace('POST /seturl ', '')).url, `http://127.0.0.1:8123/display?k=a=b&res=4096x1280&name=${encodeURIComponent('主屏·NDI')}`);

  fs.writeFileSync(dir + '/crash', ''); await ndi.ndiStart('副屏', 't'); await until(() => st('副屏').state === 'error'); assert.match(st('副屏').err, /自己关掉/); assert.equal(st('主屏').state, 'on', '一个出错，不影响另一个');
  fs.rmSync(dir + '/crash'); await ndi.ndiStart('副屏', 't'); await until(() => st('副屏').state === 'on');
  kids.at(-1).kill(); await until(() => st('副屏').state === 'error');   // 现场中途自己关掉：控制端要看得到
  await ndi.ndiStop('', 't'); assert.deepEqual(ndi.ndiView().list.map(x => x.state), ['off', 'off']);
  assert.ok(!(await busyPort(P0)), '程序真的关掉了'); assert.ok(!fs.existsSync(cache), '缓存（有照片）清掉了');

  // 别人（start-ndi.bat）开着同一个端口：说清楚原因，不关它、不清它正在用的缓存
  const other = net.createServer().listen(P0); await new Promise(r => other.once('listening', r)); fs.mkdirSync(cache);
  await ndi.ndiStart('主屏', 't'); await until(() => st('主屏').state === 'error'); assert.match(st('主屏').err, /已被占用/);
  await ndi.ndiStop('', 't'); assert.ok(fs.existsSync(cache)); assert.ok(await busyPort(P0)); other.close();
});
test('NDI 接口：要登录、要防伪标头；没有 Tractus 时说明怎么办', async () => {
  const s = await startServer();
  try {
    assert.equal((await s.req('POST', '/api/control/ndi', { screen: '主屏', on: true })).status, 401); await s.login();
    assert.equal((await s.req('POST', '/api/control/ndi', { screen: '主屏', on: true }, { csrf: false })).status, 403);
    const r = await s.req('POST', '/api/control/ndi', { screen: '主屏', on: true }); assert.equal(r.status, 400); assert.match(r.json.error, /找不到 Tractus/);
    assert.equal((await s.req('GET', '/api/control/state')).json.ndi.ready, false); assert.equal(JSON.stringify((await s.stream('/api/display/stream?k=testdisplay')).text).includes('AWARD-MAIN'), false, '大屏不需要知道');
  } finally { await s.stop(); }
});
