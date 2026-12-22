/*
 * 控制端 · 屏幕输出（现场控制右栏，维护者定 2026-12-22）：每个输出屏幕一行，只放现场会按的 —— NDI 开关、打开 / 全屏 / 关闭；
 * 设一次就好的（目标屏、检测、地址、OBS、已连接清单）收在「输出设置」里（维护者 2026-12-22：原本太杂）。
 * 「打开」= 在这台电脑开输出页窗口，自动移到目标屏，再按「全屏」；「NDI」= 服务端在后台开关 Tractus（lib/ndi.js，V.ndi）。
 * 检测这台电脑接了哪些屏幕用浏览器的 getScreenDetails()：只有 http://127.0.0.1 打开控制端才能用（浏览器规定），
 *   从别的电脑（内网 IP）打开时退回旧做法：开一个小窗口，自己拖过去、按 F 全屏。
 * 提供：renderScreens()、screenUrl()、scrInit()
 */
"use strict";

const SCR_CAN = window.isSecureContext && "getScreenDetails" in window;
// 不能检测的原因（窗口照样可以打开，只是要自己拖）
const SCR_WHY = (window.isSecureContext ? "这个浏览器不能检测屏幕，请用 Chrome 或 Edge" : "请在接大屏的电脑用 http://127.0.0.1 打开控制端，才能选屏幕") + "。现在按「打开」后，要自己把窗口拖到大屏、按 F 全屏";
let scrInfo = null;            // ScreenDetails（没有检测 / 没有授权 = null）
const scrWin = new Map();      // 屏幕名 → 打开的输出页窗口
let scrSig = "";               // 上次画的内容：没有变就不重画（不然选单会自己收起来）

const screenUrl = (u, sc) => `${u.display}&res=${sc.width}x${sc.height}&name=${encodeURIComponent(sc.name)}`;
const scrList = () => (V?.screens?.length ? V.screens : [{ name: "输出页", width: 1920, height: 1080 }]);
// 实际像素（Windows 有缩放时 width 是缩放后的）
const scrPx = (d) => [Math.round(d.width * d.devicePixelRatio), Math.round(d.height * d.devicePixelRatio)];
const scrKey = (d) => `${d.label}|${d.left},${d.top}`;
const scrName = (d, i) => `屏幕 ${i + 1} · ${scrPx(d).join("×")}${d.isPrimary ? " · 主显示器" : ""}${d.label ? ` · ${d.label}` : ""}`;
const scrOpen = (name) => { const w = scrWin.get(name); if (w && !w.closed) return w; scrWin.delete(name); return null; };

// 每个输出放哪一块屏幕：自己选的优先；自动 = 先找分辨率一样的，再照顺序用控制端以外的屏幕；都没有 = null
function scrTargets() {
  const all = scrInfo ? [...scrInfo.screens] : [], out = new Map(), used = new Set([scrInfo?.currentScreen]);
  const put = (sc, d) => { out.set(sc.name, d); used.add(d); };
  const list = scrList();
  for (const sc of list) { const k = store.get("ac_scr_" + sc.name), d = k && all.find((x) => scrKey(x) === k); if (d) put(sc, d); }
  for (const same of [true, false]) for (const sc of list) {
    if (out.has(sc.name)) continue;
    const d = all.find((x) => !used.has(x) && (!same || scrPx(x).join() === `${sc.width},${sc.height}`));
    if (d) put(sc, d);
  }
  return out;
}

