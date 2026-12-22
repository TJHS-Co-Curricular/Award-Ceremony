/*
 * 特效 · 背景浮尘：整个舞台底层缓慢飘动的金色微粒（canvas #bg，约 30 fps；省显卡模式 FXC.lite 约 15 fps）。
 * 显示 / 数量：控制端「效果控制」（FXC.dustOn、FXC.dustAmount），改了由 fxconf.js 调 dustBuild() 重建。
 * 提供：dustBuild()
 * 需要：stage.js（SW、SH、PREVIEW）、display/fxconf.js（FXC）、shared/theme.js（thC：主题颜色）
 */
'use strict';

const bg = $('bg').getContext('2d');
let dust = [];
function dustBuild() {
  dust = FXC.dustOn ? Array.from({ length: Math.round((PREVIEW ? 30 : 90 * SW / 1920) * FXC.dustAmount) }, () => ({
    x: Math.random() * SW, y: Math.random() * SH, r: Math.random() * 2.2 + .4,
    vy: -(Math.random() * .25 + .05), vx: (Math.random() - .5) * .15, a: Math.random() * .5 + .1, t: Math.random() * 6.28
  })) : [];
  bg.clearRect(0, 0, SW, SH);
}
dustBuild();
let bgTick = 0;
(function drawBg() {
  requestAnimationFrame(drawBg);
  const step = FXC.lite ? 4 : 2;   // 每几格画一次：2 ≈ 30 fps，省显卡 4 ≈ 15 fps（飘得很慢，看不出差别）
  if (++bgTick % step || !dust.length) return;   // 关掉时不画
  if (REC_SKIP) {   // 导出影片快转：只移动，不画
    for (const d of dust) { d.x += d.vx * 2; d.y += d.vy * 2; d.t += .04; if (d.y < -10 || d.x > SW + 10) { d.y = SH + 10; d.x = Math.random() * SW; } }
    return;
  }
  bg.clearRect(0, 0, SW, SH);
  const col = thC('#f2d48a');   // 主题颜色（shared/theme.js）
  for (const d of dust) {
    d.x += d.vx * step; d.y += d.vy * step; d.t += .02 * step;   // 隔几格画，步长跟着加大，保持原速度
    if (d.y < -10 || d.x > SW + 10) { d.y = SH + 10; d.x = Math.random() * SW; }
    bg.globalAlpha = d.a * (.6 + .4 * Math.sin(d.t));
    bg.fillStyle = col;
    bg.beginPath(); bg.arc(d.x, d.y, d.r, 0, 6.283); bg.fill();
  }
})();
