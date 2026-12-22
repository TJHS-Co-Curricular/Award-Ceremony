/*
 * 测试共用工具。只用假资料，而且把 server.js、lib/、public/ 复制到系统临时文件夹才跑，
 * 不读也不写真正的 config.json、data/、logs/。
 * 提供：tempApp()、fakeData()、secretsOf()、leaked()、startServer()、loadControl()、pageScripts()
 */
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), net = require('net'), vm = require('vm');
const { spawn } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const PASSWORD = 'test-only', DISPLAY_KEY = 'testdisplay', GUEST_KEY = 'testguest';

// 复制一份程序到临时文件夹；程序结束时只删掉自己建的这一个文件夹
function tempApp(config) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'award-test-'));
  for (const f of ['server.js', 'lib', 'public']) fs.cpSync(path.join(ROOT, f), path.join(dir, f), { recursive: true });
  for (const d of ['data/photos/_cache', 'data/fonts', 'data/backgrounds', 'logs']) fs.mkdirSync(path.join(dir, d), { recursive: true });
  if (config) fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify(config));
  process.on('exit', () => { try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* 系统会清理临时文件夹 */ } });
  return dir;
}

/* 假名单：每一位的每一栏都带自己的记号「密<奖项>-<第几位>」，任何一栏漏出去都查得到。
 * 涵盖四种揭晓方式、分组、分页（超过 20 位）、团体、学生证、备注图片、大类、分类。 */
const person = (id, i, more) => { const m = `密${id}-${i}密`; return { name: `${m}名`, cls: `${m}班`, sid: `${m}号`, soc: `${m}会`, detail: `${m}注`, photo: `${m}.jpg`, ...more }; };
const people = (id, n, more = () => ({})) => Array.from({ length: n }, (_, i) => person(id, i, more(i)));
function fakeData() {
  return {
    event: { title: '测试大会', subtitle: 'TEST' },
    awards: [
      { id: 'one', section: '大类甲', group: '分类甲', title: '逐一奖', revealMode: 'one', winners: people('one', 3) },
      { id: 'all', section: '大类甲', group: '分类甲', title: '全部奖', revealMode: 'all', winners: people('all', 4, i => (i === 1 ? { type: 'team' } : {})) },
      { id: 'nom', section: '大类甲', group: '分类乙', title: '入围奖', revealMode: 'nominee', winners: people('nom', 4, i => (i === 2 ? { win: true } : {})) },
      { id: 'fa', section: '大类乙', title: '先一后全奖', revealMode: 'firstall', winners: people('fa', 23) },
      { id: 'chunk', title: '分组奖', revealMode: 'firstall', chunk: 3, winners: people('chunk', 7) },
      { id: 'note', title: '备注图片奖', revealMode: 'one', winners: [person('note', 0, { detail: '密note-0密备注.png', photo: '密note-0密-ID.jpg' })] }
    ]
  };
}
const secretsOf = text => new Set(text.match(/密[a-z]+-\d+密/g) || []);
/* 不该出现的东西：公开视图里只能有「正在揭晓的奖项、已经揭晓的前几位」。st = 当时的状态 */
function leaked(view, st) {
  const text = typeof view === 'string' ? view : JSON.stringify(view);
  const ok = new Set(); if (st.mode === 'reveal') for (let i = 0; i < st.revealed; i++) ok.add(`密${st.awardId}-${i}密`);
  const bad = [...secretsOf(text), ...secretsOf(decodeURIComponent(text.replace(/%(?![0-9a-f]{2})/gi, '%25')))].filter(m => !ok.has(m));
  if (/"win"\s*:/.test(text)) bad.push('得主标记 win');
  if (/"winnerIndex"/.test(text) && st.phase !== 'winner') bad.push('winnerIndex（得主还没揭晓）');
  if (/密[a-z]+-\d+密(-ID)?\.(jpg|png)|密备注\.png/.test(text)) bad.push('照片文件名');
  return bad;
}

const freePort = () => new Promise((ok, no) => { const s = net.createServer().once('error', no); s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)); }); });

