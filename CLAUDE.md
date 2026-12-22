# CLAUDE.md — 表扬大会 · 颁奖公布系统

> 通用规范在全局规则（`~/.claude/rules/zhijie-standard/`），这里**只写本项目特有、或和全局不同的内容**。
> 和全局不同的地方写在文末「本项目例外」。

内网（LAN）颁奖公布网页系统：服务端保管名单，控制端操作，输出页上大屏，嘉宾页给嘉宾用手机揭晓。

## 硬性约束（改代码前先看）

1. **防泄露是第一原则。** 未揭晓的名字、照片永远不能离开服务器发给输出页 / 嘉宾页。
   - 输出页和嘉宾页只拿 `publicView()`（`lib/views.js`），它只包含 `winners.slice(0, state.revealed)`。改动它时逐行确认没有把整份 `award.winners` 带出去。
   - `/media/photo`（`lib/routes/display.js`）只在「已登录控制端」或「密钥正确 + 该照片已揭晓」时返回。带 ETag 的 304 也要先过这道检查（`sendCached()` 在权限判断之后调用）。
   - 照片优先发 `data/photos/_cache/<原名>__<大小>_<mtime>.jpg`（控制端压缩上传的版本），见 `lib/media.js` 的 `photoSource()`。
   - `/assets/*` 只放程序代码、样式和图标，不需要密钥；**绝不能**把名单、照片或任何数据放进 `public/`。
   - 照片文件名会出现在控制端，所以提示用户用编号命名（`001.jpg`）。
2. **SEA 打包合并代码。** 代码按功能分在 `lib/` 里（见下面「代码结构」）；SEA 里 `require` 只能加载内建模块，所以 `build-exe.js` 会先把 `server.js` + `lib/**/*.js` 合并成一个文件（`bundle()`）。网页的 CSS / JS 都在 `public/` 里，经 `/assets/…` 由服务端提供（exe 里打包了一份）。
3. **版本号成对修改。** 改了 API、动作或返回结构时，同时把 `lib/env.js` 的 `VERSION` 和 `public/js/control/core.js` 的 `CLIENT_VERSION` 改成同一个新值，并在 `CHANGELOG.md` 加一个新的 `## [x.y]`（build.bat 用它写 exe 的版本信息，三者不一致时编译会提示）。两边不一致时控制端会显示橙色警告横条。这个机制就是为了防止「新控制端 + 旧服务端」导致的「未知操作」问题，以前真实发生过。
4. **不提交敏感文件。** `.gitignore` 已排除 `config.json`（密码、密钥）、`data/` 整个（名单、照片、进度、导出设计、效果设定、字体，没有例外；每年从空的 `data/` 重新开始，维护者定 2026-11-22，见 `docs/template-plan.md`）、`logs/`、`Result/`、`dist/`、`/AwardCeremony*.exe`、主目录生成的 `加密名单.bat` / `解密名单.bat`、`obs/`（含输出页密钥）、主目录的 `Picture*.png` 设计参考图。

## 运行

```bat
start.bat                      :: 源码版（需要 Node.js 18+，编译 exe 需 22+）
node server.js                 :: 同上
node server.js encrypt         :: data/awards.json → data/awards.enc（AES-256-GCM + scrypt），抹除明文
node server.js decrypt         :: 反向
build.bat                      :: 编译 AwardCeremony.exe 到项目主目录（版本号取自 CHANGELOG.md 最新的 ## [x.y]，写进 exe 属性）
set "OUT_DIR=dist" && node build\build-exe.js   :: 输出到 dist\（U 盘便携版）
```

- 首次运行会生成 `config.json`（随机的控制端密码、`displayKey`、`guestKey`）。用户实际环境用的是 **80 端口**。
- 环境变量 `AWARD_PASS` 可以代替交互输入口令（测试时用）。
- exe 与 `start.bat` 共用主目录的 `config.json`、`data/`、`logs/`，不能同时运行（端口冲突）。

## 代码结构

