/* 从 Excel 批量导入名单；以及浏览器和服务端各写一份的规则要一致 */
'use strict';
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), path = require('path');
const { ROOT, tempApp, loadControl } = require('./helper');
const C = loadControl(), dir = tempApp(), tab = rows => rows.map(r => r.join('\t')).join('\n');

test('有表头：列的顺序可以随意', () => {
  const [a] = C.importText(tab([['姓名', '奖项英文', '奖项', '学号', '班级', '分类', '分类英文', '大类', '备注', '照片', '学会编号', '所属部门'], ['测试甲', 'Best', '最佳奖', '000000000001', '高一', '学术', 'ACADEMIC', '服务', '说明', '001.jpg', 'A01', '联课处']]));
  assert.deepEqual([a.title, a.subtitle, a.group, a.groupSub, a.section, a.dept], ['最佳奖', 'Best', '学术', 'ACADEMIC', '服务', '联课处']);
  assert.deepEqual(a.winners, [{ name: '测试甲', cls: '高一', sid: '000000000001', soc: 'A01', detail: '说明', photo: '001.jpg' }]);
});
test('没有表头：奖项 | 学会 | 姓名 | 班级 | 学号 | 照片 | 备注', () => {
  const [a] = C.importText(tab([['最佳奖', 'A01', '测试甲', '高一', '01', '001.jpg', '说明']]));
  assert.deepEqual(a.winners, [{ name: '测试甲', cls: '高一', sid: '01', soc: 'A01', detail: '说明', photo: '001.jpg' }]);
});
test('备注写图片文件名：当备注图片，不盖掉照片', () => {
  const [a] = C.importText(tab([['奖项', '姓名', '照片', '备注'], ['奖', '测试甲', '007.jpg', '007-备注.jpg']]));
  assert.deepEqual(a.winners, [{ name: '测试甲', detail: '007-备注.jpg', photo: '007.jpg' }]);
});
test('照片栏空着或没有照片栏：备注的图片照样是备注图片（维护者 2026-12-22）', () => {
  assert.deepEqual(C.importText(tab([['奖项', '姓名', '照片', '备注'], ['奖', '测试甲', '', '007-备注.jpg'], ['奖', '测试乙', '', '文字备注'], ['奖', '测试丙', '003.jpg', '']]))[0].winners,
    [{ name: '测试甲', detail: '007-备注.jpg' }, { name: '测试乙', detail: '文字备注' }, { name: '测试丙', photo: '003.jpg' }]);
  assert.deepEqual(C.importText(tab([['奖项', '姓名', '备注'], ['奖', '测试甲', '007-备注.jpg']]))[0].winners, [{ name: '测试甲', detail: '007-备注.jpg' }]);
});
test('多行备注（Excel 格子里有换行）不会拆成两位', () => {
  const [a] = C.importText('奖项\t姓名\t备注\n奖\t测试甲\t"第一行\n第二行"\n奖\t测试乙\t');
  assert.deepEqual(a.winners, [{ name: '测试甲', detail: '第一行\n第二行' }, { name: '测试乙' }]);
});
test('团体只填学会：用学会当名字；缺奖项或姓名的行跳过并告诉用户', () => {
  const [a, ...more] = C.importText(tab([['奖项', '学会', '姓名', '类型'], ['奖', '测试学会', '', '团体'], ['奖', '', '', ''], ['', '', '测试乙', '']]));
  assert.equal(more.length, 0); assert.deepEqual(a.winners, [{ name: '测试学会', soc: '测试学会', type: 'team' }]); assert.match(C.toast(), /跳过 2 行/);
});
test('揭晓方式：看得懂各种写法，分组人数也读得到；写错会提示', () => {
  const mode = t => { const [a] = C.importText(tab([['奖项', '姓名', '揭晓方式'], ['奖', '测试甲', t], ['奖', '测试乙', '']])); return a.revealMode + (a.chunk || ''); };
  for (const [t, want] of [['逐一揭晓', 'one'], ['先一后全', 'firstall'], ['先一后全 每5位一组', 'firstall5'], ['一次全部揭晓', 'all'], ['入围揭晓', 'nominee'], ['先一後全/3', 'firstall3']]) assert.equal(mode(t), want, t);
  mode('乱写'); assert.match(C.toast(), /看不懂/);
});
test('没写揭晓方式：标了得主 = 入围揭晓；超过 6 位 = 一次全部；其余逐一', () => {
  const rows = n => Array.from({ length: n }, (_, i) => ['奖', '测试' + i, '']);
  const mode = r => C.importText(tab([['奖项', '姓名', '得主'], ...r]))[0].revealMode;
  assert.equal(mode(rows(6)), 'one'); assert.equal(mode(rows(7)), 'all'); assert.equal(mode([...rows(2), ['奖', '测试丙', '得主']]), 'nominee');
});
test('追加：开头年份不同也并进同一个奖项；替换全部：沿用原本的编号（维护者 2026-11-22）', () => {
  const old = [{ id: 'keep', section: '2026 服务', group: '2026 学术', title: '奖', revealMode: 'firstall', winners: [{ name: '旧' }] }];
  const text = tab([['大类', '分类', '奖项', '姓名'], ['2027年 服务', '2027 学术', '奖', '测试甲']]);
  const add = C.importText(text, old); assert.equal(add.length, 1); assert.deepEqual(add[0].winners.map(w => w.name), ['旧', '测试甲']); assert.equal(add[0].revealMode, 'firstall');
  const rep = C.importText(text, old, true); assert.equal(rep[0].id, 'keep'); assert.deepEqual(rep[0].winners.map(w => w.name), ['测试甲']);
});
test('同组一起改名：只找相邻同名的奖项，分类还要同一个大类（维护者 2026-12-22）', () => {
  const L = [['A', 'x'], ['A', 'x'], ['B', 'x'], ['B', 'x'], ['A', 'y'], ['A', 'y'], ['', ''], ['', '']].map(([section, group]) => ({ section, group }));
  const run = (i, key, was) => JSON.parse(C.run(`JSON.stringify(sameRun(${JSON.stringify(L)}, ${i}, '${key}', '${was}'))`));
  assert.deepEqual(run(1, 'section', 'A'), [0]);      // 后面隔开的 A 不是同一组
  assert.deepEqual(run(2, 'group', 'x'), [3]);        // 大类 A 里的 x 是另一组
  L[4].section = '新名'; assert.deepEqual(run(4, 'section', 'A'), [5]);   // 这一个已经改了，用旧名找
  assert.deepEqual(run(6, 'section', ''), []);        // 原本没填 = 没有同组
});
test('奖项编辑的名单文字：转出去再读回来完全一样', () => {
  const ws = [{ name: '测试甲', cls: '高一', sid: '01', soc: 'A01', detail: '第一行\n第"二"行', photo: '1.jpg', win: true }, { name: '测试学会', type: 'team' }, { name: '测试乙', detail: '007.jpg' }];
  assert.deepEqual(JSON.parse(C.run(`JSON.stringify(textToWinners(winnersToText(${JSON.stringify(ws)})))`)), ws);
});