// 真的启动一个服务端（临时文件夹、随机端口、只开放本机、不打开浏览器）
async function startServer(more = {}) {
  const port = await freePort(), base = `http://127.0.0.1:${port}`;
  const dir = tempApp({ host: '127.0.0.1', port, openBrowser: false, controlPassword: PASSWORD, displayKey: DISPLAY_KEY, guestKey: GUEST_KEY, ...more });
  const data = fakeData();
  fs.writeFileSync(path.join(dir, 'data', 'awards.json'), JSON.stringify(data));
  for (const a of data.awards) for (const w of a.winners) for (const f of [w.photo, w.detail]) if (/\.(jpg|png)$/.test(f)) fs.writeFileSync(path.join(dir, 'data', 'photos', f), '假照片 ' + f);
  const child = spawn(process.execPath, ['server.js'], { cwd: dir, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  let out = ''; for (const s of [child.stdout, child.stderr]) s.on('data', d => { out += d; });
  const stop = () => new Promise(r => { if (child.exitCode !== null) return r(); child.once('exit', r); child.kill(); });
  process.on('exit', () => child.kill());
  for (let i = 0; !out.includes('已启动'); i++) {
    if (i > 150 || child.exitCode !== null) { await stop(); throw new Error('测试用的服务端没有启动：\n' + out); }
    await new Promise(r => setTimeout(r, 100));
  }
  let cookie = '';
  // 发请求：o.auth = false 不带登录、o.csrf = false 不带防伪标头
  async function req(method, p, body, o = {}) {
    const r = await fetch(base + p, { method, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(5000),
      headers: { ...(o.csrf === false ? {} : { 'X-AC': '1' }), ...(o.auth === false ? {} : { Cookie: cookie }), ...o.headers } });
    const text = await r.text(); let json = null; try { json = JSON.parse(text); } catch { /* 不是 JSON */ }
    return { status: r.status, text, json, headers: r.headers };
  }
  async function login() { const r = await req('POST', '/api/login', { password: PASSWORD }); cookie = (r.headers.get('set-cookie') || '').split(';')[0]; return r; }
  // 连上推送、拿第一份资料（原文），马上断开
  async function stream(p) {
    const ac = new AbortController(), t = setTimeout(() => ac.abort(), 5000);
    try {
      const r = await fetch(base + p, { signal: ac.signal }); if (r.status !== 200) return { status: r.status, text: '' };
      const dec = new TextDecoder(); let text = '';
      for await (const c of r.body) { text += dec.decode(c, { stream: true }); const m = text.match(/^data: (.*)\n\n/m); if (m) return { status: 200, text: m[1] }; }
      throw new Error('推送没有送出资料');
    } finally { clearTimeout(t); ac.abort(); }
  }
  const act = (action, more2) => req('POST', '/api/control/action', { action, ...more2 });
  return { dir, base, req, login, stream, act, stop, output: () => out };
}

/* 控制端的导入代码是给浏览器用的：用一个什么都答应的假页面载入，只测里面的计算 */
function loadControl() {
  const fake = () => {
    const bag = {};
    return new Proxy(function () {}, {
      get: (_, k) => (k in bag ? bag[k] : k === Symbol.toPrimitive ? () => '' : k === Symbol.iterator ? [][Symbol.iterator].bind([]) : k === 'then' ? undefined : k === 'length' ? 0 : (bag[k] = fake())),
      set: (_, k, v) => { bag[k] = v; return true; }, apply: () => fake(), construct: () => fake(), has: () => true
    });
  };
  const byId = {}, document = fake();
  document.getElementById = id => (byId[id] ||= fake());
  document.querySelectorAll = () => [];
  const ctx = vm.createContext({ document, console, setTimeout: () => 0, setInterval: () => 0, clearTimeout() {}, clearInterval() {}, addEventListener() {}, confirm: () => true, alert() {},
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} }, location: { origin: 'http://test', search: '', host: 'test' }, navigator: {}, fetch: async () => { throw new Error('测试不连网'); }, URL, URLSearchParams });
  ctx.window = ctx;
  for (const f of ['core', 'editor', 'import']) vm.runInContext(fs.readFileSync(path.join(ROOT, 'public/js/control', f + '.js'), 'utf8'), ctx, { filename: f + '.js' });
  const run = code => vm.runInContext(code, ctx);
  run('renderEditor = () => {}; setDirty = () => {}; var lastToast = ""; toast = m => { lastToast = String(m); };');
  // 贴上文字按「导入」，回传导入后的奖项（replace = 替换全部）
  const importText = (text, awards = [], replace = false) => {
    run(`draft = { event: { title: 'T' }, awards: ${JSON.stringify(awards)} }`);
    ctx.document.getElementById('importTxt').value = text; run(`doImport(${replace})`);
    return JSON.parse(run('JSON.stringify(draft.awards)'));
  };
  return { run, importText, toast: () => run('lastToast') };
}

// 一个网页载入的脚本，照 <script src> 的顺序
function pageScripts(page) {
  const html = fs.readFileSync(path.join(ROOT, 'public', page), 'utf8');
  return [...html.matchAll(/<script src="\/assets\/([^"?]+)/g)].map(m => path.join(ROOT, 'public', ...m[1].split('/')));
}

module.exports = { ROOT, PASSWORD, DISPLAY_KEY, GUEST_KEY, tempApp, fakeData, secretsOf, leaked, startServer, loadControl, pageScripts };
