/* 现场流程 + 公开视图防泄露（不经网络，直接跑服务端代码） */
'use strict';
const test = require('node:test'), assert = require('node:assert/strict'), path = require('path');
const { tempApp, fakeData, secretsOf, leaked } = require('./helper');

const dir = tempApp(), lib = f => require(path.join(dir, 'lib', f));
console.log = () => {};   // 操作记录不用印出来
const rt = lib('runtime'), show = lib('show'), { normalizeData, encryptText, decryptText } = lib('data'), { doAction } = lib('actions'), { publicView, controlView } = lib('views');
const { armGuest, disarmGuest, guestActive } = lib('guest'), { autoView } = lib('autoplay');
rt.cfg = { host: '127.0.0.1', port: 1, displayKey: 'd', guestKey: 'g', screens: [] };
lib('fx').loadFx();

const act = (action, more) => doAction({ action, ...more }, '测试');
function reset(data = fakeData()) {
  rt.data = normalizeData(data); rt.history.length = 0;
  act('resetProgress'); rt.history.length = 0; disarmGuest();
}
const check = why => assert.deepEqual(leaked(publicView(), rt.state), [], why);
// 从奖项标题开始一直按「下一步」，记下每一步的 [人数, 阶段, 页]，直到离开这个奖项
function walk(id) {
  act('title', { awardId: id }); check('奖项标题');
  const steps = [];
  for (let i = 0; i < 80; i++) { act('next'); check(`${id} 第 ${i + 1} 下`); if (rt.state.awardId !== id || rt.state.mode !== 'reveal') return steps; steps.push([rt.state.revealed, rt.state.phase || '', rt.state.page || 0]); }
  throw new Error('按了 80 下还没播完：' + id);
}

test('逐一揭晓：一次出现一位', () => { reset(); assert.deepEqual(walk('one'), [[1, '', 0], [2, '', 0], [3, '', 0]]); });
test('一次全部揭晓：按一下全部出现', () => { reset(); assert.deepEqual(walk('all'), [[4, '', 0]]); });
test('入围揭晓：入围者一起出现，再按一下揭晓得主（用户定 2026-11-17）', () => {
  reset(); assert.deepEqual(walk('nom'), [[4, '', 0], [4, 'winner', 0]]);
  act('title', { awardId: 'nom' }); act('next');
  assert.equal(publicView().award.winnerIndex, undefined, '得主揭晓前不可以知道是第几位');
  act('next'); assert.equal(publicView().award.winnerIndex, 2);
});
test('入围揭晓没有标得主：当成逐一揭晓', () => {
  const d = fakeData(); delete d.awards.find(a => a.id === 'nom').winners[2].win; reset(d);
  assert.deepEqual(walk('nom').map(s => s[0]), [1, 2, 3, 4]);
});
test('先一后全：逐一单独出现，最后分页全部出现，每页最多 20 位', () => {
  reset(); const s = walk('fa');
  assert.deepEqual(s.slice(0, 23).map(x => x[0]), Array.from({ length: 23 }, (_, i) => i + 1));
  assert.deepEqual(s.slice(23), [[23, 'all', 0], [23, 'all', 1]]);
});
test('先一后全分组：每 3 位出一次合集，最后不满一组照样成一组（用户定 2026-11-17）', () => {
  reset(); assert.deepEqual(walk('chunk'), [[1, '', 0], [2, '', 0], [3, '', 0], [3, 'all', 0], [4, '', 0], [5, '', 0], [6, '', 0], [6, 'all', 1], [7, '', 0], [7, 'all', 2]]);
});
test('分组奖项「直接全部揭晓」：全部一起出现，不只出最后一组（用户 2026-11-22）', () => {
  reset(); act('revealAll', { awardId: 'chunk' });
  const v = publicView(); assert.deepEqual([v.award.view.from, v.award.view.to, v.award.view.pages], [0, 7, 1]);
});

