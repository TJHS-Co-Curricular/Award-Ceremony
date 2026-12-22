/*
 * 大屏 · 效果设定：控制端「效果控制」分页调的值（服务端 data/fx.json，经公开视图 v.fx 推来）。
 * 本屏幕用：默认值 ← 所有屏幕的设定 ← 本屏幕（网址 name=，去掉 OBS / NDI 版的「·OBS」「·NDI」）单独的设定 ← 控制端预览的暂时设定。
 * 值改了马上生效：交给 fxPush()（fx/react.js；后台线程模式由 fx/host.js 转达），需要重建的特效会在下一帧重建，不用刷新页面。
 * 提供：FXC（目前生效的设定）、fxSet(v.fx)、fxPreviewSet(obj)（控制端预览窗口专用）
 * 需要：stage.js（qs、$）、shared/theme.js（themeApply）；调用时才用到 fx/react.js 或 fx/host.js（fxPush）、render.js
 */
'use strict';

const FX_DEF = {
  thMain: '#d9b25f', thHi: null, thLo: null, thBg: '#07060c',   // 主题颜色（shared/theme.js；null = 跟着主色）
  bgMode: 'fx',   // 大会背景：fx 程序画的 / image 背景图片 / clear 透明（display/bgimg.js）
  dustOn: true, dustAmount: 1,
  flashOn: true, flashPeak: .42, flashAmount: 1,
  cascadeMs: 600, photoUp: .25,
  gpuMode: 'auto',   // 显卡负担：auto 自动（内置显卡用省显卡模式）/ full 完整 / lite 省显卡
  renewMin: 3, renewReveals: 5,   // 外壳（shell.js）每隔几分钟 / 每揭晓几次，在后台换新一次画面，释放显卡内存
  logoOn: true, logoSize: .16, logoMargin: .025, logoOpacity: 1,   // 照片右上角的学校 Logo（大小、边距 = 照片宽度的比例）
  sLogoOn: true, sLogoSize: .15, sLogoMargin: .025, sLogoOpacity: 1   // 画面左上角的学校 Logo（大小、边距 = 画面高度的比例）
};
const FX_SCREEN = (qs.get('name') || '').replace(/·(OBS|NDI)$/, '');
let FXC = { ...FX_DEF }, fxSrv = null, fxLocal = null;
/* 省显卡模式（维护者 2026-12-22：学校的电脑多数只有 Intel 核显）：
 * 画面上只要有一样东西在动，显卡就要把整个大画面重新合成一次，核显最吃力的就是这个。
 * 所以 FXC.lite 时：金字流光、照片光点、光束不动，浮尘约 15 fps，闪光画布用一半像素，出场动画不用模糊（样式见 display.css 的 html.lite）。
 * 自动 = 看浏览器实际用哪张显卡；导出影片永远用完整效果。 */
let GPU_NAME = null;
function gpuName() {
  if (GPU_NAME != null) return GPU_NAME;
  GPU_NAME = '';
  try {
    const g = mkCanvas().getContext('webgl'), e = g?.getExtension('WEBGL_debug_renderer_info');
    GPU_NAME = String((e && g.getParameter(e.UNMASKED_RENDERER_WEBGL)) || '');
    g?.getExtension('WEBGL_lose_context')?.loseContext();   // 只问名字，马上还回去
  } catch {}
  return GPU_NAME;
}
// 内置显卡：Intel（Arc 除外）、AMD「Radeon … Graphics」；没有显卡加速（软件画）也算；认不出来 = 完整效果
const gpuWeak = n => /Intel/i.test(n) ? !/Arc/i.test(n) : /Radeon.*Graphics|SwiftShader|Basic Render|llvmpipe/i.test(n);
const fxLite = mode => !RECORD && (mode === 'lite' || (mode !== 'full' && gpuWeak(gpuName())));
const fxRebuild = { t: 0, dust: false };

function fxSet(fx) { if (JSON.stringify(fx) === JSON.stringify(fxSrv)) return; fxSrv = fx; fxUpdate(); }
function fxPreviewSet(obj) { fxLocal = obj && typeof obj === 'object' ? obj : null; fxUpdate(); }
function fxUpdate() {
  const old = FXC, next = { ...FX_DEF, ...(fxSrv?.all || {}), ...(fxSrv?.screens?.[FX_SCREEN] || {}), ...(fxLocal || {}) };
  next.lite = fxLite(next.gpuMode);
  document.documentElement.classList.toggle('lite', next.lite);
  FXC = next;
  const ch = (...ks) => ks.some(k => old[k] !== next[k]);
  // 需要重建的：等滑杆停下来 0.4 秒再重建一次（拖动时不会连续重建几十次）
  if (ch('thMain') && typeof exSpkSet === 'function') exSpkSet();   // 照片卡左边的闪光光点（display/exstyle.js）
  if (ch('dustOn', 'dustAmount')) fxRebuild.dust = true;
  fxPush(next);   // 新的值马上交给特效（亮度、闪光……不用重建的立即生效）
  const go = () => {
    if (fxRebuild.dust) fxPush(FXC, { dust: true });
    fxRebuild.dust = false;
  };
  clearTimeout(fxRebuild.t);
  if (RECORD) go(); else fxRebuild.t = setTimeout(go, 400);   // 导出影片：马上重建（之后时间由导出程序控制）
  themeApply(next);   // 主题颜色：只是 CSS 变量，马上生效
  const rs = document.documentElement.style;   // 照片 Logo：只是 CSS 变量，改了马上生效，不用重画照片
  rs.setProperty('--logo-k', next.logoSize); rs.setProperty('--logo-m', next.logoMargin); rs.setProperty('--logo-o', next.logoOpacity);
  document.documentElement.classList.toggle('nologo', !next.logoOn);
  rs.setProperty('--slogo-k', next.sLogoSize); rs.setProperty('--slogo-m', next.sLogoMargin); rs.setProperty('--slogo-o', next.sLogoOpacity);
  document.documentElement.classList.toggle('noslogo', !next.sLogoOn);
  if (ch('bgMode') && typeof bgApply === 'function') bgApply();   // 大会背景（display/bgimg.js）
  if (ch('photoUp') && cur.mode === 'photo') photoShift();
}
