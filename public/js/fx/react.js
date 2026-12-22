/*
 * 特效 · 收到新的效果设定、画面尺寸改变时要做的事。主线程和后台线程（fx/worker.js）共用同一份。
 * 省显卡模式（FXC.lite，见 display/fxconf.js）：#fx 只用一半像素（柔和的光晕，看不出差别）。
 * 提供：fxPush(next, flags)（新设定；flags.dust = 重建浮尘）、fxSizeCanvases(cw, ch)
 * 需要：dust.js（dustBuild）、SW / SH / FXC / $
 */
'use strict';

// 两个全屏特效画布的像素大小：#bg（浮尘）、#fx（闪光）= 整个舞台
let fxSize = null;
function fxSizeCanvases(cw, ch) {
  fxSize = [cw, ch];
  for (const id of ['bg', 'fx']) {
    const k = id === 'fx' && FXC.lite ? .5 : 1, c = $(id), w = Math.max(2, Math.round(cw * k)), h = Math.max(2, Math.round(ch * k));
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    c.getContext('2d').setTransform(w / SW, 0, 0, h / SH, 0, 0);   // 特效一律用舞台坐标画
  }
}
let fxLiteWas = false;   // 主线程模式时 FXC 已经先被 fxconf.js 换掉，所以自己记
function fxPush(next, flags = {}) {
  const lite = fxLiteWas !== !!next.lite;
  FXC = next; fxLiteWas = !!next.lite;
  if (lite && fxSize) fxSizeCanvases(...fxSize);
  if (flags.dust) dustBuild();
}
// 主线程模式：fit() 第一次调用时这个文件还没载入，这里补一次（导出影片要靠它设好放大倍数）
if (typeof document !== 'undefined') fxSizeCanvases($('bg').width, $('bg').height);