test('整场按「下一步」：先大类、再分类、再奖项；全部公布后回到待机；没有一步泄露', () => {
  reset(); const seen = [];
  for (let i = 0; i < 200; i++) {
    act('next'); check(`整场第 ${i + 1} 下`);
    const s = rt.state; if (s.mode !== 'reveal') seen.push(`${s.mode}:${s.awardId}`);
    if (s.mode === 'standby') break;
  }
  assert.deepEqual(seen, ['section:one', 'group:one', 'title:one', 'title:all', 'group:nom', 'title:nom', 'section:fa', 'title:fa', 'title:chunk', 'title:note', 'standby:null']);
  assert.equal(rt.state.doneIds.length, 6);
});
test('随机乱按 1500 下：任何时候都没有未揭晓的资料（固定顺序，可以重现）', () => {
  reset(); let r = 20261222; const rnd = n => { r = (Math.imul(r, 1103515245) + 12345) >>> 0; return (r >>> 8) % n; };
  const ids = ['one', 'all', 'nom', 'fa', 'chunk', 'note', undefined], names = ['next', 'next', 'next', 'next', 'undo', 'title', 'group', 'section', 'photo', 'revealAll', 'standby', 'blackout', 'message', 'markPending', 'resetProgress'];
  let ran = 0, shown = 0;
  for (let i = 0; i < 1500; i++) {
    const a = names[rnd(names.length)];
    try { act(a, { awardId: ids[rnd(ids.length)], text: '测试消息', of: ['', 'section', 'group'][rnd(3)] }); ran++; } catch { /* 当时不能做的操作（没有大类、没有可撤销的……） */ }
    check(`第 ${i + 1} 下 ${a}`); if (secretsOf(JSON.stringify(publicView())).size) shown++;
  }
  assert.ok(ran > 1000 && shown > 150, `有效操作太少，测试没有意义：${ran} / ${shown}`);
});
test('已揭晓的资料确实有送出去（不然上面的检查等于没查）', () => {
  reset(); act('title', { awardId: 'one' }); act('next');
  const v = publicView(); assert.equal(v.winners.length, 1); assert.equal(v.winners[0].name, '密one-0密名'); assert.equal(v.award.total, 3);
});
test('备注是图片文件名：只给网址，不给文件名（用户定 2026-11-18）', () => {
  reset(); act('title', { awardId: 'note' }); act('next');
  const w = publicView().winners[0]; assert.equal(w.detail, undefined); assert.match(w.notePic, /^\/media\/photo\?a=note&i=0&n=1/); assert.equal(w.idCard, true);
});

test('撤销：回到上一步，画面上的人也跟着收回', () => {
  reset(); act('title', { awardId: 'one' }); act('next'); act('next'); act('undo');
  assert.equal(rt.state.revealed, 1); check('撤销后'); assert.equal(publicView().winners.length, 1);
});
test('名单改少了：揭晓人数跟着减少；奖项删了就回到待机', () => {
  reset(); act('title', { awardId: 'one' }); act('next'); act('next'); act('next');
  const d = fakeData(); d.awards[0].winners.length = 2; rt.data = normalizeData(d); show.sanitizeState(); assert.equal(rt.state.revealed, 2);
  d.awards.shift(); rt.data = normalizeData(d); show.sanitizeState(); assert.equal(rt.state.mode, 'standby');
});
test('嘉宾授权：只对当前奖项有效，揭晓完、换奖项、黑屏都不能按', () => {
  reset(); assert.throws(() => act('guestArm'), /请先公布/);
  act('title', { awardId: 'all' }); act('guestArm'); assert.equal(guestActive(), true);
  act('blackout'); assert.equal(guestActive(), false); act('blackout'); assert.equal(guestActive(), true);
  act('next'); assert.equal(guestActive(), false, '揭晓完自动收回');
  act('title', { awardId: 'one' }); act('guestArm'); act('title', { awardId: 'fa' }); assert.equal(guestActive(), false, '换奖项自动收回');
  armGuest(show.findAward('one'), '测试'); assert.equal(guestActive(), false, '授权的不是现在这个奖项');
});
test('自动播放：时间到自己揭晓下一位；手动操作就停止', async () => {
  reset(); act('title', { awardId: 'one' }); act('autoStart', { interval: 1, scope: 'award' });
  await new Promise(r => setTimeout(r, 1300)); assert.equal(rt.state.revealed, 1); assert.equal(autoView().on, true);
  act('standby'); assert.equal(autoView().on, false);
});
test('控制端视图有完整名单；未知操作会报错', () => {
  reset(); assert.equal(controlView().awards.length, 6); assert.throws(() => act('不存在'), /未知操作/);
});

test('名单整理：每个奖项只留 1 位得主、没名字的去掉、照片不能带路径、编号不重复', () => {
  const d = normalizeData({ awards: [{ id: 'x', winners: [{ name: '甲', win: true, photo: '../../config.json' }, { name: '' }, { name: '乙', win: true }] }, { id: 'x', revealMode: '乱写', chunk: 99, winners: [] }] });
  assert.deepEqual(d.awards[0].winners, [{ name: '甲', photo: 'config.json', win: true }, { name: '乙' }]);
  assert.notEqual(d.awards[1].id, 'x'); assert.equal(d.awards[1].revealMode, 'one'); assert.equal(d.awards[1].chunk, undefined);
});
test('年份：加在大类和分类前面，旧年份换掉，「年度」不算年份，奖项名不加（用户定 2026-11-22）', () => {
  const a = (section, group, year = 2027) => { const x = normalizeData({ event: { year }, awards: [{ section, group, title: '2026 奖' }] }).awards[0]; return [x.section, x.group, x.title]; };
  assert.deepEqual(a('2026年 服务', '2026 学术'), ['2027 服务', '2027 学术', '2026 奖']);
  assert.deepEqual(a('2026 年 服务', '2026年度奖'), ['2027 服务', '2027 年度奖', '2026 奖']);
  assert.deepEqual(a('2026 服务', '', ''), ['2026 服务', '', '2026 奖']);
});
test('名单加密：口令对才解得开，密文里看不到名字', () => {
  const t = JSON.stringify(fakeData()), e = encryptText(t, '口令一二三'); assert.equal(secretsOf(e).size, 0);
  assert.equal(decryptText(e, '口令一二三'), t); assert.throws(() => decryptText(e, '口令一二四'));
});