/* ---- 两边各有一份的规则 */
test('学会对照：控制端和服务端查出来一样', () => {
  const { socOf, saveSoc } = require(path.join(dir, 'lib/societies.js')), names = ['A01', 'a 01', '学长团', 'A01 学长团', 'Z9 图书馆', '没有这个', '', '图书馆Library', '图书馆'];
  const same = () => { for (const soc of names) assert.deepEqual(JSON.parse(C.run(`JSON.stringify(socOf({ soc: ${JSON.stringify(soc)} }))`)), socOf({ soc }), soc); };
  same();   // 没有对照表
  const list = saveSoc([{ code: 'A01', zh: '学长团', en: 'Prefects' }, { code: 'B02 图书馆 Library', zh: '', en: '' }]); C.run(`SOC = ${JSON.stringify(list)}`);
  assert.deepEqual(socOf({ soc: 'A01 学长团' }), ['学长团', 'Prefects']); same();
});
test('学生证照片（-ID）、备注图片、开头年份：几个文件写的规则一样', () => {
  const src = f => fs.readFileSync(path.join(ROOT, f), 'utf8'), pick = (f, re) => { const m = src(f).match(re); assert.ok(m, `${f} 找不到规则（改了写法？请更新这个测试）`); return m[1]; };
  assert.equal(pick('lib/views.js', /ID_PHOTO = (\/.*?\/i);/), pick('public/js/shared/idphoto.js', /=> (\/.*?\/i)\.test/));
  const note = [pick('lib/views.js', /NOTE_PIC = \/(.*?)\/i;/), pick('lib/media.js', /notePic = w => \/(.*?)\/i\.test/), pick('public/js/control/ebook.js', /ebNotePic = [^\n]*?return \/(.*?)\/i\.test/)].map(s => s.replace(/\\([/])/g, '$1'));
  assert.equal(new Set(note).size, 1, note.join('\n'));
  assert.equal(pick('lib/data.js', /YEAR_RE = (\/.*?\/);/), pick('public/js/control/import.js', /impKey = [^\n]*?replace\((\/.*?\/), ""\)/));
});
