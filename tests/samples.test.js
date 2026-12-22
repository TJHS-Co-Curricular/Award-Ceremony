/* 测试模版/ 和 docs/awards-template.json：跟得上目前版本，照片齐全，几份资料内容一致 */
'use strict';
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), path = require('path');
const { ROOT, tempApp, loadControl } = require('./helper');
const { normalizeData } = require(path.join(tempApp(), 'lib/data.js')), C = loadControl();
const T = path.join(ROOT, '测试模版'), FULL = path.join(T, '完整测试配置');
const read = f => fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, ''), json = f => JSON.parse(read(f)), noId = L => L.map(({ id, ...a }) => a);
const tsv = f => normalizeData({ awards: C.importText(read(f)) }).awards, full = json(path.join(FULL, 'data/awards.json'));

test('空模版：格式是目前版本、奖项编号不重复、没有任何得奖者', () => {
  const t = json(path.join(ROOT, 'docs/awards-template.json')); assert.deepEqual(normalizeData(t), t);
  assert.ok(t.awards.length > 0); assert.equal(t.awards.reduce((n, a) => n + a.winners.length, 0), 0);
});
test('完整测试配置：格式是目前版本，涵盖每一种揭晓方式和版式', () => {
  assert.deepEqual(normalizeData(full), full); const W = full.awards.flatMap(a => a.winners);
  for (const m of ['one', 'all', 'firstall', 'nominee']) assert.ok(full.awards.some(a => a.revealMode === m), m);
  for (const [why, ok] of [['分组', full.awards.some(a => a.chunk)], ['超过一页', full.awards.some(a => a.revealMode === 'firstall' && a.winners.length > 20)], ['部门', full.awards.some(a => a.dept)], ['团体', W.some(w => w.type === 'team')],
    ['学生证', W.some(w => /-ID\.jpg$/.test(w.photo || ''))], ['备注图片', W.some(w => /\.png$/.test(w.detail || ''))], ['没照片', W.some(w => !w.photo)]]) assert.ok(ok, '没有：' + why);
  for (const a of full.awards) if (a.revealMode === 'nominee') assert.equal(a.winners.filter(w => w.win).length, 1, a.title);
});
test('照片都在，学会编号都查得到', () => {
  const soc = new Set(json(path.join(FULL, 'data/societies.json')).list.map(x => x.code)), have = new Set(fs.readdirSync(path.join(FULL, 'data/photos')));
  const all = [full.awards, ...['测试模版-批量导入.tsv', '入围揭晓模版-批量导入.tsv'].map(f => tsv(path.join(T, f)))].flat();
  for (const w of all.flatMap(a => a.winners)) { for (const f of [w.photo, w.detail]) if (/^[^\n]+\.(jpg|png)$/.test(f || '')) assert.ok(have.has(f), f); if (w.soc) assert.ok(soc.has(w.soc), w.soc); }
});
test('批量导入版和 awards.json 完全一样；编辑器格式和批量导入版一样', () => {
  assert.deepEqual(noId(tsv(path.join(FULL, '完整测试配置-批量导入.tsv'))), noId(full.awards));
  for (const n of ['测试模版', '入围揭晓模版']) {
    const want = tsv(path.join(T, n + '-批量导入.tsv')).map(a => a.winners);
    const got = read(path.join(T, n + '-编辑器格式.txt')).split(/^=====.*=====$/m).slice(1).map(s => JSON.parse(C.run(`JSON.stringify(textToWinners(${JSON.stringify(s)}))`)));
    assert.deepEqual(normalizeData({ awards: got.map(winners => ({ winners })) }).awards.map(a => a.winners), want, n);
  }
});