async function scrDetect(quiet) {
  if (!SCR_CAN) return quiet || toast(SCR_WHY, true);
  try {
    if (!scrInfo) {
      scrInfo = await window.getScreenDetails();
      scrInfo.addEventListener("screenschange", () => { scrSig = ""; renderScreens(); });
    }
    if (!quiet) toast(`检测到 ${scrInfo.screens.length} 块屏幕`);
  } catch { if (!quiet) toast("浏览器没有允许检测屏幕：请点网址左边的图标，允许「窗口管理」", true); }
  scrSig = ""; renderScreens();
}
// 在每块屏幕上轮流显示编号（同一个小窗口移过去，浏览器一次只让开一个窗口）
async function scrIdentify() {
  if (!scrInfo) return scrDetect();
  const at = (d) => [Math.round(d.availLeft + d.availWidth / 2 - 210), Math.round(d.availTop + d.availHeight / 2 - 150)];
  const list = [...scrInfo.screens], [x, y] = at(list[0]);
  const w = window.open("about:blank", "award_identify", `popup,width=420,height=300,left=${x},top=${y}`);
  if (!w) return toast("浏览器拦截了弹出窗口，请允许本站弹窗", true);
  w.document.title = "识别屏幕";
  w.document.body.style.cssText = "margin:0;height:100vh;display:grid;place-content:center;text-align:center;background:#12151c;color:#f2c94c;font:700 130px/1 sans-serif";
  for (const [i, d] of list.entries()) {
    if (w.closed) return;
    w.moveTo(...at(d));
    w.document.body.replaceChildren(el("div", {}, i + 1), el("div", { style: "font-size:22px;margin-top:18px;color:#fff" }, scrPx(d).join("×")));
    await new Promise((r) => setTimeout(r, 1800));
  }
  w.close();
}

async function scrToggle(sc) {
  const w = scrOpen(sc.name);
  if (w) { w.close(); scrWin.delete(sc.name); scrSig = ""; log(`关闭输出窗口：${sc.name}`); return renderScreens(); }
  if (SCR_CAN && !scrInfo) await scrDetect(true);   // 第一次按「打开」：浏览器会问一次能不能管理窗口
  const d = scrTargets().get(sc.name);
  const box = d ? `left=${d.availLeft},top=${d.availTop},width=${d.availWidth},height=${d.availHeight}`
    : `left=40,top=40,width=${Math.min(sc.width, screen.availWidth)},height=${Math.min(sc.height, screen.availHeight)}`;
  const nw = window.open(screenUrl({ display: `/display?k=${encodeURIComponent(V.displayKey)}` }, sc), "award_" + sc.name, "popup," + box);
  if (!nw) return toast("窗口没有打开：请再按一次；还是不行就允许本站弹窗", true);
  scrWin.set(sc.name, nw); scrSig = "";
  log(`打开输出窗口：${sc.name}${d ? "" : "（请自己拖到大屏，按 F 全屏）"}`);
  renderScreens();
}
// 全屏：把「这一下点击」的全屏权限转给输出窗口（shell.js 收；Chrome / Edge 104+）。
// 不能跟「打开」合成一下：浏览器规定一次点击只能用来开窗口或全屏其中一件事
function scrFull(name) {
  const w = scrOpen(name);
  if (!w) return;
  try { w.postMessage("award-fullscreen", { targetOrigin: location.origin, delegate: "fullscreen" }); } catch { /* 旧版浏览器：下面提示 */ }
  setTimeout(() => { let ok = false; try { ok = !!w.document.fullscreenElement; } catch {} if (!ok) toast("没有全屏成功，请在输出窗口按 F", true); }, 1200);
}

async function scrNdi(sc, on) {
  try { await api("POST", "/api/control/ndi", { screen: sc.name, on }); log(`NDI ${on ? "开启" : "关闭"}：${sc.name}`); }
  catch (e) { toast(e.message, true); }
}
async function scrCloseAll() {
  if (!confirm("关闭全部输出窗口和 NDI？\n大屏会马上没有画面。")) return;
  for (const [n] of [...scrWin]) scrOpen(n)?.close();
  scrWin.clear(); scrSig = ""; renderScreens();
  try { await api("POST", "/api/control/ndi", { on: false }); log("全部输出已关闭"); } catch (e) { toast(e.message, true); }
}

