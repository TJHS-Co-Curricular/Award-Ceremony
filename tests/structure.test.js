/* 项目结构：版本号、语法、换行、不能进 git 的文件 */
'use strict';
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), path = require('path'), vm = require('vm');
const { spawnSync } = require('child_process');
const { ROOT, pageScripts } = require('./helper');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const files = (d, ext) => fs.readdirSync(path.join(ROOT, d), { withFileTypes: true }).flatMap(e => (e.isDirectory() ? files(`${d}/${e.name}`, ext) : e.name.endsWith(ext) ? [`${d}/${e.name}`] : []));
const git = (...a) => { const r = spawnSync('git', ['-c', 'core.quotepath=off', ...a], { cwd: ROOT, encoding: 'utf8' }); return r.status === 0 ? r.stdout : null; };

test('版本号三处一样：服务端、控制端、CHANGELOG 最新一条', () => {
  const v = read('lib/env.js').match(/const VERSION = '([\d.]+)'/)[1];
  assert.equal(read('public/js/control/core.js').match(/const CLIENT_VERSION = '([\d.]+)'/)[1], v); assert.equal(read('CHANGELOG.md').match(/^##\s*\[(\d+(?:\.\d+)+)\]/m)[1], v);
});
test('所有程序文件语法正确', () => {
  for (const f of ['server.js', ...files('lib', '.js'), ...files('public/js', '.js'), ...files('build', '.js').filter(f => !f.includes('/vendor/'))]) {
    const code = read(f).replace(/^#!.*/, '');
    assert.doesNotThrow(() => new vm.Script(f.startsWith('public') ? code : `(function(){${code}\n})`, { filename: f }), f);
  }
});
test('网页：每个脚本都存在，同一页的顶层名字没有重复', () => {
  for (const p of fs.readdirSync(path.join(ROOT, 'public')).filter(f => f.endsWith('.html'))) {
    const list = pageScripts(p); assert.ok(list.length, p + ' 没有脚本');
    assert.doesNotThrow(() => new vm.Script(list.map(f => fs.readFileSync(f, 'utf8')).join('\n;\n'), { filename: p }), p);
  }
});
test('网页不引用外网资源（现场没有网络也要能用）', () => {
  for (const f of [...files('public', '.html'), ...files('public/css', '.css')]) assert.doesNotMatch(read(f), /(?:src|href)="https?:|@import|url\(["']?https?:/i, f);
});
test('.bat 用 CRLF 换行，start.sh 用 LF', () => {
  for (const f of ['start.bat', 'build.bat']) assert.doesNotMatch(read(f), /(^|[^\r])\n/, f);
  assert.doesNotMatch(read('start.sh'), /\r/);
});
test('名单、照片、密码、密钥不会进 git', t => {
  const tracked = git('ls-files'); if (tracked === null) return t.skip('没有 git');
  // 测试模版/ 里全是虚构资料，可以进 git
  const bad = tracked.split('\n').filter(f => !f.startsWith('测试模版/') && /^(data|logs|Result|obs|dist)\/|(^|\/)(config\.json|bridge-config\.json|secrets\.h|awards\.enc|awards\.json)$|OBS场景.*\.json$|\.exe$/.test(f)); assert.deepEqual(bad, []);
  for (const f of ['config.json', 'data/awards.json', 'data/photos/001.jpg', 'logs/audit.log', 'Result/x', 'obs/x.json', 'AwardCeremony.exe']) assert.ok(git('check-ignore', '--no-index', f), f + ' 没有被 .gitignore 排除');
});
