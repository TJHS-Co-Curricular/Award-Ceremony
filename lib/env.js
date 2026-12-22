/*
 * 运行环境：版本号、文件路径、是否打包成 exe。
 * ⚠ 版本号要和 public/js/control/core.js 的 CLIENT_VERSION、CHANGELOG.md 最新的 ## [x.y] 一起改。
 */
'use strict';
const path = require('path');

const VERSION = '1.99';

// 打包成 .exe（Node 单文件程序）时，数据放在 exe 旁边，网页从 exe 内部读取
let sea = null;
try { sea = require('node:sea'); } catch { /* 普通 node 运行 */ }
const IS_EXE = !!(sea && sea.isSea && sea.isSea());
const ROOT = IS_EXE ? path.dirname(process.execPath) : path.resolve(__dirname, '..');
const CLI = IS_EXE ? path.basename(process.execPath) : 'node server.js';
const DATA_DIR = path.join(ROOT, 'data');
const PHOTO_DIR = path.join(DATA_DIR, 'photos');

module.exports = {
  VERSION, sea, IS_EXE, ROOT, CLI,
  CONFIG_PATH: path.join(ROOT, 'config.json'),
  DATA_DIR,
  PLAIN: path.join(DATA_DIR, 'awards.json'),            // 名单（明文）
  ENC: path.join(DATA_DIR, 'awards.enc'),               // 名单（加密）
  STATE_PATH: path.join(DATA_DIR, 'state.json'),        // 现场进度（不含名字）
  EXSTYLE_PATH: path.join(DATA_DIR, 'export-style.json'), // 图片导出的设计（字号、颜色、粗体等），不含名单
  EBOOK_PATH: path.join(DATA_DIR, 'ebook.json'),
  POSTER_PATH: path.join(DATA_DIR, 'poster.json'),       // 海报导出的设置：每张海报的尺寸、放哪些奖项、标题文字（不含学生名单）         // 电子书（A4 纪念特刊）的设置：封面副标题、集锦照片文件名、编委 / 鸣谢文字（不含学生名单）
  SOC_PATH: path.join(DATA_DIR, 'societies.json'),      // 学会对照表（编号 → 中文名、英文名），图片导出用，不含名单
  PHOTO_DIR,
  CACHE_DIR: path.join(PHOTO_DIR, '_cache'),            // 控制端压缩后的照片（JPEG），存在就优先发给大屏
  FONT_DIR: path.join(DATA_DIR, 'fonts'),               // 上传的自定义字体（大屏和图片导出用）
  // 图片导出的素材图片（奖项名、金银铜）：文件名 = 奖项英文名或中文名。用 data/material/，也认得 data/mterial/
  MATERIAL_DIRS: [path.join(DATA_DIR, 'material'), path.join(DATA_DIR, 'mterial')],
  BG_DIR: path.join(DATA_DIR, 'backgrounds'),           // 大会背景图片（每个屏幕一张 + 所有屏幕一张，JPEG；效果控制「大会背景 = 背景图片」时用）
  LOGO_PATH: path.join(DATA_DIR, 'logo.png'),           // 学校 Logo（叠在大屏每张照片右上角；控制端已缩到长边 ≤ 1024 的 PNG）
  TRACTUS_DIR: path.join(ROOT, 'Tractus', 'app'),       // Tractus HtmlToNdi（NDI 输出用，另外下载；lib/ndi.js）
  PUBLIC_DIR: path.join(ROOT, 'public'),
  LOG_DIR: path.join(ROOT, 'logs'),
  GALLERY_MAX: 20     // 「先一后全」最后全部出现时，每个屏幕最多几张；更多就分页（每按一次下一页）
};