```
server.js                 服务端入口：读设置和名单、启动 HTTP、encrypt / decrypt 命令
lib/                      服务端，按功能分（只用 Node 内建模块）
  env.js                  版本号 VERSION、所有文件路径、是否 exe（IS_EXE / sea）、GALLERY_MAX
  fx.js                   效果设定（data/fx.json）：SCHEMA（也给控制端生成表单）、loadFx / saveFx / getFx
  runtime.js              运行中的共享状态 rt：cfg、data（名单）、passphrase、state、history、clients、sessions、hooks
  util.js                 hex / str / safeEqual / atomicWrite / shred / audit / askHidden
  net.js                  IP 白名单（inAny）、本机内网地址（lanUrls）
  config.js               config.json：默认值、读写、screens()
  data.js                 名单：normalizeData（格式检查）、加密 / 解密、saveData、SAMPLE
  show.js                 现场流程状态机：findAward、groupRun、isComplete、planNext、commit、undo、进度存档
  autoplay.js             自动播放（服务端计时）
  guest.js                嘉宾揭晓授权
  buttons.js              ESP32 实体按钮的连线情况（rt.buttons：信号 rssi、延迟 rtt、最后联系时间）；sse.js 每 2 秒用 "buttons" 事件推给控制端（sendControlEvent，只发控制端）
  actions.js              控制端动作 doAction()、afterChange()（注册到 rt.hooks）
  views.js                ⚠ 防泄露核心：publicView()（大屏 / 嘉宾）、controlView()（控制端）
  ndi.js                  NDI 开关（维护者定 2026-12-22 方法 A）：每个屏幕 spawn 一个 Tractus（ROOT/Tractus/app/，env.js 的 TRACTUS_DIR），端口 9999 起；ndiView() → controlView().ndi；POST /api/control/ndi { screen, on }；状态变了叫 rt.hooks.ndiChange；进程结束时 ndiHookExit() 一起关；同一套做法也在 Tractus/start-ndi.ps1，改一边要改另一边；测试换掉 io.spawn / io.port
  sse.js                  实时推送：sseOpen、broadcast、dropClients
  sessions.js             登录会话、密码错误次数限制
  http.js                 安全标头、sendJson / sendText / sendStatic、readBody、csrfOk、safeAsset
  exstyle.js              exPublic()：图片导出设计（data/export-style.json）里名字卡要用的部分，经 publicView().exStyle 给大屏（默认值照控制端 EX_PRESET，改一边要改另一边）
  societies.js            学会对照表（data/societies.json）：loadSoc / saveSoc、socOf(w) → [中文, 英文]（publicView 的 socZh / socEn 用它；控制端 js/control/import.js 有同规则的 socOf）
  media.js                照片（压缩版优先、ETag）、字体文件、学校 Logo（data/logo.png，/media/logo 要输出页 / 嘉宾密钥或已登录）、大会背景图片（data/backgrounds/bg-all.jpg、bg-<屏幕名 UTF-8 hex>.jpg，bgVers() → publicView().bg，/media/bg?s= 同 Logo 的权限）
  obs.js                  OBS 场景集合（效果 bgMode = clear 的屏幕多一个 ffmpeg_source「垫底影片」，NDI 滤镜改挂在场景上）
  cli.js                  quit()、口令输入、encrypt / decrypt 命令
  routes/index.js         路由总入口：IP 检查后依次交给 assets → display → guest → control
  routes/assets.js        /assets/css|js|img/…（静态资源，不需要密钥）
  routes/display.js       /display、/api/display/stream、/media/font、/media/logo、/media/photo（输出页密钥）
  routes/guest.js         /guest、/api/guest/*（嘉宾密钥）
  routes/control.js       /control、/api/login、/api/logout、/api/control/*（登录 + 防 CSRF；接口表 API）
public/                   网页（只有程序和样式，没有数据）
  display.html / control.html / guest.html   只有 HTML 结构，最后按顺序载入脚本
  css/fonts.css           ⚠ 默认字体（大屏和图片导出共用的唯一一份 --font-serif / --font-sans）
  css/display.css / control.css / guest.css
  img/icon.svg            网页图标（= build/icon/icon-small.svg）
  js/shared/              几个页面共用：theme.js（主题颜色 themeApply()：按 fx 的 thMain / thHi / thLo / thBg「色相平移」CSS 变量，TH_VARS = 变量 → 色系，默认值全部默认时什么都不设；大屏 fxconf.js 的 fxUpdate() 和嘉宾页 render() 调用；CSS 里写死的金色改用 `rgb(var(--gold-rgb) / .3)` 这类变量，新写的样式也照这样。特效用 `thC('rgba(…)')` / `thGl([r,g,b])` 按 `FXC.thMain` 转色，默认金色原样返回；worker 也 importScripts 这个文件；⚠ 特效里新写的颜色都要包 `thC()`；record.js 的颜色用 `recV('--x')` / `recRgb('--x-rgb', a)` 读 CSS 变量；控制端没有 FXC，图片导出 / 电子书靠 `exEnsure()` 里的 `thUse(fx.all)`，电子书颜色在 `EB_C0`，`ebTheme()` 转成 `EB_C`（`EB.color` 有值时先 `thUse({ thMain: EB.color })` 用电子书自己的主色，`EB.paper` = cream / white / screen（跟大屏背景色 thBg）/ `#rrggbb` 自定义（box、line 从纸张颜色算；亮度 < `EB_DARK` 时 `EB_C.dark`：浅色字、亮金色，附录用 `EB_C.chip` / `EB_C.band`），用户定 2026-11-23；翻书网页没有打印功能）；内置主题 `TH_PRESETS`）、fonts.js（sysFont、fontFamily）、qr.js（二维码）、zip.js（makeZip）、sparkle.js（照片左边的金色闪光光点 sparkleTile()，大屏 CSS 背景会闪、导出图片静态画同一份）、idphoto.js（学生证照片：文件名 `-ID` 结尾 → `isIdPhoto()`，`drawIdPhoto()` 不裁切、模糊背景 + 证件完整（大屏 drawPhoto 用）；有学生证的奖项和团体一样用 `.cap` 版式（`award.hasIds`），导出时学生证那位用团体图版式 + 班级、学号（`EXS.idSide` 默认打勾 = `exIdSide()` 左资料右照片，图片导出和海报都用，维护者定 2026-11-22）；服务端 views.js 的 `ID_PHOTO` 是同一条规则，改规则两边一起改）
  js/fx/                  大屏特效（host.js 决定在后台线程 worker.js 或主线程跑；react.js 两边共用）：dust.js（背景浮尘）、flash.js（揭晓闪光 burst）。1.70 拿掉了程序画的待机背景（旋涡星系、金色光河、切换用的 standby.js，维护者定 2026-11-22），待机画面和其它画面一样是大会背景（bgMode）
  js/display/             大屏（record.js + mp4.js = 导出影片）：stage.js（参数、舞台自适应）→ clock.js（导出影片的虚拟时钟）→ fxconf.js（效果设定 FXC）→ [js/fx/*] → fonts.js → exstyle.js（照片卡套图片导出的设计：exDecorate）→ bgimg.js（大会背景 bgMode：fx = 深色渐层 + 边框（默认，CSS 画的），image = 上传的图片画进 canvas #bgimg，clear = 透明给 OBS 垫影片；html 加 class bg-image / bg-clear，CSS 藏渐层、边框；外壳 shell.js 用 bgClearOn() 跟着透明；record.js 的 recBgLayer() 照同一规则画背景层）→ cards.js（名字卡排版）→ nominee.js（入围揭晓）→ render.js → main.js（连接）
  js/control/             控制端：core.js（共用状态和小工具）→ session.js → live.js / live-view.js（现场控制）→ screens.js（「屏幕输出」：目标屏用浏览器 getScreenDetails()，只有 127.0.0.1 能用；打开和全屏要分两次点击，浏览器一次点击只给一件事；全屏权限用 postMessage 的 delegate 转给 display/shell.js；NDI 开关）→ guest.js → ui.js
                          → 「系统设定」分页 #setup（维护者 2026-12-22 从奖项编辑分出来，永远放分页列最后）：活动资料、字体、对照表、照片优化；活动资料和字体跟奖项在同一份 draft，两个分页各有一条保存列（.bSave / .bRevert / .dirtyTxt，用 class 不用 id）
                          → editor.js / editor-nav.js（奖项编辑左边的目录：大类 → 分类 → 奖项，点了跳到卡片 #ec<序号>，滚动时标出当前奖项；renderEditor() 最后调用 enavRender()，输入时 enavSoon()；奖项卡片里部门 / 大类 / 分类和编号选项收在 details.ecat「归类」，点开的记在 catOpen，重画后保持打开；改大类 / 分类 / 部门名称或英文时 sameRun() 找相邻同组、问要不要一起改，维护者 2026-12-22）/ import.js / xlsx-export.js（「导出成 Excel」：和批量导入同一套 17 列（最后两列所属部门），用 makeZip 自己组 xlsx，改了导入的列要一起改）/ photos.js / fonts.js（奖项编辑）→ draw-kit.js（画图工具箱，1.94 从 export.js 搬出来，名字保留 ex 开头：HTML_FONT、EX_TITLE / EX_TEXT、exBaseFonts()、exFont / exText / exWrap、exLoad / exCover / exLoadLogo、素材 exMats / exLoadMats / exMatKey / exMatFind / exMatImg / exMatFit；图片导出、电子书、海报、会前检查共用）→ output.js（safeFile、导出共用的出文件工具：outBlob 压图片、outDataUrl、outPdf 组 PDF（每页一张 JPG，DCTDecode）、outDownload 下载（1.95 起控制端所有下载都用它）；1.93 从三个分页搬出来）→ export.js（图片导出；exEnsure() 读设计和字体，电子书也用；`exRender(award, w, fam, S = EXS)`：S = 设计，别的地方要不同样式就传自己的一份 `{ ...EXS, … }`，⚠ 不要临时改全局 EXS（1.93 起海报 poCard 就是这样传））→ ebook.js → ebook-plan.js → ebook-draw.js → ebook-html.js（「电子书」分页，1.95 起分四个文件：ebook.js = 常量、设置 EB、表单、图片上传、ebOrder / ebPrepare / 预览 / 导出；ebook-plan.js = ebPlan、ebCap、前言 / 附录分页；ebook-draw.js = ebPaper 等共用画法、每种页面 ebDraw*、ebDraw()；ebook-html.js = 翻书网页模板 ebHtml()；⚠ ebook.js 顶层的事件处理只能直接引用 ebook.js 自己的函数，后面三个文件的函数要在函数里面才调用；ui.js 切过去时调用 ebTabOpen()；导出电子书 = A4 纪念特刊，用户定 2026-11-21：ebOrder() 有 `dept` 时先按部门（第一次出现的顺序）排在一起，再把相邻同部门 + 大类 + 分类的奖项倒过来（EB.topFirst，最高名次在前，用户定 2026-11-21），ebPlan() 再排版（部门换了就插一张 k: 'dept' 分隔页、目录 l: -1，部门里的目录项 d: true 往右缩，用户定 2026-11-23；前言 ebPrefaceLayout() 按字换行分页、每页最多 6 位、每个奖项从新的一页开始（只有分类标题可以和第一个奖项同页，用户定 2026-11-21）、备注是图片文件名的得奖者单独一排：照片在上、备注图片在下（ebNotePic()，规则同 views.js 的 NOTE_PIC）、目录页码），附录 ebAppendixLayout()：ebApxParse() 按行首「一、/（一）/1./(1)/注：」分类 → ebApxRows() → 先一栏缩字、再两栏缩字、最后两栏分页，同一条（bid）不拆栏，例子 docs/ebook-appendix-example.txt，ebDraw() 用 canvas 画每页 1654×2339 JPG（EB.dpi = 300 时 ebPaper() 把画布放大 ebK() = 1.5 倍再 setTransform，版面坐标照旧用 1654×2339；⚠ shadowBlur / shadowOffset 不跟 transform 缩放，要自己乘 ebK()，维护者定 2026-11-26），ebHtml() 是那个离线翻书网页（电脑两页摊开、手机一页；结构：封面 <img id="pre"> 先放、每页一个 <script type="text/plain" class="pd">、最后才是翻页程序；放大层 #zoom，用户 2026-11-23；没有打印），PDF 用 output.js 的 outPdf()；设置 data/ebook.json，GET / PUT /api/control/ebook；电子书自己的图片（用户定 2026-11-23：Logo 和其它地方分开）data/backgrounds/ebook-logo.png / ebook-cover.jpg / ebook-page.jpg，`/api/control/ebook-img?k=logo|cover|page`（media.js 的 EB_IMG，只给已登录），EB.logoSrc（school / own / none）、logoPos / logoSize / logoX / logoY、bgFade（每页）/ coverFade（封面）、frame；封面 coverYear / 分隔页 secYear 年份单独一行分开（旧设置没 secYear 照 coverYear）、封面 coverKicker（小标题）、coverEvSub / coverInfo 开关、titlePos（mid / top / bottom）+ titleY；ebPaper(kind) 先铺背景再盖淡化）→ poster.js（「海报导出」分页：一张海报 = 背景 + 几段「奖项大标题 + 图片导出的卡片」，尺寸英寸（预设 51×43 / 24×43 / 11×43，维护者定 2026-11-22），poLayout() 卡片由大到小试、全部放得下的最大卡片，列数全海报一样、每排置中、同一张海报标题一样大，PO.titleOn = false 时不画奖项标题、PO.headOn = false 时不画活动抬头（两个开关分开，维护者定 2026-11-22）；PO.logoHead = 抬头 Logo、PO.logoCard = 卡片 Logo（poCard() 的 S.logoOn = EXS.logoOn && PO.logoCard，维护者定 2026-11-22）；PO.idSide = 学生证照片横排（poCard() 的 S.idSide，exRender() 改用 export.js 的 exIdSide()：左文字右照片，维护者定 2026-11-22）；每张海报 P.title = 抬头的自定义标题（poHeadLines()，空 = 活动名称；紧凑网格写了才有抬头），P.noHead = 不要标题的奖项 id（维护者定 2026-11-22）；版式 poStyle()：grid 紧凑网格 / panel 分段（抬头 Logo + 活动名、每段半透明底框 PO.panelA + 英文名、页脚日期地点），auto = 宽 < 高 × 0.8 用 panel（维护者 2026-11-22：直幅例子只供参考，可以自己优化）；放谁看 poWho() = export.js 的 exWinners()：入围揭晓（有 win）只放得主（维护者定 2026-11-22）；卡片 poCard() = exRender(…, S)，S.size 换成 16:9，奖项用 exCardAward()（得主卡去掉名称最后的「候选人 / 入围」、英文 Candidate / Nominee，图片导出勾 EXS.winOnly 时也一样，维护者定 2026-11-22）；PDF 用 outPdf(jpgs, title, W, H) 实际尺寸；A4 拼贴 poA4Plan() / poA4Export()（维护者 2026-11-25：用 A4 拼海报，设定尺寸 = 拼好的尺寸）：白边 PO_A4_M = 8 mm、重叠 PO_A4_O = 10 mm，直放 / 横放取张数少的，剪裁线在白边、对齐虚线画在重叠那一条，outPdf 每页一张 A4；团体卡 poCard() 传给 exRender 的设计 S 里 teamBare = !P.teamMat（每张海报的开关，默认不画）→ exRender() 团体（不含学生证）不画上下素材 / 奖项名；每张海报 P.who = all / person / team（poWho(a, P) 再按它筛，poSecs() 去掉筛完没人的奖项，维护者定 2026-11-25）；设置 data/poster.json（GET / PUT /api/control/poster），背景 data/backgrounds/poster.jpg（/api/control/poster-bg，只给已登录）→ fx.js（效果控制）→ check.js（「会前检查」分页：只列问题不改资料，查已保存的名单 V.awards；1.89 加 ckMore()：入围揭晓得主数、字体文件（file:）、海报选的奖项编号还在不在；照片文件夹清单 GET /api/control/photo-files，素材比对用 draw-kit.js 的 exMatFind()、学会用 import.js 的 socFind()，维护者定 2026-11-22）→ main.js（启动）
  js/guest/main.js        嘉宾揭晓页
start.sh                  Linux / macOS：启动服务端（⚠ 必须 LF，见 .gitattributes）
Keypad/                   所有实体按键相关的东西都放这里（见 Keypad/README.md）：嘉宾揭晓按钮：Pico 版用 /api/guest/stream 的 "guestArmed"；ESP32 两个版本每 0.5 秒 GET /api/guest/button?k=&id=&rssi=&rtt=&miss=&up=&v=（回 {armed}，以服务端为准，顺便报信号和延迟，控制端显示），揭晓都用 /api/guest/reveal：pico-guest-button/（CircuitPython code.py 经 USB 串口和电脑端 bridge.js 交换一行一句的 KEY:DOWN / L:灯号，bridge 用 PowerShell 的 .NET SerialPort 开串口，零依赖；bridge-config.json 不进 git）、esp32-guest-button/（Arduino，自己连 WiFi；设置存 NVS（Preferences），插电按住按钮 / 未设置 / 60 秒连不上 WiFi 时开热点 AwardBox-XXXX（主机名同名，连上 WiFi 后打开按钮 IP 也是设置页） + 设置网页 192.168.4.1；可选的 secrets.h 只当默认值，不进 git）、esp32-guest-button-lcd/（同一份程序的屏幕版：灯换成 1602A，自己写的 HD44780 驱动只用 Wire，I2C 转接板或并口都可以；和灯版共用 NVS 命名空间 guestbtn，改了两边共有的逻辑要两个文件一起改）；test-protocol.js 用 Node 模拟 ESP32 的请求；code.py 是无关的 MIDI 键盘
build.bat                 双击编译 exe（先跑 tests/，失败就停止）
测试模版/                 假资料（可以进 git）：完整测试配置/ = 整场彩排用的 data/（28 个奖项、176 位）+ 批量导入版 + 学会对照表；外面两份小模版。加了名单新字段时一起更新；⚠ 里面的 data/ 会被 .gitignore 排除（故意不开例外），新增文件要指名 `git add -f`
tests/                    自动测试（node:test，零依赖，只用假资料）：helper.js（复制 server.js + lib + public 到系统临时文件夹才跑；假名单每一栏都带记号，leaked() 查公开视图有没有未揭晓的东西；loadControl() 用假页面载入 core / editor / import）、show.test.js（流程 + 防泄露）、server.test.js（真的启动服务端）、import.test.js（Excel 导入、两边各一份的规则要一致）、samples.test.js（测试模版/ 和空模版跟得上目前格式、照片齐全、批量导入版 = awards.json）、structure.test.js（版本号、语法、顶层重名、换行、.gitignore）
build/build-exe.js        SEA 打包脚本（离线）：bundle() 合并服务端代码，public/ 全部作为资源
build/vendor/             随附的 postject（注入 SEA blob）和 resedit（改 exe 图标与版本信息），都是 MIT
build/icon/               应用图标源文件：icon.svg（≥48px）、icon-small.svg（≤40px）、icon.ico、PNG
build/使用说明.txt         便携版说明（只在输出到 dist 时复制）
docs/名单模版.xlsx        Excel 填写模版（照 2026 年正式资料的 23 个奖项和人数排好行 + 学会对照表 56 个 + 填写说明；没有任何得奖者资料；大类、分类不写年份）
docs/awards-template.json 空模版（照 2026 年名单：奖项设定，没有得奖者；新的一年复制成 data/awards.json；import.js 的 impKey() 让「追加到现有奖项」比对大类 / 分类时不看开头的年份）
start.bat                 启动源码版
Tractus/                  不用 OBS 输出 NDI（试用中，维护者 2026-12-22）：start-ndi.bat → start-ndi.ps1（UTF-8 带 BOM，PowerShell 5.1），每个屏幕开一个 Tractus HtmlToNdi；⚠ 它的 --url 遇到「=」会切断，所以先开 about:blank 再 POST /seturl；app/（下载的程序）和 网址.txt（含密钥）不进 git
README.md                 用户文档（中文）
```

运行时生成：`config.json`、`data/awards.json|awards.enc`、`data/state.json`（进度，不含名字）、`data/photos/`（含 `_cache/` 压缩版）、`data/fonts/`（上传的字体）、`data/export-style.json`（图片导出设计）、`data/societies.json`（学会对照表：编号 → 中文、英文名，图片导出用；名单 `soc` 栏写编号，`socOf()` 在 `js/control/import.js`）、`data/fx.json`（效果设定）、`data/ebook.json`（电子书设置：封面副标题、前言、集锦照片文件名、幕后花絮（bts：「文件名 | 说明」，ebDrawBts() 拍立得样式，奖项后面、编委前面；集锦和花絮都用 ebPhotoPages() 分页：直的照片单独一页、两张直的左上 + 右下 ebPortBoxes()，用户定 2026-11-21）、编委 / 鸣谢、附录）、`data/logo.png`（照片右上角的学校 Logo）、`data/material/`（或 `data/mterial/`，图片导出的奖项名素材图片：文件名 = 奖项英文名或中文名，`exMatFind()` 在 `js/control/draw-kit.js`；卡片上方 / 下方用哪个名字由 `exHeadTail()` 决定（有分类：分类 / 奖项；没分类但大类找得到素材：大类素材 / 奖项名，用户定 2026-11-22；否则：奖项 / 无），图片导出、素材清单、会前检查共用；个人图用 `EXS.matTop/matAward/…X/Y`，团体图（含学生证）用另一套 `tmat*`，用户定 2026-11-22，接口 `/api/control/materials`、`/api/control/material`）、`logs/audit.log`。

### 网页脚本的规则

- 不用打包工具，也不用 ES module：每个页面按 `<script src>` 的顺序载入普通脚本，**所有脚本共用同一个全局作用域**（顶层的 `const` / `let` / `function` 互相看得到）。
  - 新文件要放对位置：载入时就会执行的代码，只能用前面文件已经定义好的东西；事件处理和函数内部可以用后面文件的。
  - 同一页面的所有脚本里，顶层名字不能重复。
- 新增 css / js 文件放在 `public/css|js|img/` 下（文件名只用字母、数字、`-`、`_`），exe 会自动打包，服务端不用改。
- 字体：`event.fontTitle` = 中文字体、`fontText` = 英文 / 数字字体（字段名是历史原因），值是系统字体名或 `file:文件名`；两者拼成「英文, 中文, 默认」套用到 `--serif` 和 `--sans`。`sysFont()` / `fontFamily()` 在 `js/shared/fonts.js`（大屏、控制端共用一份）；大屏的 `applyFonts()` 在 `js/display/fonts.js`。默认字体只在 `css/fonts.css` 定义，控制端的 `HTML_FONT`（`js/control/draw-kit.js`）用 `getComputedStyle` 读它。
- 图片导出：`js/control/export.js` 的 `exRender()` 用 canvas 画、`makeZip()`（`js/shared/zip.js`）打包；样式对象 `EXS`（`EX_PRESET()` 为默认，`exClean()` 整理），经 `GET/PUT /api/control/export-style` 存到 `data/export-style.json`。⚠ `exChanged()` 会把 `EXS` 换成新对象，事件处理里要按 key 现取 `EXS.elems[key]`，不能抓住旧对象。快捷键只在 `#live` 显示时生效（`js/control/live.js`）。

## 服务端架构（lib/）

- **活动资料**（`event`）：`year`（4 位数年份，`lib/data.js` 的 `normalizeData()` 用 `withYear()` 在每个 `section` / `group` 前面加「年份 + 空格」，原本开头的年份（`YEAR_RE`：2026年、2026 年，「年度」不算）先去掉；奖项名、英文名不加；空 = 不动，用户定 2026-11-22；素材比对 `exMatKey()` 也去掉开头的年份）、`socLabel`（名单第 4 栏 `soc` 给人看的名称，空 = 学会；控制端 `core.js` 的 `socL()` 读它，网页里写死的「学会」包在 `<span class="socL">` 里由 `socLApply()` 换字；导入 `import.js` 的 `SOC_W` 也认得它；字段名 `soc` 不变，维护者定 2026-11-22：给别的部门用）、`title`、`subtitle`、`date`、`time`、`venue`、`note`（待机画面装饰线下的日期 · 时间 · 地点一行 + 其它一行，`render.js` 的 `standbyInfo()`）、`infoOn`（大屏显不显示那几行）。导出时 `record.js` 设 `REC_INFO`：`promo`（宣传背景）显示、`standby`（大会背景）不显示，不看 `infoOn`；`recStill()` 导出一张 PNG。
- **所属部门**：奖项可选 `dept` / `deptSub`（中 / 英，`normalizeData()` 没有 `dept` 就两个都不带），只是标签（用户定 2026-11-23）：大屏不显示（`publicView()` 不带）；控制端 editor-nav.js / live-view.js 显示 `.dhead` 分隔行；「部门排序」= editor.js 的 dsortOpen() / dsortApply：↑ ↓ 排部门（含没填部门），按部门稳定排序草稿，要保存才生效；导入表头「所属部门」「所属部门英文」（`import.js` 的 `H` 里排在学会前面，因为 `SOC_W` 也认「部门」）；电子书见 ebook.js。
- **名单字段**：每位获奖者 `{ name, cls（班级）, sid（学号）, soc（学会：编号或名字，按学会对照表查成 socZh / socEn）, detail（备注）, photo, type }`（`type` 只有 `'team'` 一种取值，表示团体；个人不写），`normalizeData()` 会去掉空字段。`publicView()` 只带出已揭晓者的这些字段（学会只带查好的 `socZh` / `socEn`，不带对照表）。
- **共享状态**：都在 `lib/runtime.js` 的 `rt` 上（`rt.cfg`、`rt.data`、`rt.state`…）。整体替换时写 `rt.state = …`，不要把 `rt.state` 存进模块级变量。
- **状态**：`rt.state = { mode, awardId, revealed, phase, doneIds, blackout, message, seq }`
  - `revealMode`：`one` 逐一 / `firstall` 先一后全 / `all` 一次全部 / `nominee` 入围揭晓。
  - 先一后全：每下 `revealed + 1`，大屏只显示第 `revealed` 位（`award.view.mode = 'solo'`）；`revealed` 到最后一位后，下一下 `phase = 'all'`、`page = 0`（全部出现，每页最多 `GALLERY_MAX = 20` 张，按 `award.cascade` 间隔逐张出现），再按就 `page + 1`。完成 = `phase === 'all'` 且到最后一页（`isComplete()`）。`commit()` 在 `phase !== 'all'` 时把 `page` 归零。
  - 先一后全分组（`award.chunk` = 2~20，用户定 2026-11-17）：`chunkOf(a)` 不为 0 时，每组逐一 solo → 组满（`revealed % chunk === 0` 或到最后一位）下一下 `phase = 'all'`、`page = 组号`（view 带 `chunk: true`，`from/to` = 这一组）→ 再下一下回到 `phase = ''`、`revealed + 1`。`pageSize(a)` = chunk 或 `GALLERY_MAX`，`galleryPages()`、自动播放的 cascade、`sanitizeState()` 都按它算。`revealAll`（直接全部揭晓）给分组的奖项设 `state.full = true`：不分组，`viewSize()` / `viewPages()` 按 `GALLERY_MAX` 分页，`planNext()` 只翻页；`commit()` 离开 `phase = 'all'` 时删掉 `full`（用户 2026-11-22：原本直接到最后一组的合集，其它组看不到）。控制端 `live-view.js` 的 `faPages` 也看 `s.full`。
  - `phase` 只用于入围揭晓奖项（`revealMode: 'nominee'` 且有 `win` 标记，见 `isNominee()`）：`''` 入围者全部一起出现（`title` 的下一步直接 `revealed = n`）→ 再按一次 `winner`（用户定 2026-11-17：不再逐一介绍、不再有 `suspense` 那一步；`suspense` 仍是合法值，旧进度停在那里照样接得上，大屏 / 嘉宾页的 suspense 画面代码保留）。奖项是否完成统一用 `isComplete(a, st)` 判断。`commit()` 在非 reveal 模式下会清空 `phase`。
  - ⚠ `publicView()` 绝不能带出 `win`；`winnerIndex` 只在 `phase === 'winner'` 时给。
  - 三层标题：`award.section`（大类，可空）→ `award.group`（分类）→ `award.title`（奖项）。大类 = 相邻同名的 `award.section`（`show.sectionRun()`，`items` = 里面的分类，没分类的奖项直接列奖项名）；`sectionNoList`（大类画面不列分类）/ `sectionNoNum`（不显示 01 / 02）和 `groupNoNum` 一样存在大类里每个奖项上、任一设了就算（用户定 2026-11-18）。`planNext()`：进入新的大类先 `mode: 'section'`（`awardId` 已指向下一个奖项），再分类标题，再奖项标题。大屏的大类画面和分类标题画面共用 `#s-group`（`render.js` 的 `renderList()`；大字由 `fitGroupTitle()` 排：一行放得下就一行，放不下先缩字到 `GT_MIN = 75%`，再不行才用 `titleLines()` 平均分行（每行最多 `GT_MAX = 10` 个字，优先在「-」「·」、空格断，英文单词 / 数字不拆），用户定 2026-11-18）。图片导出只用分类 + 奖项。
  - `mode` 取值：`standby` / `section`（大类画面）/ `group`（分类标题）/ `title` / `reveal` / `photo`（合影画面：分类 + 奖项名称，没有名单；动作带 `of: 'section' | 'group'` 时 `state.photoOf` 记下来，只显示大类 / 分类名称，`commit()` 离开合影画面时删掉 `photoOf`）/ `message`。`group` 模式下 `awardId` 指向该分类里下一个要公布的奖项；分类 = 相邻同名的 `award.group`（`groupRun()`）。整组设定（如 `groupNoNum` 不显示编号）存在组里每个奖项上，读取时「任一奖项设了就算」，控制端修改时整组一起写。
  - 每次改动都走 `show.commit()`：推入 `rt.history`（供撤销）→ 存 `state.json` → `rt.hooks.afterChange()`（= `actions.js` 的 `afterChange()`，这样 `show.js` 不用反过来 require 推送模块）。
  - `afterChange()` 依次做：必要时收回嘉宾授权 → `scheduleAuto()` → `broadcast()`。
- **「下一步」逻辑**：`planNext(state)` 返回 `{ st, desc }`。控制端的下一步提示、自动播放、嘉宾揭晓都用它，修改时三处会一起受影响。
- **动作**：`POST /api/control/action`，参数 `{ action, ... }`。动作列表：
  `next`、`standby`、`blackout`、`message`、`section`、`group`、`title`、`photo`、`diag`（输出页诊断框开关，`rt.diag`，不进历史）、`revealAll`、`markPending`、`undo`、`resetProgress`、`autoStart`、`autoStop`、`guestArm`、`guestDisarm`、`rotateGuestKey`。
  - 新增动作时：在 `lib/actions.js` 的 `doAction()` switch 里加 case；如果它**不该**打断自动播放，加进 `KEEP_AUTO`；在控制端 `js/control/live.js` 的 `labelOf()` 里加中文名；递增版本号。
- **新增接口**：在 `lib/routes/control.js` 的 `API` 表加一行 `'方法 路径': handler`（已自动做登录和 CSRF 检查）；不需要登录的页面接口放到对应的 routes 文件里。
- **自动播放**：在服务端计时（`auto`、`scheduleAuto()`），控制端关掉也继续跑。除 `next` 和自动播放、嘉宾相关动作外，任何手动操作都会 `stopAuto()`。
- **嘉宾揭晓**：`guest.armed` 只对当前奖项有效，揭晓完或换奖项时自动收回；嘉宾按键限流 1 秒。
- **推送**：用 SSE（不用 WebSocket，避免依赖）。客户端类型：`display` / `preview` / `guest` / `control`。`send()` 按类型选择 `publicView()` 或 `controlView()`；控制端每次还多收一个 `public` 事件（= `publicView()`），控制端页面里的预览框（`preview=1` 的 iframe：LIVE 预览、效果预览、导出影片）用 `parent.pvLatest()` / `pvFeed()` 拿它，不自己开连线（浏览器对同一网址最多 6 条连线，满了预览框会排队、只显示普通背景）；3 秒内没收到才自己连 `/api/display/stream`。
- **安全**：
  - IP 白名单（`allowedNetworks`），控制端可再限定 IP（`controlAllowedIps`）。
  - 登录失败 5 次锁 5 分钟；会话绑定登录 IP，Cookie 为 HttpOnly + SameSite=Strict。
  - 审计记录写到 `logs/audit.log`。
- **exe 模式**：`IS_EXE`（`node:sea`）为真时：
  - `ROOT` 取 exe 所在目录。
  - 网页和 `/assets/*` 优先读 `ROOT/public/…`，没有就用 `sea.getAsset('css/display.css')` 这类相对路径读打包在 exe 里的版本（`lib/http.js` 的 `sendStatic()`）。
  - 出错时窗口不立即关闭，用 `quit()` 等用户按 Enter。
  - 启动后自动打开控制端（`openBrowser`）。
- **OBS 导出**：`GET /api/control/obs?host=&fps=` 生成 OBS 场景集合。每个屏幕一个场景、一个浏览器来源，并挂上 DistroAV 的 `ndi_filter`（设置项 `ndi_filter_ndiname`，NDI 名为 `AWARD-MAIN` / `AWARD-SIDE`）。
- **配置**：`DEFAULT_CONFIG` 与 `config.json` 合并。新增配置项要有默认值；需要写回文件时参照 `screens` 的「缺键就写回」做法。

## 输出页（public/js/display/、js/fx/）

- **舞台**：以 1920×1080 为基准单位，短边固定、长边延伸，`SW`/`SH` 是舞台的逻辑尺寸。
  - 4096×1280 → 3456×1080；1216×896 → 1920×1415。
  - 网址参数 `res=宽x高` 强制比例，`name=` 是屏幕名（显示在控制端已连接列表里）。
  - 窗口尺寸改变时 `relayout()` 静默重排，不放动画。
- **排版**：
  - `planText()`（无照片）遍历列数按字号打分；`planPhoto()`（有照片）遍历列数，选让 3:2 卡片最大的行列，卡片宽小于 150 时退回纯文字。
  - 照片卡：整张照片铺满（`PHOTO_AR = 3/2`，`object-fit: cover`），名字 / 班级 / 学号 / 学会叠在左边（拍法是人站右边、左边留空）。字号、颜色、阴影、加暗、位置由 `exstyle.js` 的 `exDecorate()` 按 `v.exStyle`（= 图片导出设计）算，公式同 `export.js` 的 `exRender()`（U = 卡片高，pt × U / 540；每行基线用 `<i class="bl">` 量出来对齐）；改了 `exRender()` 的个人图排版要同步改这里。只有一位得奖者且写了备注（`award.hasNotes`，用户定 2026-11-17：人多的奖项不需要）时网格加 `.notes`：卡片 = 左边 `.pic`（原本的照片卡，宽 `--pw`，`exDecorate()` 套在它上面）+ 右边 `.nbox` 备注框（`fitNote()` 缩字），卡片宽 = 照片 × (1 + `NOTE_K`)，没写备注的卡加 `.nonote` 只放照片居中。备注只写一个图片文件名（`views.js` 的 `NOTE_PIC`，用户定 2026-11-18）→ `award.notePic`、得奖者带 `notePic` 网址（`/media/photo?…&n=1`，同一道揭晓检查；不带 `detail` 原文），备注框换成 16:9 的 `.nbox.npic`（`drawPhoto(…, 'fit')` 完整显示），卡片宽按 `NOTE_PIC_H` 算；`media.js` 的 `photoList()` 也列备注图片；控制端 `makeWinner()` 第 5 栏（备注）的图片文件名不当照片。奖项里有团体（`award.hasTeams`）或学生证照片（`award.hasIds`，文件名 `-ID`）时整个网格加 `.cap`：照片完整在上（`.phbox` 3:2），名字 / 班级学号 / 备注在下居中，卡片比例 `1 / (1/1.5 + CAP_H)`。照片网格用 flex，最后一行居中。
  - 人数超过 12 时，奖项标题区缩小（`.dense`）。
  - 入围揭晓：排版时高度 × 0.74 预留放大空间；`applyPhase()` 切换 `.suspense` / `.crowned`，`crown()` 用 offsetLeft/Top 算出把得主卡移到网格中央的 `--wx/--wy/--ws`。
- **动画**：首次载入、刷新、撤销时，已揭晓的卡片直接显示，不放闪光（`booted` / `isUndo`）。
- **效果设定**：`lib/fx.js` 的 `SCHEMA` 是唯一的设定清单（key、类型 num / bool / enum / auto / color（`#rrggbb`，`auto: true` 时 null = 自动）、范围、默认值、`global` = 只能所有屏幕一起设）。数据 `{ all: {...}, screens: { 屏幕名: {只写改过的} } }`，经 `publicView().fx` 推给大屏（不含名单）。大屏 `js/display/fxconf.js`：`FXC` = 默认 ← all ← 本屏幕（`name=` 去掉 `·OBS`）← 控制端预览的 `fxPreviewSet()`；值改了由 `fxUpdate()` 重建浮尘、切背景、重算合影位置。`cascadeMs` 服务端读（`views.js` 的 `award.cascade`、`autoplay.js`）。新增一项效果：`SCHEMA` 加一行 + `fxconf.js` 的 `FX_DEF` 加默认值 + 特效代码读 `FXC.xxx`（需要重建的在 `fxUpdate()` 处理），控制端表单自动生成。控制端 `js/control/fx.js`；预览 iframe 的函数（`show`、`burst`、`relayout`、`fxPreviewSet`）用 `contentWindow` 调用（`FXC` 是 `let`，不在 `window` 上）。
- **导出影片**：控制端 `js/control/fx.js` 开隐藏 iframe `/display?…&preview=1&record=1&res=宽x高`，调用 `recStart(opt, fx, onProgress)`（`js/display/record.js`）。`RECORD` 时：`clock.js` 把 `requestAnimationFrame` / `performance.now` 换成 `recTick(ms)` 推进的虚拟时间（每格 1/60 秒，30 fps 就每 2 格取一帧）；`fit()` 让 canvas 用真正的屏幕像素并 `setTransform(REC_K)`，特效照样用舞台坐标画（⚠ 特效代码不要 `setTransform` / `resetTransform`，静态背景按 `REC_K` 建、用 `drawImage(bg, 0, 0, SW, SH)` 画）；`main.js` 只收第一份数据，固定成待机画面后关掉连线。左上角学校 Logo 由 `recLogoLayer()` 照 `#slogo` 的 CSS 公式（`FXC.sLogo*`）画成一层，叠在最上面（绿幕、闪光不画；`main.js` 在 RECORD 时也要 `logoSet()`）。文字不是截图：`recDrawChars()` 用 Range 量每个字的位置，按网页的字体、渐层、阴影画到画布上（改了待机画面 CSS 要同步改 `record.js`）。WebCodecs 编码（H.264 → VP9 后备），`mp4Mux()`（`js/display/mp4.js`）封装。循环：多渲染 fade 秒，开头那几帧背景先存成 WebP，最后几帧交叉淡化；流光周期 `SHIMMER_P` 调成影片长度的整数分之一。
- **输出页外壳**：`/display` 默认给 `display-shell.html` + `js/display/shell.js`（`inner=1`、`preview=1`、`record=1`、`renew=0` 才直接给 `display.html`，见 `lib/routes/display.js`）。外壳每 0.25 秒问 iframe 里的 `renewOk()` / `renewKey()` / `renewCount()` / `renewMinutes()` / `renewEvery()`（`main.js`，⚠ 必须是 `function` 宣告才挂在 `window` 上）。到时间或揭晓次数到了就在后面载入新的 iframe（一样连 SSE、跟着现场走），`renewKey()`（= 最新一份公开视图原文）相同、两边 `renewOk()`（停好：动画 / 闪光 / 照片 / 字体都完成）时，新的移到最上面（先 0.01 透明画几帧）淡入，再丢掉旧的。⚠ 不要改回「旧的淡出、露出后面的新画面」：藏在后面的 iframe 浏览器可能没在画，会闪出它载入时的画面（2026-11-18 闪出合影画面）。换上来时用 `base` 记下新画面已数的揭晓次数，从那里重新算。目的：OBS 内置浏览器硬件加速会累积显卡内存，只有丢掉整个文件才会释放。
- **照片 Logo**：`publicView().logo` = `/media/logo?v=<大小-修改时间>`（没有就不带）；`cards.js` 的 `logoSet()` 在每个 `canvas.ph` 后面加 `<img class="logo">`（全页同一个网址，只解码一份，所以不用画进 canvas）。大小 / 边距 / 不透明度是 CSS 变量 `--logo-k/-m/-o`（`fxconf.js` 的 `fxUpdate()` 设），框是正方形、`object-fit: contain` 贴右上角，Logo 不会变形。
- **照片**：大屏照片用 `drawPhoto()`（`cards.js`）画进卡片大小的 canvas，⚠ 不要改回 `<img>`——OBS 内置浏览器 + 内置显卡会把每张原图留在显存里，揭晓多了会吃光内存。`fit()` 只调整 `#bg`、`#fx` 两个画布。
- **特效线程**：`js/fx/host.js` 决定特效在哪跑。默认后台线程：把 `#bg` / `#fx` `transferControlToOffscreen()` 交给 `js/fx/worker.js`（`importScripts` 同一份特效脚本），主线程只剩转达函数 `burst` / `fxPush` / `fxSizeCanvases`（挂在 `window`）。`RECORD`、`&worker=0`、不支持、或 worker 6 秒没回报 → 主线程（`document.write` 同步载入 dust / flash / react）。⚠ 特效脚本要两边都能跑：不能用 `document` / DOM（画布用 `mkCanvas()`），只能用 `SW` / `SH` / `PREVIEW` / `RECORD` / `REC_K` / `FXC` / `$`（worker 里 `$` 只认三个画布 id）；设定变更走 `fxPush(next, flags)`，画布尺寸走 `fxSizeCanvases()`（`js/fx/react.js`，canvas 一律 `setTransform` 成舞台坐标）。主线程的 `diag.js` 读不到粒子数，改看 worker 回报的 `FX_STATS`。
- **特效**（`js/fx/`）：`burst(n)` 揭晓闪光（`FXC.flashOn / flashPeak / flashAmount`）；背景浮尘一直运行（隔帧画）。没有待机专用的动态背景了（1.70 拿掉）；旧 fx.json 里的 `standby` / `gy*` / `gr*` / `bgFps` / `bgScale` 读进来时由 `normalize()` 丢掉。
- **省显卡模式**（维护者 2026-12-22，学校电脑多数是 Intel 核显）：`FXC.lite` 由 `fxconf.js` 的 `fxLite(gpuMode)` 决定（auto = `gpuWeak(gpuName())` 看 WebGL 显卡名；`RECORD` 永远完整），`<html>` 加 class `lite`，样式集中在 `display.css` 最后一段。⚠ 核显的负担 = 「有东西在动」× 整个画面：画面停下来后除了浮尘什么都不能动（一个 infinite 动画就会让整页每秒合成 60 次）；新增持续动画、`filter`、大阴影时，要在 `html.lite` 那段关掉。`#fx` 没有闪光时 `display:none`（`fx/host.js` 的 `burst`）。
- **不要用 `seq` 去重渲染**：存数据时不会递增 `seq`，但活动名称等内容会变。

## 现场与环境（2026-10-16 转到 Claude Code 时整理）

**用户确认过的需求**
- 嘉宾揭晓只限内网（同一 WiFi）；真正异地才考虑 VPN，目前不做。
- 两块屏幕内容同步，各自按比例排版。
- 自动播放 = 服务端每 N 秒自动按一次「下一步」。
- 导出影片用来在现场播放、代替实时渲染（待机背景 + 标题 + 浮尘 + 闪光，逐帧离线渲染 MP4）。只在控制端的浏览器里导出（服务器渲染 1.97 拿掉）；编码优先用显卡。
- 金字流光左右来回，不能突然跳回起点。「先一后全」也要按揭晓次数换新输出页。
- OBS 要放在 NVIDIA 显卡的电脑上跑（现场是 i7-11 代 + RTX 3070 + 32 GB），输出页自动换新保持开着。

**已知、还没解决的问题**
- AMD 核显 + OBS 浏览器来源，显存会越用越多。照片画进 canvas、输出页自动换新只是缓解，没有根治。
- ⚠ **文件被盖回旧版**：用户电脑上的编辑器多次把 `CHANGELOG.md`、`lib/env.js`、`public/js/control/core.js` 盖回旧版；2026-10-16 还有一次迁移把整个项目盖回 1.2（`migrate-to-code` 分支）。提交前要核对两边版本号和 CHANGELOG 第一条。
- 服务器 `git pull` 时 `start.sh` 的执行权限会造成冲突：`git checkout -- start.sh` 或 `git config core.fileMode false`。

**服务器渲染 1.97 拿掉了**（维护者 2026-12-22：用不到）：不要再加回来；影片只在控制端的浏览器里导出。

**用户的 Windows 电脑**：Node.js v24.21.0；Claude Code 直接在这台电脑上跑，可以本机编译、运行 exe。

## 测试方法（云端环境验证过的流程）

- **每次改完先跑**：`node --test "tests/*.test.js"`（需要 Node 22+，约 10 秒，可以直接在项目主目录跑，不碰 `data/`）。规则改了要同时改测试；新的上级 / 维护者规则要加一项测试，名称写来源和日期。画面和特效测试不到，照下面的方法看。

- **服务端流程**：用 `curl` 登录（带 `X-AC: 1`）→ 发动作 → 读 `/api/display/stream`（用 `--max-time 1`），确认未揭晓的名字没有出现在输出里。
- **重构后的回归**：新旧两个版本各起一个服务端（不同端口），用同一个脚本走完整场 + 所有动作 / 接口，把每一步的状态和公开视图写成文本再 `diff`，应该完全一样。
- **画面**：用 Playwright 截图检查。Chromium 在 `/opt/pw-browsers`，Playwright 版本要和它匹配（1.56 可用）。
  - 主屏 4096×1280 可以用 2048×640 的视口加 `res` 参数测试。
  - 用 Python PIL 生成占位头像做照片测试，**不要用用户真实照片**。
- **exe**：
  - 云端用 npm 包 `node-win-x64@<与本机 node 相同版本>` 作为 Windows 底座。
  - 用 Linux 的 node 作为底座、`EXE_NAME=xxx` 打一个 Linux 版 SEA，实际跑起来验证 SEA 代码路径。
  - Windows 版 exe 只能检查 PE 结构：签名表已清空、包含 `NODE_SEA_BLOB`、fuse 已翻转。
- **在 Windows 本机测试**：用 `git archive HEAD server.js lib public | tar -x -C <临时目录>` 取一份副本，`config.json` 预先写 `{"port":8097,"host":"127.0.0.1","openBrowser":false}`，启动后会自动生成示例名单。⚠ 一定要 `openBrowser: false`：否则测试服务端会在用户的浏览器打开控制端，而副本的密码是随机新生成的，用户拿平时的密码登录会一直错、还会被锁 5 分钟（2026-10-19 发生过）。不要在项目主目录跑测试（会用到真实的 `data/`）。

## 图标

- 改图标：编辑 `build/icon/icon.svg` 和 `icon-small.svg`，然后重新生成 `icon.ico`。用 Chromium 把 SVG 渲染成 16/20/24/32/40（小版）和 48/64/128/256（大版）的 PNG，再写进 ICO：**256 px 用 PNG，其余尺寸用 BMP（32 位 BGRA + AND 遮罩）**。小尺寸如果也用 PNG，资源管理器有时读不出来，会继续显示 Node 的默认图标。
- 网页图标是 `public/img/icon.svg`（= `icon-small.svg`），改图标时要一起更新。
- `build-exe.js` 的顺序必须是：去签名 → postject 注入 → `setIconAndVersion()`。如果先改图标再注入，postject（LIEF）会报 “Relocation corrupted”。

## 本项目例外（和全局规则不同的地方）

C 类：改了会影响现场设置或使用习惯，维持现状。如果真的要改，打包脚本和版本检查要一起改。

- **设置文件是根目录的 `config.json`**（JSON camelCase，含控制端密码和密钥），不是 `config/config.ini`。
- **版本号格式 `主.次`（如 `1.38`）**，不是 `主.次.修订`；`CHANGELOG.md` 标题保留 `## [x.y]` 的方括号写法，`build/build-exe.js` 靠它取版本号。
- **exe 文件名是 `AwardCeremony.exe`**（全局规则要求 = 项目英文名 `Award-Ceremony.exe`，维持旧名）；不带版本号是用户定（2026-10-29）：带版本号每次编译 Windows 防火墙都会再问一次。
- **端口 80**（现场固定）。
- **控制端和输出页只有深色**，没有亮色 / 主题切换（现场大屏和控制台用）。
- 网页脚本用「共享全局作用域」，不用命名空间（全局 JavaScript 规范已允许本项目维持现状）。

### 暂未对齐（B 类，以后再做；不是例外，不要擅自改）

- `.bat` 用 UTF-8 + 中文提示，开头 `chcp 65001 >nul`（全局要求纯 ASCII）。现在的写法要遵守：`build.bat` 里 `node build\build-exe.js` 之后只能放纯英文行（cmd 在 chcp 65001 下跑完长命令后会读错后面的中文行，出现 `'e' is not recognized`），编译后的提示文字由 build-exe.js 输出。
- 日志只有 `logs/audit.log`，没有每天一个的程序日志。