const SCR_NDI = { off: ["NDI", "按一下开始输出 NDI（不用 OBS）"], starting: ["NDI…", "启动中，约 10 秒；再按一下取消"], on: ["NDI", "正在输出 NDI，按一下停止"], error: ["NDI !", "出错了，按一下再试一次"] };
function renderScreens() {
  if (!V) return;
  const list = scrList(), ndi = new Map((V.ndi?.list || []).map((x) => [x.screen, x])), target = scrTargets();
  const linked = (sc) => V.displays.some((d) => [`${sc.name}（`, `${sc.name}·OBS（`, `${sc.name}·NDI（`].some((p) => d.startsWith(p)));
  const sig = JSON.stringify([list, V.ndi, V.urls, V.displayKey, list.map((s) => [linked(s), !!scrOpen(s.name)])]);
  if (sig === scrSig) return;
  scrSig = sig;

  // 平时看到的：一个屏幕一行，只放现场会按的
  let any = false;
  $("scrRows").replaceChildren(...list.map((sc) => {
    const n = ndi.get(sc.name) || { state: "off", err: "" }, [txt, tip] = SCR_NDI[n.state], open = scrOpen(sc.name), ok = linked(sc);
    if (open || n.state !== "off") any = true;
    const nb = V.ndi?.ready ? el("button", { class: "ndi ndi-" + n.state, title: tip, onclick: () => scrNdi(sc, !["starting", "on"].includes(n.state)) }, txt) : null;   // 没有装 Tractus 就不显示
    return el("div", { class: "scr" },
      el("div", { class: "h" }, el("span", { class: "dot" + (ok ? " ok" : " idle"), title: ok ? "已连接" : "没有输出页连上" }), el("b", { title: `${sc.width}×${sc.height}` }, sc.name), nb,
        open ? el("button", { onclick: () => scrFull(sc.name) }, "全屏") : null,
        el("button", { title: open ? "关闭输出窗口" : "在这台电脑打开输出窗口", onclick: () => scrToggle(sc) }, open ? "关闭" : "打开")),
      n.state === "error" ? el("div", { class: "e" }, n.err) : null);
  }));
  $("bScrOff").classList.toggle("hidden", !any);

  // 「输出设置」里面：设一次就好的
  const all = scrInfo ? [...scrInfo.screens] : [];
  $("scrFound").textContent = scrInfo ? `检测到 ${all.length} 块屏幕` : SCR_CAN ? "按「检测屏幕」后才能选" : SCR_WHY;
  $("bScrFind").disabled = !SCR_CAN;
  $("bScrId").disabled = !scrInfo;
  $("scrPick").replaceChildren(...list.map((sc) => {
    const k = store.get("ac_scr_" + sc.name), saved = all.some((x) => scrKey(x) === k) ? k : "", d = target.get(sc.name);
    const pick = el("select", { onchange: (e) => { store.set("ac_scr_" + sc.name, e.target.value); scrSig = ""; renderScreens(); } },
      el("option", { value: "" }, !scrInfo ? (SCR_CAN ? "还没检测屏幕" : "不能选") : `自动${saved ? "" : d ? ` → 屏幕 ${all.indexOf(d) + 1}` : "（没有别的屏幕）"}`),
      ...all.map((x, i) => el("option", { value: scrKey(x) }, scrName(x, i))));
    pick.value = saved; pick.disabled = !scrInfo;
    return el("label", { class: "pick" }, el("span", {}, sc.name), pick);
  }));
  $("urls").replaceChildren(...list.map((sc) => el("div", { class: "urlbox" }, el("b", { style: "color:var(--ink)" }, `${sc.name} · ${sc.width}×${sc.height}`),
    ...V.urls.map((u) => el("div", { class: "row" }, el("span", {}, screenUrl(u, sc)), el("button", { onclick: () => copy(screenUrl(u, sc)) }, "复制"))))));
}

$("bScrFind").onclick = () => scrDetect();
$("bScrId").onclick = scrIdentify;
$("bScrOff").onclick = scrCloseAll;
setInterval(() => { if (scrWin.size) renderScreens(); }, 1000);   // 使用者自己关掉输出窗口时，按钮要变回「打开」
// 以前允许过就自动检测（第一次要按「检测屏幕」，浏览器才会问）
async function scrInit() {
  if (!SCR_CAN || scrInfo) return;
  try { if ((await navigator.permissions.query({ name: "window-management" })).state === "granted") scrDetect(true); } catch { /* 旧版浏览器 */ }
}
