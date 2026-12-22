/* 真的启动服务端，从外面（大屏、嘉宾、没登录的人）看能拿到什么 */
'use strict';
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), path = require('path');
const { spawnSync } = require('child_process');
const { DISPLAY_KEY, GUEST_KEY, tempApp, fakeData, leaked, secretsOf, startServer } = require('./helper');

const D = '/api/display/stream?k=' + DISPLAY_KEY, G = '/api/guest/stream?k=' + GUEST_KEY;
const photo = (a, i, k, more = '') => `/media/photo?a=${a}&i=${i}&k=${k}${more}`;
let S; const st = async () => (await S.req('GET', '/api/control/state')).json.state;
test.before(async () => { S = await startServer(); assert.equal((await S.login()).status, 200); });
test.after(() => S?.stop());

test('没有密钥或没有登录：什么都拿不到', async () => {
  for (const p of ['/display', '/display?k=x', '/guest?k=x', '/api/guest/button?k=x', photo('one', 0, 'x'), '/media/font?f=a.ttf', '/media/logo', '/media/bg']) assert.equal((await S.req('GET', p, undefined, { auth: false })).status, 403, p);
  assert.equal((await S.stream('/api/display/stream?k=x')).status, 403); assert.equal((await S.stream('/api/guest/stream?k=x')).status, 403);
  // 控制端的每一个接口（从代码里找出来，新加的接口自动会查到）
  const src = fs.readFileSync(path.join(S.dir, 'lib/routes/control.js'), 'utf8');
  const list = [...src.matchAll(/^ {2}'(GET|POST|PUT|DELETE) (\/api\/[^']+)'/gm)].map(m => [m[1], m[2]]); assert.ok(list.length > 25, '接口清单没找到');
  for (const [m, p] of list) { const r = await S.req(m, p, m === 'GET' ? undefined : {}, { auth: false }); assert.ok([401, 403].includes(r.status), `${m} ${p} → ${r.status}`); assert.equal(secretsOf(r.text).size, 0, p); }
});
test('防伪标头：别的网站不能借用登录状态来操作', async () => {
  const before = (await st()).seq;
  assert.equal((await S.req('POST', '/api/control/action', { action: 'next' }, { csrf: false })).status, 403);
  assert.equal((await S.req('POST', '/api/control/action', { action: 'next' }, { headers: { Origin: 'http://evil.test' } })).status, 403);
  assert.equal((await st()).seq, before);
});
test('网页文件只能拿 public/ 里面的，不能跳出去', async () => {
  assert.equal((await S.req('GET', '/assets/js/display/main.js')).status, 200);
  for (const p of ['/assets/../config.json', '/assets/%2e%2e/config.json', '/assets/js/..%2f..%2f..%2fconfig.json', '/assets/js/..%5c..%5c..%5cconfig.json', '/data/awards.json', '/config.json']) { const r = await S.req('GET', p); assert.equal(r.status, 404, p); }
});
test('走完整场：大屏和嘉宾每一步都收不到未揭晓的资料', async () => {
  await S.act('resetProgress'); let shown = 0;
  for (let i = 0; i < 200; i++) {
    assert.equal((await S.act('next')).status, 200); const s = await st();
    for (const p of [D, G]) { const t = (await S.stream(p)).text; assert.deepEqual(leaked(t, s), [], `第 ${i + 1} 下 ${p.split('?')[0]}`); shown += secretsOf(t).size; }
    if (s.mode === 'standby') { assert.ok(shown > 40); return; }
  }
  assert.fail('按了 200 下还没播完');
});
test('照片：揭晓了才拿得到；撤销、换画面后马上拿不到；备注图片一样', async () => {
  const get = async (...a) => (await S.req('GET', photo(...a), undefined, { auth: false })).status;
  await S.act('title', { awardId: 'one' });
  for (const k of [DISPLAY_KEY, GUEST_KEY]) assert.equal(await get('one', 0, k), 403);
  await S.act('next');
  for (const k of [DISPLAY_KEY, GUEST_KEY]) { assert.equal(await get('one', 0, k), 200); assert.equal(await get('one', 1, k), 403); assert.equal(await get('fa', 0, k), 403); }
  assert.equal(await get('one', 0, 'x'), 403);
  // 浏览器存过的照片（304）也要先过权限检查
  const tag = (await S.req('GET', photo('one', 0, DISPLAY_KEY), undefined, { auth: false })).headers.get('etag'); assert.ok(tag);
  const again = () => S.req('GET', photo('one', 0, DISPLAY_KEY), undefined, { auth: false, headers: { 'If-None-Match': tag } });
  assert.equal((await again()).status, 304); await S.act('undo'); assert.equal((await again()).status, 403);
  await S.act('title', { awardId: 'note' }); assert.equal(await get('note', 0, DISPLAY_KEY, '&n=1'), 403);
  await S.act('next'); assert.equal(await get('note', 0, DISPLAY_KEY, '&n=1'), 200);
  await S.act('message', { text: '休息' }); assert.equal(await get('note', 0, DISPLAY_KEY, '&n=1'), 403, '换到消息画面后');
  await S.act('standby'); assert.equal(await get('note', 0, DISPLAY_KEY, '&n=1'), 403);
  assert.equal((await S.req('GET', photo('fa', 5, ''))).status, 200, '已登录的控制端可以预览');
});
test('嘉宾揭晓：授权才能按、1 秒内只算一次、揭晓完自动收回；实体按钮看到的一样', async () => {
  const press = () => S.req('POST', '/api/guest/reveal?k=' + GUEST_KEY, undefined, { auth: false }), armed = async () => (await S.req('GET', `/api/guest/button?k=${GUEST_KEY}&id=t`, undefined, { auth: false })).json.armed;
  await S.act('title', { awardId: 'one' }); assert.equal((await press()).status, 409); assert.equal(await armed(), false);
  await S.act('guestArm'); assert.equal(await armed(), true);
  assert.equal((await press()).status, 200); assert.equal((await press()).status, 429); assert.equal((await st()).revealed, 1);
  await S.act('next'); await S.act('next'); assert.equal(await armed(), false);
  await new Promise(r => setTimeout(r, 1050)); assert.equal((await press()).status, 409);
});
test('更换嘉宾链接：旧链接马上失效', async () => {
  await S.act('rotateGuestKey'); assert.equal((await S.req('GET', '/guest?k=' + GUEST_KEY)).status, 403);
});
test('保存名单：写进文件；进度文件里没有名字', async () => {
  const d = fakeData(); d.awards[0].title = '改过的奖'; assert.equal((await S.req('PUT', '/api/control/data', d)).status, 200);
  assert.equal(JSON.parse(fs.readFileSync(path.join(S.dir, 'data/awards.json'), 'utf8')).awards[0].title, '改过的奖');
  assert.equal(secretsOf(fs.readFileSync(path.join(S.dir, 'data/state.json'), 'utf8')).size, 0);
});
test('退出登录后不能再操作', async () => {
  await S.req('POST', '/api/logout', {}); assert.equal((await S.act('next')).status, 401); assert.equal((await S.login()).status, 200);
});
test('密码连错 5 次：锁住，之后密码对也不行', async () => {
  for (let i = 0; i < 5; i++) assert.equal((await S.req('POST', '/api/login', { password: '错' })).status, 401);
  assert.equal((await S.login()).status, 429);
});
test('不在允许名单里的电脑：全部拒绝', async () => {
  const B = await startServer({ allowedNetworks: ['10.0.0.0/8'] });
  try { for (const p of ['/control', '/display?k=' + DISPLAY_KEY, '/assets/js/display/main.js']) assert.equal((await B.req('GET', p)).status, 403, p); } finally { await B.stop(); }
});
test('encrypt / decrypt 命令：加密后明文删除，解密后内容一样', () => {
  const dir = tempApp(), P = path.join(dir, 'data/awards.json'), E = path.join(dir, 'data/awards.enc');
  const run = c => spawnSync(process.execPath, ['server.js', c], { cwd: dir, env: { ...process.env, AWARD_PASS: 'test-pass' }, encoding: 'utf8', timeout: 15000 });
  fs.writeFileSync(P, JSON.stringify(fakeData()));
  assert.equal(run('encrypt').status, 0); assert.equal(fs.existsSync(P), false); assert.equal(secretsOf(fs.readFileSync(E, 'utf8')).size, 0);
  assert.equal(run('decrypt').status, 0); assert.equal(fs.existsSync(E), false); assert.equal(secretsOf(fs.readFileSync(P, 'utf8')).size, 42);
});
