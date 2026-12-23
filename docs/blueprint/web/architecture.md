## 网页的架构（仿 Linux）

### 是什么

网页演示怎么搭：一个宏内核，外面一圈能装能卸的软件包；页面上的每一样都由某个软件包提供，每个数、每句字、每种颜色、每个挂的位置都能配。2026-09-30 项目主人定：网页的架构也仿 Linux（分层、宏内核、模块化、功能做成能装能卸的软件），一切元素都能配置、高度可自定义。

照 `00-设计理念.md` 第三节（模块化、宏内核、内置和外部走同一套接口）、第四节（可拆卸：能停用、能卸载，拿掉不留坑；可自定义：出厂的只读，改的写一份同名覆盖），`05-内核接口.md`（一种模块，一份清单加一次注册），`14-配置.md`（一份清单处处推导、分层、说得出来源、写错不致命）。做法借 Cordis（Koishi 用的插件框架，deepseek-harness 的网页也是它；论文《A Programming Paradigm for Spatiotemporal Composability》）：拿掉一个组件，它做过的事全部撤回（时间上可组合）；组件声明要哪些服务，缺了就等着、换了就重来（空间上可组合）。网页不引 Cordis 的代码，照它的思路用原生 JavaScript 写一个小的（设计 21 X2：不用框架、不用构建）。

### 分层

```mermaid
flowchart TB
  subgraph pkgs["软件包 packages/：能停用、能卸载"]
    base["基础系统：页面骨架、对话区、输入框、左栏、时间线、Markdown"]
    opt["可选：主题、人格、mermaid、媒体卡片、链接卡片、灯箱、公式、代码高亮、预览工作区、跳转条、待办、运行状态行、斜杠命令、消息的按钮、设置"]
  end
  subgraph kernel["内核 src/kernel/：宏内核"]
    k1["上下文（效果、依赖、纤程的状态）、发行版加载、配置、挂载位、职能"]
    k2["编进内核的服务：连核心（传输驱动）、会话仓库、投影、本机文件、浏览器存储、剪贴板、界面上的字"]
  end
  host["宿主 src/host/：和平台有关的，一个平台一份（浏览器经桥的、经网页软件的；桌面窗口用经网页软件的那一份），像 Linux 的 arch/"]
  lib["lib src/lib/：dom、图标、数的写法、Markdown 解析（纯的，像 libc）"]
  pkgs -- "只经 ctx（系统调用）" --> kernel
  pkgs --> lib
  kernel --> host
  kernel --> lib
```

1. **依赖只往下**：软件包只用内核给的 `ctx` 和 `lib/`；软件包之间不互相 `import`，只经服务和挂载位合作；内核不 `import` 任何软件包。由测试照 `import` 查（「守着它的」）。
2. **宏内核**：决定快慢、彼此紧挨着的放在内核里一起写：连核心、会话仓库、投影（事件 → 正文的条目）、一帧画一次的调度。它们在内核里也是服务，走同一套接口，只是编进内核、总在（像编进内核的驱动）。换传输（桥换成核心的网页模块）只换这一个服务的实现。
3. **内核自己站得住**：一个软件包都起不来时，内核照样画出「哪个包卡在哪」的状态页，不白屏。
4. **和平台有关的只在宿主里**：连核心的那条线、本机文件的地址、附件从哪来、存文件、外面的链接、剪贴板、窗口，各个平台做法不一样，都收在 `src/host/` 的一份里；内核起来时选一份，以服务 `host` 交出去。别处不直接碰这些（见下一节）。

### 宿主

2026-09-30 项目主人定网页以后包成桌面端，所以网页不写成只能跑在浏览器里，和平台有关的都收在这一层。2026-10-29 项目主人定桌面端做**薄封装**（核心的设计 21 X9）：Tauri 窗口开网页软件在本机给的页面，和浏览器里打开的是同一份，用的也是浏览器的宿主 `served.js`，不另写一份宿主。外壳在 `miyu-agent/miyu-desktop`（那边的 `docs/blueprint/desktop.md`），在网页视图外面接住外链、新窗口、下载，放行通知的权限；页面里没有 `window.__TAURI__`，页面也不用分辨自己是不是开在桌面窗口里。原来那一版要外壳经进程间通道连核心、`miyu://` 给本机文件、页面打进应用，一样的事要在外壳里再写一份，所以不做了（X8 说的是另一件事：不做成网页应用装到桌面、手机主屏）。

**一份页面，三个地方开**。同一个 `web-demo/` 目录：

| | 浏览器，经桥（`browser.js`） | 浏览器，经网页软件（`served.js`） | 桌面窗口 |
|---|---|---|---|
| 页面从哪来 | 桥经 HTTP 给 | 网页软件 `miyu-web` 经 HTTP 给 | 同中间一列：外壳开的就是网页软件的地址 |
| 连核心 | 页面开一条 WebSocket 到桥，桥转到核心的本机套接字、握手时出示本机令牌 | `/ws` | 同中间一列 |
| 证明是你 | 链接 `#k=` 的访问口令（设计 21 X6） | 一次性码、交接票、设备令牌、访问密码（`web.md`「连核心」第 1 条） | 交接票：外壳每开一次窗口调 `miyu web --print --format json --ticket`，网址带 `#ticket=`；用过以后照这个网页视图里存着的设备令牌 |
| 头这边顶替的查询（`web.*`；`events.read` 2026-10-01 起不顶了，用核心的订阅补发） | 桥 | 网页软件 | 同中间一列 |

**浏览器的第二份宿主**（2026-10-13，`src/host/served.js`）：页面由网页软件 `miyu-web` 给（`miyu web` 打开的），地址里没有桥的口令。和走桥的那一份（`src/host/browser.js`）只差连法：线是 `/ws`（身份在握手里：一次性码、登录令牌、用户名和密码，`web.md`「连核心」第 1 条下面几款）；本机文件、blob 的地址带登录令牌 `POST /media` 换票据；软件后台页 `POST /page`；外观包的根 `POST /theme`（`themes.open`，核心 TH-1，走桥的那一份是 `null`，见「外观包」）；没有选目录、桌面壁纸（交 `null`）。选文件、拖放、读附件、存法两份共用（`src/host/files.js`）。内核起来时有桥的口令用走桥的那一份，没有的用这一份。本机文件、blob 的地址两份都异步给（`urls.file`、`urls.blob` 交 `Promise`）：票据要先换。

**宿主交出的**（服务 `host`，一个平台一份实现；左边一列是页面用的名字；`served.js` 和下表只差上面那一段说的连法，桌面窗口用的是 `served.js`，各项同浏览器）：

| 能力 | 浏览器，经桥（`browser.js`） |
|---|---|
| `channel()` 连核心的一条线 | WebSocket（`/ws?k=口令`） |
| `urls` 本机文件、blob（链接卡片的配图、图标也是 blob）的地址 | 桥的 `/file`、`/blob`，带口令 |
| `files.pick()` 选文件 | `<input type=file>`，交回浏览器的文件 |
| `files.watchDrop(目标, 进、到上面、出、放下)` 拖进来 | 页面上的拖放事件：拖进窗口、到了目标上面、离开，只在目标上松开才收（附件给的目标是整页：在哪松开都收），别处松开不让页面去打开那个文件 |
| `files.text(文件, 最多多大)` 读文字文件的内容（框里的卡写有几行） | 浏览器文件的内容；核心存好的那一份（输入历史翻出来的附件，文件上带 `stored`：会话、编号）照桥的 `/blob` 读，本机的文件照 `/file` 读；超过的、读不了的交 `null` |
| `files.preview(文件)` 框里的缩略图 | 浏览器文件的临时地址；核心存好的那一份是桥的 `/blob` 地址；本机的文件（`@` 选文件交过来的，只有路径）是桥的 `/file` 地址 |
| `files.read(文件, 从哪, 多长)` 读附件的一段字节（分块传给核心，`blob.write`，核心施工 W-5） | 浏览器文件切一段读出来 |
| `open(地址)` 外面的链接，交回开了没有（被浏览器拦了的是假；X-42 上的登录要提示） | 新标签页 |
| `files.save(名字, 字)` 把一段字存成文件（导出会话的 Markdown，`web.md`「导出会话」第 5 条，W-1098） | 浏览器的 Blob 加 `a[download]`，过一分钟松开 |
| `files.bundle(会话, 名字)` 导出原始包并下载（`web.md`「导出会话」第 6 条，W-1098）：交回 `{bytes}`，没成的抛错带 `reason`、原话 | 没有（导出框不列原始包）；`served.js` 带登录令牌 `POST /export`，照回的一次性地址 `a[download]` 下载（`web-ui.md`「怎么走」第七条） |
| `files.pickDir({title, start})` 选目录（工作区的「选择文件夹…」，设置页的路径项，`web.md`「设置页」第 5 条）：交路径，取消了交 `false`，开不了交 `null`（用的地方退回自己画的文件夹浏览器） | 浏览器给不了本机路径：页面在本机的请桥开系统的对话框（桥的 `/pick-dir`，Linux 照 zenity、kdialog，macOS 照 osascript，Windows 照 PowerShell；2026-10-08 项目主人：应该打开目录选择器）；页面开在别的机器上、桥那台没有对话框程序的交 `null` |
| `wallpaper(深色)` 桌面壁纸（主题「跟随壁纸」，`web.md`「跟着人格的外观」第 5 条）：matugen 生成的那份颜色优先，交 `{sig, kind: 'matugen', colors}`；没有的交 `{sig, kind: 'image', seeds}`（桥照图算好的候选色）；`sig` 是换没换的记号，读不到的交 `null`；`wallpaperChanges(回调)` 盯着换没换，变了叫回调（不轮询，交回关掉的函数） | 页面在本机的问桥的 `/wallpaper`、`/wallpaper/events`（`miyu_client::wallpaper`，核心仓库的 crate `miyu-wallpaper`：matugen 的输出文件；Linux 的 KDE、GNOME、XFCE、Cinnamon、MATE、awww、swww、hyprpaper、swaybg、wpaperd、waypaper、feh、nitrogen；macOS；Windows）；页面开在别的机器上的交 `null`（那是桥那台机器的） |
| `files.local()` 页面能不能请这台电脑做事（打开、选中文件，问在不在，找文件在哪） | 页面和桥在同一台机器上；`served.js` 另要有登录令牌 |
| `files.open(路径)` 照默认程序打开本机的文件（`web.md`「读本机文件」）：开了交 `{ok}`；打开就会运行的没开、改成在文件管理器里选中的交 `{revealed}`；不在的交 `{missing}`；开不了、不在本机的交 `null`（用的地方退回复制路径） | 请桥开（`/open`）；`served.js` 带登录令牌请网页软件开（`web-ui.md`「怎么走」第五条） |
| `files.reveal(路径)` 用文件管理器打开目录、选中文件：交 `{ok}`、`{missing}`、`null` | 请桥开（`/reveal`）；`served.js` 同上 |
| `files.kinds(路径们)` 一批路径在这台电脑上是文件还是目录：照先后交 `'file'`、`'dir'`、`null`（不在、问不到） | 问桥（`/exists`，一次最多 64 个、查询串编码以后最长 32 KiB，多的分几次；一个就超的当不在，不影响别的）；`served.js` 同上 |
| `intercept(根)` 接住页面里的链接 | 什么都不做 |
| `clipboard.write(字)` | `navigator.clipboard` |
| `store` 这台设备上存东西的存法 | `localStorage` |
| `kind` | `browser` |

**页面自己守的**（几个宿主、桌面窗口里都成立，由测试和评审守）：

1. 平台的 API 只在 `src/host/` 里用：`WebSocket`、`location.hash`、`localStorage`、`sessionStorage`、`window.open`、`navigator.clipboard`、`dataTransfer`，写死的桥的地址（`/ws`、`/file?`、`/blob?`）。测试照源码查（「守着它的」）。存东西经内核的 `storage`（键带账号，「多用户、多终端」第 5 条），存法是宿主给的。
2. 链接照网页的写法写（外链 `target=_blank`、下载 `download`），由宿主在最外层接住，页面各处不分平台。桌面窗口里，`target=_blank`、`window.open` 由外壳交给系统的浏览器，下载由外壳存进「下载」目录（`desktop.md`「怎么走」第 6、7 条），页面照旧不分。
3. 不往外取：字体、库都在本地；网上的东西（链接卡片的图）经宿主转。桌面窗口开的是网页软件的地址，内容安全策略照网页软件给的（`web.json`）（回答里网上的图片以后也经宿主转，`web.md`「图片」第 1 条待拍板）。
4. 一个窗口一份状态：模块级的状态只放在宿主、资源这些一个窗口一份的地方；软件包不留模块级的状态（「软件包」已经是规矩）。桌面端第一版一个窗口。
5. 窗口的边框：桌面端可以自己画标题栏。到时候页面顶上加一个独占的挂载位 `shell.titlebar`（浏览器里空着、不占地方），桌面端的软件包挂拖动区和三个按钮，macOS 让出左上角的三个圆点；左栏头上那一块、对话区顶上的空白当拖动区（`data-tauri-drag-region`，浏览器里不起作用）。现在不做，版式留着这个口子：整页的网格加一行时，别的地方不用改。薄封装（2026-10-29）用系统的标题栏，也不做。
6. 键：浏览器占着的（`Ctrl+W`、`Ctrl+T`、`Ctrl+N`）网页不用，桌面窗口里也一样不用（外壳不给页面开口子，页面分不出是不是开在桌面窗口里）；键位由 `ctx.keys` 登记，宿主给各自的默认。
7. 提醒（她做完了、要你确认）经宿主的 `notify.js`，用浏览器的 `Notification`（`web.md`「系统通知」）。桌面窗口里由外壳放行权限：Linux 的 WebKitGTK 外壳接得住（桌面端 DT-1 试过）；macOS 的 WKWebView 没有 `Notification` 这个接口，怎么办待定（桌面端 DT-3 出 macOS 的试验包实测了再写）；Windows 的 WebView2 同样等 DT-3。
8. 不用浏览器自带的 `alert`、`confirm`、`prompt`（网页视图里样子、行为不一样，有的根本不弹）：要问的、要提示的照「确认和提问」「提示」自己画。测试照源码查（2026-10-07 做设置页时补）。
9. 不用 `window.__TAURI__` 和别的只在桌面窗口里有的东西（2026-10-30，桌面端 DT-1 定的：外壳不给远程来源的页面开 Tauri 的进程间通道）。

**宿主怎么搬**：

1. 蓝图（这一节）。
2. （做完了，2026-09-30）建 `src/host/browser.js`，把上表浏览器那一列收进去：连核心的线和口令、地址、上传、选文件、拖放、缩略图、外链、剪贴板。内核照它起服务 `host`（原来的服务 `bridge` 并进来：起桥的目录、家目录）；附件、灯箱、mermaid、复制改走它。加测试：`src/host/` 以外不碰平台的 API。
3. （不做了，2026-10-29）桥拆成两半、桌面端的外壳用同一个库：薄封装的外壳不连核心，用不上；桥 W-10 以后整个删。
4. 桌面端（2026-10-29 改成薄封装）：不加 `src/host/tauri.js`，也不在这个仓库加 `desktop/`；外壳在 `miyu-agent/miyu-desktop`，开的是网页软件的地址。页面、内核、软件包不动。

### 多用户、多终端

2026-09-30 项目主人定：仿 Linux，多用户、多终端也是网页设计的一环。多用户的规矩在设计 06（账号、组、属主和权限、拆开的管理能力、没有 root），网页只照核心给的画、不自己拦；这里写网页这一侧怎么对上。

| Linux | Miyu | 网页这边 |
|---|---|---|
| 用户 | 账号：管理员 `admin`、成员（设计 06 第二节） | 一个页面登录成一个账号：本机经 `miyu web` 的一次性链接是管理员；远程用账号密码登录（U4）；桌面窗口照 `miyu web` 的交接票进来，和本机的浏览器一样 |
| root、capabilities | 没有 root，管理能力拆开（第四节） | 界面照这个账号有的能力露出对应的页面和按钮（管账号、装软件、配模型……）；只是不露，真正拦的是核心 |
| 终端（tty、ssh 的 pts） | 头的一条连接 | 一个浏览器标签页、一个桌面端窗口各是一个终端，各开一条连接、各自握手；一个人能同时开好几个，几个人也能同时在 |
| tmux 的会话 | 会话（一段对话） | 哪个终端都能接上同一个会话，看到的一样；终端关了它照样在跑（回合、后台任务不跟着终端走） |
| `/etc`、`~/.config` | 全机的设置、账号的设置 | 配置的分层：发行版像 `/etc`（全机，以后要「装软件」这项能力才能改），个人像 `~/.config`（跟着账号走，「配置」第 2 条） |
| `/usr`、`~/.local` | 系统装的软件、自己装的软件（第四节） | 管理员装的软件包全机都有；成员自己装的只在自己的页面里加载 |

**状态分三种，各放各的**：

| 哪一种 | 有哪些 | 放哪 |
|---|---|---|
| 会话的（能看这个会话的都一样） | 事件、标题、置顶、权限级别、待办、排着的话 | 核心；页面只照事件画，不管是哪个终端做的 |
| 账号的（跟着人走） | 主题、皮肤、配色、吉祥物、软件包的开关和配置、职能选谁、界面语言（个人那一层，「配置」第 2 条）；以后的按键 | 核心里网页那个界面包（`webui`）的设置（核心 HP-1 `prefs.*`，下面第 8 条），换地址、换设备都是同一份；这台浏览器里记一份当缓存 |
| 终端的（只这一个） | 看的是哪个会话、滚到哪、框里没发的字和附件、开着的浮层 | 这个标签页、窗口自己 |
| 设备的（跟着这台浏览器） | 对话列宽、左栏宽和收没收、左栏分组折没折、右侧栏卡片收没收和关掉的、预览工作区多宽和拿掉的、输入历史、最近用过的工作区、通知问没问过、引导走到哪一步、登录令牌、头像小图、起页面前先写的皮肤记号 | 这台浏览器里（内核的 `storage`，宿主给的 `localStorage`）；浏览器按地址分开存，`127.0.0.1`、`localhost`、局域网地址各一份 |

**页面要守的**：

1. 只照事件画：别的终端发的话、打断、撤销、重做、改名、删除、换权限级别，和自己做的一样从事件来。自己发的命令只多一样：回应（成没成、拒了为什么）；拒了的提示、放回框里，只在发它的那个终端。
2. 不假设只有自己：排着的话可能是别的终端发的；确认、提问的抽屉（M9）谁先回答算谁的，别的终端照回答的事件收起抽屉，不等自己点。
3. 会话被别处删了、改了：正看着的会话被删，回到会话表、提示一句；标题、置顶照推来的改。会话表以后照 `sessions.changed` 画，现在照每个会话的日志推。
4. 谁说的：会话能分享给别人只读（U12），群的会话里有好几个人说话。你这个账号以外的人说的话（`message.user` 的 `by` 不是你），气泡旁边写名字、头像；只读分享的会话，输入框换成一句「只读」，没有编辑、重做、删除。
5. 这台设备上记的东西按账号分开（内核的 `storage` 的键带上握手回的 `account`），同一台电脑上换一个人登录，看不到上一个人的。
6. 界面露什么照握手：现在握手只回 `account`；以后回这个账号有哪些管理能力，设置页照它露出对应的几块，没有的不露。
7. 桌面端一个窗口一个终端：每个窗口各开一条连接、各自握手，和浏览器的标签页一样；不在外壳里并成一条（并起来，核心就分不出是哪个窗口做的）。
8. 个人那一层不按地址分（2026-11-03 项目主人：旧 Miyu 用不同的本机、局域网地址打开外观不一样，新的要避免，W-1087；核心 HP-1，核心仓库 `docs/zh/reference/prefs.md`）：浏览器按地址分开存，个人那一层要是放在 `localStorage` 里，换个地址、换台手机就回到出厂的样子。所以它整份存在核心里网页那个界面包的设置里（`prefs.*`，包编号 `webui`），顶层的键是包编号（内核自己的是 `kernel`），值是原来那一行补丁 `{disabled?, config?}`；网页以后别的跟着人走的东西也放在这一份里，另起顶层的键，不和包编号撞。代码在 `src/kernel/prefs.js`。
   - 起来：先照这台浏览器记着的那一份（`storage` 的 `packages`，缓存，不是来源）定界面语言、对账加载，不闪一下出厂的样子；握手以后 `subscribe {stream: "prefs", package: "webui"}`（不等它，和读会话表这些一起走），回应的整份照它换掉，和画着的不一样的当场重新对账（`applies: live` 的项当场换，别的项那个包重装；职能重选），记进缓存。
   - 改：设置页、引导、`/language`、换职能经内核的 `packages.set`、`seams.set` 改一个包（一个顶层键），当场换上、画好，再 `prefs.set` 只送这个键（值是这个包整行补丁；改回出厂删掉的项不在里面，整行没了送 `null`）；送的一件件排着，核心交回的整份照它换（加上还没送到的）。改得和原来一样的不送。
   - 收推送：别的头、别的设备改了推 `prefs.changed`（整份），照它整个换掉、当场重新对账；改的那个连接自己不收（回应里就是整份）。掉了队推 `resync {stream: "prefs", package}`，重新订阅。
   - 断线：断着时改的照样当场换上、留着；重连以后照 `boot.js` 重连的路子（重新握手、会话补完了 `rejoined`）重订，拿到整份，再把留着的送上去。
   - 搬原来的：第一次连上有 `prefs` 的核心，核心那份是空的、这台浏览器记着原来的一层（W-1087 以前只存在浏览器里的），整份推上去一次（`prefs.set`），成了在这台浏览器里记一笔 `prefs.moved`；核心那份不空的以核心为准，浏览器里原来的不推，缓存换成核心的那一份。记过一笔的以后不再推（别处全改回出厂、核心那份空了，这台也跟着空）。推的时候断了不算搬过，重订时核心还空着就接着推，已经有了的不再推；推不上去（超过上限）的说一句、照旧只记在这台浏览器里，不丢。`packages` 这个键接着当缓存用，不另起名字，所以原来的数据不用等下一版再删：搬上去了的就是核心那一份，没搬的被核心那一份盖掉。
   - 旧核心、不是界面包、连不上：订阅回「没有这个方法」（-32601）、`bad_params`（旧核心没有 `prefs` 这个流）、`unknown_package`（走桥的演示没装网页包）、`not_a_ui_package` 的，照原来只读写这台浏览器里的那一份，页面照常起来；连不上的（`disconnected`）等重连以后再订。
   - 超过上限：并好的整份超过 64 KiB，核心回 `prefs_too_big`、什么都不改；输入框上面说一句「设置超出大小上限，这次的更改没有保存」，这一次的改动退回（页面、缓存回到改之前），不改成只记在本地。
   - 两台设备同时改同一个包：后到核心的那一下算数（照顶层的键整个换）。

现在做到的：第 5、8 条；第 3 条的删除、改名；第 1、2 条的排着的话。别的要核心给的（握手回管理能力、`sessions.changed`、确认提问的「已回答」事件、会话对这个账号是只读还是能说话、别人说的话带名字）已经记进施工方案：项目主人要在拆 M9（原来的 M8，2026-10-01 改了排期）、做用户系统之前专门讨论一次多用户、多终端，这几样到时一起定。

### 软件包

**一份清单加一次注册**（照 `05-内核接口.md` 第一、二节）。一个软件包是 `packages/<编号>/` 下的一组文件：

| 文件 | 写什么 |
|---|---|
| `manifest.json` | 清单：`id`（小写英文，`-` 连）、`version`、`name`（给人看，按语言代码写：`zh`、`ja`）、`kind`（`base` 基础系统、`optional` 可选）、`inject`（要哪些服务：名字后面带 `?` 的有就用、没有也行，来了、换了这个包重来；带 `~` 的用的时候再找、总是现在的那个，来来去去都不让这个包重来，给大的包用，比如整页不该因为灯箱装上、停了就整个重来）、`provides`（提供哪些服务、声明哪些挂载位、哪些职能）、`settings`（设置项的清单，见「配置」）、`styles`（样式文件）、`text`（界面上的字，按语言代码写，缺的退回 `zh`） |
| `index.js` | 入口：`export function apply(ctx) { … }`。不留模块级的状态（重装时模块会重新加载） |
| `style.css` | 这个包的样子：只用主题给的语义色变量，不写颜色字面量，不写主题选择器 |

清单是 JSON，不用加载代码就读得到：设置页能列出停用了的包的设置项。

### 上下文（系统调用）

每个软件包拿到自己的一个上下文 `ctx`。经它登记的东西都挂在它身上，停用、卸载、重装时照登记的反序一件件撤回：

| 调用 | 做什么 | 撤回时 |
|---|---|---|
| `ctx.effect(fn)` | 做一件事，`fn` 交回怎么撤回；别的调用都是它包的 | 调它交回的撤回（只调一次，调两次也只撤一次） |
| `ctx.<服务>` | 用清单里 `inject` 写了的服务；没写的碰了就报错（照 Cordis 的能力检查） | — |
| `ctx.provide(名字, 实现)` | 提供一个服务 | 拿掉；用它的包跟着等下一个 |
| `ctx.on(事件, fn)`、`ctx.emit(事件, …)`、`ctx.publish(事件, …)` | 听、发事件：`session.opened`、`view.changed`、`status.changed`、`turn.started`、`turn.ended`、`message.sent`、`config.changed`。`status.changed` 是内核发的运行状态（`kernel/run-status.js`，形状和时机见 `web.md`「运行状态行」第 1c 条），不靠哪个包，软件包照它画在回答时的那一行。`publish` 发状态事件（「现在是什么样」，`view.changed` 用它）：内核记着最后一份，后来才听的当场先拿到它（刷新时包比页面晚起来，不然运行状态行要等下一件事才出来，2026-10-01 项目主人指出）；`emit` 发的是「发生了一件事」，不补 | 不再听 |
| `ctx.slots.declare(名字, 种类)`、`ctx.slots.register(名字, {id, order, key, render})`、`ctx.slots.mount(名字, {…})`、`ctx.slots.watch(名字, fn)`、`ctx.slots.list/single/pick` | 声明挂载位、往自己声明的里挂（`register`，没声明报错）、往别的包声明的里挂（`mount`：还没声明就等着，撤回了跟着没，再声明又挂上，不看加载的先后）、看着一个挂载位变、照表读（见「挂载位」） | 挂的拿下来；声明的连同里面挂的一起收掉；不再看 |
| `ctx.seam(名字)` | 职能：`provide({id, available, …})`、`use()`（见「职能」） | 拿掉这个提供者 |
| `ctx.commands.register(规格, 做法)` | 斜杠命令 | 命令列表里没了 |
| `ctx.keys.bind(按键, 做法, {when})` | 按键 | 解开 |
| `ctx.config`、`ctx.watchConfig(fn)` | 这个包的设置项的最终值（总是现在的）；听 live 的项当场变（见「配置」） | 不再听 |
| `ctx.text(路径, 字段)` | 这个包的字（照界面语言，缺的退回 `zh`） | — |
| `ctx.local(按语言写的一块)` | 照界面语言挑一块数据（`{zh: …, ja: …}`，缺的退回 `zh`；不是按语言写的原样交回），软件包清单里的名字、说明这类 | — |

纤程的状态（照 Cordis）：`inject` 写的服务（带 `?`、`~` 的不算）都在了才「就绪」，跑 `apply`；缺了是「等着」，写明缺哪个；`apply` 抛错、设置项校验不过是「故障」，写明原因，别的包照常；停用是「停了」。它要的服务换了提供者（比如换了主题），整个包撤回重来一遍。状态都列在 `/pkg` 里。

### 挂载位

页面上每一块都挂在某个挂载位里，由声明它的包画出挂的地方。三种（照 deepseek-harness 的 slots）：

| 种类 | 挂进去以后 | 例子 |
|---|---|---|
| `single` 独占 | 新挂的盖住原来的，拿掉了原来的露出来 | `page.sidebar`（左栏）、`chat.empty`（空会话的首页）、`sidebar.brand`（左上角人格的头像、名字那一块：有挂的整块顶替，交 `null` 是藏掉，`lib/mount.js` 的 `mountSingle`，2026-11-02） |
| `list` 一串 | 照 `order` 排，同一个 `id` 只一份 | `composer.above`（待办、运行状态行）、`sidebar.more`（左栏「更多」的菜单：挂的是数据 `{id, label, icon?, run}`，左栏统一画成菜单项；没有挂的不露那一行，2026-11-03，W-1071）、`composer.plus`（框里左下角 `+` 的菜单：挂的是数据 `{id, label, icon?, run}`，框统一画成菜单项，排在框自己的「运行命令」「命令」前面；附件的「添加文件」，2026-12-07）、`composer.bar`（框里下面一排左边、`+` 和模型按钮后面的按钮；2026-12-07 起附件不再挂这里）、`composer.send_side`（框里下面一排、发送左边挨着的：语音的麦克风，W-1139）、`composer.head`（框里写字的地方上面：附件那一排）、`composer.payload`（跟着话一起发的：附件；这里挂的不画，见下面）、`composer.footer`（框下面那一行的中间：后台任务的按钮）、`composer.float`（浮在输入框上面、和命令列表同一个位置：后台任务的浮层）、`message.actions`（你的话、她的一轮末尾的按钮）、`page.overlay`（灯箱）、`stage.right`（跳转条）、`composer.takeover`（占着整个框：确认和提问的抽屉；有东西时框里原来的让出来）、`chat.tail`（正文末尾、最后一轮下面：确认和提问了结以后留的结果）、`stage.home`（新会话首页、输入框下面：扩展的界面块）、`side.cards`（右侧边栏的卡片：自带的、扩展交数据的块、软件包网页部分挂的，2026-11-30 起「面板」那一页拿掉）、`composer.status`（框下面那一行的右边、用量前面：扩展的界面块那一小段） |
| `keyed` 按键分派 | 照键找，找不到用兜底 | `chat.item`（按条目的种类：你的话、回答、时间线、收尾那一行）、`markdown.code`（按代码块的语言）、`markdown.line`（单独一行的媒体）、`timeline.detail`（按工具） |

- 挂载位的名字照 `地方.东西`，声明时写明挂进去是「替换」还是「添加」。往没声明的挂载位里挂、同一个名字声明两次：加载时报错。
- 每一件挂的东西各自兜着错：它画的时候抛错，那一格画一个「这一块出错了（哪个包）」，别的照常。
- **拿掉不留坑**：没人挂的有兜底。没有 mermaid 包，mermaid 代码块照代码块写；没有链接卡片，链接照普通链接；没有灯箱，图点了在新标签页开；没有跳转条，右边什么都没有。

### 职能

一件事有好几个做法、同时只能用一个时，是一个职能（照 `12-进程形态与分发.md` R8「按职能替换」、deepseek-harness 的 capability seam）：`theme`（主题）、`persona`（名字、头像）、`markdown`（Markdown 画法）、`highlight`（代码高亮）、`math`（公式）、`lightbox`（灯箱）。选哪个：配置里写了哪个用哪个；没写的，能用的只有一个就用它；能用的不止一个又没写，报「不止一个，在设置里选一个」，不偷偷用第一个。

- **真在用的**（2026-10-22 起）：`render.timeline`（时间线的一段）、`render.markdown`（回答的排版），出厂的提供者是 `timeline-default`、`markdown-default`，约定和样板见 `web.md`「换画法」。名字带 `render.` 是因为选出来的提供者照职能名当服务发出去，和 `app` 提供的服务 `markdown`（代码块、复制）不撞。
- **选法**：发行版的 `seams` 写默认，个人那一层（内核那一行配置的 `seams`，跟着人走）盖在上面。写了的那个没了（停用、卸了）不算错：照没写的规矩选，剩一个能用的就用它——停了出厂的、开了样板的不会落到兜底上。选出来的变了，用它的照新的重画。

### 配置

**一切都能配**：每个包的数（尺寸、行数、时长、门槛）、字、颜色、挂在哪、先后、藏不藏、按键、职能选谁、开哪些包，都是配置。现在 `resources/` 里的 `layout.json`、`timeline.json`、`markdown.json`……搬到各自包的清单里当出厂值。

1. **一份清单处处推导**：设置项写在清单的 `settings` 里：`type`（`number`、`duration`、`boolean`、`choice`、`text`、`color`、`key`、`list`、`map`，结构复杂的一整块数据用 `json`，比如运行状态行的词库）、`default`、范围、`name`、`description`、`applies`（`live` 当场生效，`reload` 这个包重装）、`advanced`。校验、设置页、`/config` 的列表都从它来。
2. **分层**，上面的盖下面的（`applies: live` 的项只改了它们的，当场交给那个包：`ctx.config` 换成新的，`ctx.watchConfig` 听的收到，不重装；改了别的项重装）：出厂（清单里的 `default`）→ 发行版（`distro.json` 里给这个包的；全机的，像 `/etc`）→ 个人（跟着人走的，像 `~/.config`：按包编号存的补丁，存在核心里网页那个界面包的设置里，换地址、换设备都是同一份；这台浏览器记一份当缓存，旧核心只记在这台浏览器里；「多用户、多终端」第 8 条，W-1087）。每个最终值说得出来自哪一层；「改回出厂」就是删掉个人那一层的这一项。
3. **写错不致命**：个人那一层某一项校验不过，这一项用下面一层的，设置页标红写明为什么；启动时清单自己的出厂值就不对，是这个包的 bug：它「故障」，别的照常。
4. **主题也是配置**：颜色是 CSS 变量，一套静态的底色加语义色；主题包登记一套，个人能单改其中几个（`theme.override`），撤回时露出原来的。
5. **内核自己也有设置项**：界面语言 `language`（`web.md`「界面语言」），和包的设置项同一套写法、校验、分层：发行版写在 `distro.json` 的 `kernel`，个人那一层记在编号 `kernel` 下面。内核起来时先定语言，再装界面的字、加载软件包（包的 `ctx.text` 照它取，缺的退回表里的那一种）。
6. **挂载位也能配**：`slots` 这一项写哪个挂载位里哪几件藏起来、先后怎么排（按 `id`），不改代码就能把跳转条藏掉、把待办挪到运行状态行下面。

### 发行版

`web-demo/distro.json`：这一版网页带哪些包、默认开不开、给每个包的配置，一行一个 `{id, disabled?, config?}`（照 Cordis 的加载器）。个人那一层按 `id` 改其中的行：停用、启用、改配置。加载器照 `id` 对账：新的加载，没了的撤回，`disabled` 变了撤回或加载，配置变了照 `applies` 更新或重装。基础系统的包只能停用其中可选的部分（比如左栏的临时浮出），页面骨架停不了。

以后一个核心软件包可以带一份网页的部分（比如产物：核心那边是 `artifact` 工具，网页这边是预览工作区），装一次两边都有（设计 21「网页头经提供者接口提供」、`05-内核接口.md` 的「网页页面」贡献）；网页的加载器照同一个形状加载它。外观包是第一种（下一节）；2026-11-30 起别的种类也能带（「软件包的网页部分」）。

### 外观包

2026-11-02（核心 TH-1，核心蓝图 `packages.md`「外观包」；项目主人定：主题包界面上统称「外观」，网页也能换外观，包里的脚本不设限、不另加沙箱、不问）。核心装着的外观包写了 `[theme.web] dir` 的，那个目录就是一个普通的网页包，和 `packages/<编号>/` 一个写法（`manifest.json`：`id`、`name`、`kind`、`inject`、`settings`、`styles`……；`index.js` 导出 `apply(ctx)`；别的文件——样式、配色的 JSON、字体、图标、动画的帧——照相对地址取）。已经告诉了写外观包的人（77），格式不再改。

1. **编号**：网页里这个包的编号就是核心的包编号（`webui-theme-claude-style` 这类），清单里写的 `id` 不算；`kind` 一律当 `optional`（总停得了）。编号放不进地址的（同网页软件的 `valid_package`）、和发行版里的包撞了的不加载，控制台写一句。
2. **根**：网页软件给的页面才有（宿主 `themes.open(编号)`：带登录令牌 `POST /theme`，交回 `/t/<票据>/<编号>/`，`web-ui.md`「怎么走」第六条）；走桥的宿主 `themes` 是 `null`，不加载外观包。清单、`index.js`、样式都照这个根取（`boot.js` 的 `rootOf`），同源，照页面的内容安全策略。包里的文件互相引用写相对地址；要用页面的 `src/lib/`（`dom.js` 这类）写从根起的 `/src/lib/…`（内置的包写的 `../../src/lib/…` 在 `/t/` 下面会落到 `/t/src/…`，取不到），和页面拿到的是同一份模块。
3. **什么时候加载**：发行版的包都起完（`sync`）以后，内核订 `packages` 流（回应同 `package.list`；旧核心订不上的照 `package.list` 读一次，不跟推送），挑出带 `theme.web` 的，一个个换票据，接在发行版的那几行后面交给加载器，个人那一层照编号盖在上面：和别的可选包一样停用、启用、改设置项，设置页「软件包」里列着。一个外观包起不来（换不到票据、清单坏了、`index.js` 没有 `apply`、`apply` 抛错）只它故障，「软件包」页那一行写为什么，别的照常。
4. **跟着装卸**：推来的 `package.changed`（`packages` 流）：装了一个新的外观包，当场换票据、加载；卸了的（`entry` 是 `null`、不再带 `theme.web`）当场撤回（`apply` 做的照反序撤，样式拿掉）。升级了的、这一页里加载过又装回来的，浏览器还拿着原来那份脚本（ES 模块同一个地址一页只取一次），不重载，输入框上面说一句「外观「名字」有变化，刷新页面后生效」。重连以后、掉了队（`resync`）重订、照新的列表再对一遍。推送一件件处理（`themes.js` 的 `serial`），不交错。
5. **一个连接一个订阅**：核心那边一个连接只有一个 `packages` 订阅，再订换一个新的。设置页的「软件包」原来开着订、关了退订，2026-11-02 起关了不退订（退了内核就收不到装卸），打开时照旧再订一次拿一份新的列表。
6. 代码在 `src/kernel/themes.js`（挑哪些、清单怎么改、跟着装卸，纯的，`tests/kernel/themes.test.js`），接进内核在 `boot.js`。

### 软件包的网页部分

2026-11-30 主人定（「开。不开的话webui的设计就没意义了。」；起因：网页能在任意位置加东西，可核心的软件包带不了网页代码，扩展想往右侧边栏放一张自己画的卡做不到）。核心开 `[web] dir = "web"`：外观包以外的种类都能写，写法同外观包的 `[theme.web]`，目录里是一个普通的网页包，可以带脚本，不设限。`package.list`、`package.info`、`package.changed` 那一项多 `web: {"dir"}`，`package.file` 给网页目录下的普通文件，出了目录的不给（核心那一半 core1 做，确切的形状和施工号以核心蓝图为准）。

1. **照外观包那一套**：编号、根、什么时候加载、跟着装卸、一个连接一个订阅，全同上一节第 1～5 条，只是挑的是带 `web` 的（外观包照旧挑 `theme.web`，一个包不会两样都有）。网页软件换票据、给文件照旧走 `POST /theme`、`/t/<票据>/<包>/<路径>`（`web-ui.md` 第六条：那一项带 `theme.web.dir` 或 `web.dir` 的都给）。
2. **核心那边的开关**：核心里停用了的包，网页部分不加载；`package.changed` 推来停用、启用，当场撤回、加载，同卸了、装了。网页这边个人那一层另能单停它的网页部分（设置页「软件包」里那一行），不碰核心那边。
3. **能做什么**：同发行版里的可选包，`inject` 要服务、往挂载位挂、注册命令、按键、设置项，界面上的字照它清单的 `text`。往右侧边栏挂卡见 `web.md`「仪表盘」第 4 条「软件包网页部分自己挂的卡」。
4. **出错**：加载、`apply` 抛错、挂的东西画的时候抛错，同网页自己的包：只它故障，「软件包」页写为什么，那一格写「这一块出错了（哪个包）」，别的照常。
5. 代码：`src/kernel/themes.js` 挑的时候连带 `web` 的一起挑（改名成管核心软件包网页部分的那一份），测试同在 `tests/kernel/themes.test.js`。

### 设置页

设置页也是一个软件包（`settings`），样子、行为见 `web.md`「设置页」（2026-10-07 项目主人定：页面正中的弹窗，核心的配置和网页自己的设置在一起）。它声明四个挂载位：`settings.section`（多一页；`render(kit)` 交回这一页，`kit` 是设置页的控件——开关、下拉、改完就存的一行字、只记着的一行字、按钮、底下提示一句（`settings/kit.js`），别的包画的页和设置页长一个样、不各抄一份；设置页别处改了配置会重画，页要自己记着开着的详情、没存的字，交回同一块）、`settings.item`（往某一页某一组里多加一项）、`settings.editor`（keyed，键是配置项的键：`{options(), hidden()}`，给这一项下拉的选项、没得选时藏了这一行；默认人格由 `setup` 给，2026-10-07）、`settings.package`（keyed，键是包编号：包自己画的一块，纯网页包的设置页和带程序的包的信息页都画，见 `web.md`「设置页」第 13 条）。核心的项照 `config.schema` 自动出控件，包的项照清单的 `settings` 自动出控件，要紧的由包自己画（deepseek-harness 试过全部自动生成，看着像把清单倒出来，不能用）。每一项显示最终值、来自哪一层、恢复默认。「软件包」那一页列出每个包、开没开、状态（就绪、等着缺什么、故障为什么）、提供什么；点一下停用、启用，不用刷新页面。`/settings` 打开设置页，`/config` 打开到「模型」那一页，`/pkg` 打开到「软件包」那一页。

### 现在搬到哪了

2026-09-30 起一件件搬（「怎么搬」第 3 步进行中）。这张表跟着搬，拆出一个包改一行。

**编进内核的服务**：`core`（连核心，现在经桥）、`admin`（管理员模式的开关：`available` 握手 `admin: true` 的人才有、`on`、`locked` 平时锁着系统那一层、`set`、`onChange`；开着时连接给系统那一层的写请求带 `scope`，重连回到平常，`web.md`「管理员模式」）、`sessions`（会话仓库）、`host`（宿主，见「宿主」：`kind`、这个页面登录成的账号 `account`、新会话的工作目录 `cwd`（握手回应的 `host.workspace`，核心施工 W-3；原来是起桥的目录）、家目录 `home`（`host.home`）、`files`、`open`、`clipboard`、`wallpaper`、网页自己的路由 `route`（网址 `#` 后面那一段：`current`、`go`、`back`、`replace`、`watch`；口令、一次性码读完就抹，`package=` 留着）；口令不出宿主）、`page`（页面的根）、`slots`、`seams`、`storage`（这台设备上存的：宿主给的存法，读写兜着；个人那一层不在这里，「多用户、多终端」第 8 条）、`packages`（列出每个包的状态和清单、停用启用、改个人那一层的配置：按项合，写 `null` 的删掉那一项；个人那一层存在核心里、当场跟着别处改的变）。名字列在 `src/kernel/services.js`，内核起来时查一遍都提供了。

| 包 | 种类 | 要（`inject`） | 提供的服务 | 声明的挂载位 | 挂进 | 设置项 |
|---|---|---|---|---|---|---|
| `theme-default` | 可选 | `slots` | — | — | `theme.palettes`（「默认」，浅色晨光、深色 tokyonight；`hidden`：兜底，不出卡片） | 每个颜色一项，`light_`、`dark_` 打头（live） |
| `theme` | 基础 | `slots`、`packages` | `theme` | `theme.palettes`（list） | — | `palette`、`default_palette`（出厂 `auto`）、`scheme`（live） |
| `skin` | 基础 | `slots`、`theme~` | `skin` | `skin.packs`（list） | — | `pack`（live，空着的是出厂） |
| `character` | 基础 | `slots`、`packages` | `character` | `mascot.characters`（list：外观包的吉祥物，一格 `{id, name, render(host)}`） | — | `character`（live，空着是无；`miyu` 是软件包 `mascot`） |
| `theme-auto` | 可选 | `slots`、`theme~` | — | — | `theme.palettes`（「自动」：这一刻跟随人格交得出颜色的照它，不然跟随壁纸，都没有的交 `null`；`seeds()`、`source()` 照这时用的那一套） | — |
| `theme-persona` | 可选 | `slots`、`personas~` | — | — | `theme.palettes`（「跟随人格」；带 `seeds()`，选了经 `personas.setSeed` 存人格的主题色） | `veil`（live） |
| `theme-wallpaper` | 可选 | `slots`、`host`、`packages` | — | — | `theme.palettes`（「跟随壁纸」，读不到不挂；是图的带 `seeds()`，设置页画「主色」） | `seed`（live，主色，空着的用第一个） |
| `app` | 基础 | `core`、`sessions`、`host`、`page`、`slots`、`packages`、`lightbox~`、`theme~` | `chat`、`markdown`、`commands`、`composer` | `stage.right`、`stage.info`（list）、`markdown.code`（keyed）、`composer.above`、`composer.bar`、`composer.plus`、`composer.send_side`、`composer.head`、`composer.payload`、`composer.footer`、`composer.float`（list） | — | 还在 `resources/layout.json` 等处，拆出去的包带走自己的 |
| `timeline-default` | 可选 | `seams` | — | — | 职能 `render.timeline`（「出厂」；画法还在 `src/ui/timeline.js`、`steps.js`） | — |
| `markdown-default` | 可选 | `seams` | — | — | 职能 `render.markdown`（「出厂」；画法还在 `src/markdown/`） | — |
| `timeline-plain`、`markdown-plain` | 可选（样板，默认停用） | `seams` | — | — | 职能 `render.timeline`、`render.markdown`（「纯文字」，`web.md`「换画法」第 7 条） | — |
| `rail` | 可选 | `slots`、`chat` | — | — | `stage.right` | `min_prompts`、`current_at`、`jump_margin`、`close_ms` |
| `mermaid` | 可选 | `slots`、`core`、`host`、`markdown`、`lightbox~` | — | — | `markdown.code`（键 `mermaid`） | `max_height` |
| `lightbox` | 可选 | — | `lightbox` | — | — | — |
| `todo` | 可选 | `slots`、`chat` | — | — | `composer.above`（order 10） | `rows`、`marks`、`hold_ms` |
| `pulse` | 可选 | `slots`、`chat~` | — | — | `composer.above`（order 20）；只听 `status.changed`，词由核心给 | `sweep_seconds`、`dim`、`lift`、`dot_mark`、`dot_count`、`tick_ms` |
| `attachments` | 可选 | `slots`、`core`、`host`、`composer` | — | — | `composer.plus`（2026-12-07 起；原来 `composer.bar` 挂回形针）、`composer.head`、`composer.payload`；拖文件进来的那一层盖在整页上（挂在 `body` 上，和灯箱一样） | `max_files`、`max_mib`、`count_lines_max` |
| `jobs` | 可选 | `slots`、`core`、`sessions`、`chat`、`composer` | — | — | `composer.footer`、`composer.float` | `tick_ms` |
| `asking` | 可选 | `slots`、`chat`、`composer`、`core` | — | — | `composer.takeover`；了结以后留下的经 `chat.item`（键 `asking`）画在她那一轮里 | `max_vh`、`preview_min_width`、`esc_window_ms` |
| `setup` | 可选 | `slots`、`chat`、`composer`、`core`、`commands`、`storage` | — | — | `composer.above`（order 90：空会话的「选择人格」「设置工作区」）、`stage.info`（开着的会话左上角）、`settings.section`（「人格」「预设」两页，点开原地编辑）、`settings.editor`（键 `persona.default`）；登记 `/workspace` | — |
| `mascot` | 可选 | `slots`、`composer`、`chat`、`sessions` | — | — | —（整页最前面一层，挂在 `body` 上，和灯箱一样；台子照输入框、命令列表、后台任务浮层量） | 模型的数（形状、脸、灯光）、`pixel`、`cols`、`rows`、平常站在哪、重力、落地、被带着走、拖、待机、走动、跳、动作、手里的东西的像素图（模型照 TUI 的 `mascot.json`） |
| `backstage` | 可选 | `core`、`host`、`widgets~`、`icons?` | `backstage`（`open(编号, widget?)`、`href(编号, widget?)`） | — | —（软件的独立整页，盖满窗口的一层，挂在 `body` 上；路由照宿主的 `route`：`#package=<编号>`） | — |
| `widgets` | 可选 | `core`、`host`、`slots`、`chat`、`composer~`、`backstage~`、`icons?` | `widgets`（`page(包, 块)`：整页的内容） | — | `stage.home`（新会话首页）、`stage.panel`（右边一栏的「面板」）、`composer.status`（输入框下面那一行的右边）；整页经 `backstage` | — |

服务 `chat`：`current()` 正在看的会话、`scroller` 对话区滚的那一层、`list` 正文那一列、`onPrompts(fn)` 你说的话（先给现在的一份，以后每画一次给一份）、`open(id)` 看另一个会话（子代理的会话第一次看时才读）、`running()` 正在看的会话在不在回答、`home()` 家目录、`files` 打开、选中本机文件，打开文件夹，复制路径，做完提示哪一句（`src/lib/open-file.js`；`actions(路径, {copy})` 交回那几个按钮的图标、字、做什么，软件包照自己的样子画）、`interrupt()` 打断正在看的会话（照两下 `Esc`）、`reveal()` 正文末尾（`chat.tail`）来了新的，回到跟着最新的、露出它、`anchor(node)` 把一个节点钉在这时正文里最后一块的后面（交回钉在哪，之后的接在它下面）、`place(where, node)` 照交回的位置再钉一次（换了会话回来）。服务 `markdown`：`codeBlock`、`copy`。服务 `lightbox`：`open({url, name, workspace, vector})`。服务 `theme`：`current()`、`dark()`、`next()`。服务 `commands`：`register(规格, 做法)`（跟着登记的包撤回）、`list()`。事件：`view.changed`（对话区画了一次：`{session, running, queued, todos, entries, status, compacting}`；`compacting` 是正在压缩，运行状态行这时不写，2026-11-02）、`session.opened`（看哪个会话，`null` 是还没开的新会话）、`session.created`（`{from, to}`：新会话第一句话发出去、会话开了）、`theme.changed`。挂载位 `markdown.code` 的一件：`render({text, say})` 交回一个节点；挂的变了，回答整个重画，滚到哪留着。服务 `composer`：`say(字, 好消息)` 提示一句、`changed()` 跟着发的东西变了（发送按钮重看一遍）、`input` 写字的那个框、`focus()`、`takeover(开不开)` 挂载位 `composer.takeover` 占不占着框（框的高度缓过去，收回时焦点回到写字的地方）。挂载位 `composer.payload` 的一件不画：`has()` 有没有要跟着发的、`busy()` 还在准备（这时不能发）、`take()` 交出来并清掉（`{attachments: […]}` 这样的一块，合进 `session.send` 的参数）、`putBack(交出去的)` 核心拒了，放回来。

还在 `app` 里的：人格、媒体卡片、链接卡片、公式、代码高亮、预览工作区、斜杠命令、消息的按钮、左栏的临时浮出，和基础系统本身（页面骨架、对话区、输入框、左栏、时间线、Markdown）。你的话里的附件由基础系统画（停用了 `attachments`，读回来的附件照样看得到）。

### 在哪

| 代码 | 管什么 |
|---|---|
| `web-demo/src/kernel/context.js` | 上下文：效果和撤回、服务、事件、纤程的状态 |
| `web-demo/src/kernel/loader.js` | 发行版和个人那一层合起来的包列表；对账、加载、撤回、重装；每个包的样式 |
| `web-demo/src/kernel/config.js` | 设置项的清单、校验、分层、来源 |
| `web-demo/src/kernel/language.js` | 界面语言：内核的设置项 `language`、照浏览器的语言认、`/language` 浮层里的几行（`options`）（`web.md`「界面语言」） |
| `web-demo/src/model/history.js` | 输入历史：记什么、`↑` `↓` 怎么翻、两下 `Esc` 清掉的那句、列表怎么搜、一条切成几段（`web.md`「输入历史」） |
| `web-demo/src/ui/history.js` | 输入历史列表（`Ctrl+R`） |
| `web-demo/src/model/mention.js` | `@` 选文件：光标前面的 `@` 词、两种找法、写进话里的路径、`Tab` 进目录（`web.md`「`@` 选文件」） |
| `web-demo/src/ui/mention.js` | `@` 选文件的列表；列、找问核心（`src/core/files.js`：`fs.list`、`fs.find`，核心施工 W-2） |
| `web-demo/src/ui/picker.js` | 选一样的浮层（`/language`）：浮在输入框上面，`↑` `↓` 选、`Enter` 选定、`Esc` 关，悬停选中、点一下选定 |
| `web-demo/src/kernel/slots.js` | 挂载位：声明、挂、三种的排法、兜底、各自兜错 |
| `web-demo/src/kernel/seams.js` | 职能：提供者、怎么选 |
| `web-demo/src/kernel/boot.js` | 起内核：编进内核的服务、读发行版、加载、状态页 |
| `web-demo/src/kernel/themes.js` | 外观包（核心 TH-1）：从 `package.list` 挑带网页外观的、清单的编号和种类、订 `packages` 跟着装卸（「外观包」） |
| `web-demo/src/kernel/prefs.js` | 个人那一层跟着人走：订核心的 `prefs`、照整份换，改了只送改了的键，推来的照它换，掉了队、重连重订；第一次连上搬原来的；旧核心照只记在这台浏览器里；超过上限的退回 |
| `web-demo/src/kernel/run-status.js` | 运行状态的公开事件 `status.changed`：听 `view.changed`、问核心 `status.words`、跟着核心推的 `status.words.changed` 换词，变了才发（算的那一份在 `src/model/run-status.js`；`web.md`「运行状态行」第 1c 条） |
| `web-demo/src/kernel/storage.js` | 这台设备上存的：键带账号，旧的不分账号的键第一次读时搬过来，读写兜着 |
| `web-demo/src/kernel/services.js` | 编进内核的服务的名字（实现现在还在 `src/core/`，搬进内核的时候挪过来） |
| `web-demo/src/host/` | 宿主：`browser.js` 经桥的那一份（连核心的线和口令、地址、上传、选文件、拖放、缩略图、外链、剪贴板）；`served.js` 经网页软件的那一份（`/ws`、`/media` 的票据、`/page`、`/theme`），桌面窗口也用它；`notify.js` 系统通知（浏览器的 `Notification`）；`files.js` 两份共用的文件处理（选文件、拖放、读附件、存法） |
| `web-demo/src/lib/` | `dom.js`（造节点、图标、量位置：整页放大以后换回 CSS 像素）、`mount.js`（把一个 list 挂载位画进一个节点）、`text.js`（模板、照路径取一句）、`format.js`（数的写法）、`motion.js`（退场：加 `is-leaving`、等动画走完再收，退到一半又出来的停掉退场；在流里占着地方的一块用 `unfold`，高度从 0 长出来、收回去；见 `web.md`「动效」）、`jobs.js`（一个会话派出去的任务：在跑还是结束了、怎么排、挂在它下面的子代理；后台任务的浮层和左栏的树都照它）、`open-file.js`（打开、选中本机文件，复制路径，做完提示哪一句）；以后搬进来的有 Markdown 解析 |
| `web-demo/packages/<编号>/` | 软件包 |
| `web-demo/distro.json` | 发行版 |

### 守着它的

| 测试 | 查什么 |
|---|---|
| `tests/kernel/context.test.js` | 撤回照反序、只撤一次；缺服务等着、来了就绪、换了重来；没声明的服务碰了报错；`apply` 抛错只它故障 |
| `tests/kernel/prefs.test.js` | 订上拿整份照它换（一样的不重新对账）；本地改当场换、只送改了的键、一件件送；推来的整份照它换；掉了队重订；第一次连上核心空的推一次原来的、不空的以核心为准、推着断了接着推；旧核心、不是界面包照只记在这台浏览器里；超过上限的说一句、退回；断着时改的重订以后再送 |
| `tests/kernel/config.test.js` | 三层合出最终值和来源；个人那一层写错的那一项退回下一层；改回出厂；`live` 和 `reload` |
| `tests/kernel/slots.test.js` | 三种挂载位的排法；独占的盖住、拿掉露出原来的；兜底；没声明的挂进去报错；声明的包撤回，里面挂的一起收掉 |
| `tests/kernel/run-status.test.js` | `status.changed` 的形状；一登记就拿到现在的（`null` 或对象）；哪一格变了、核心推了新的词才再发，没变的不发；晚到的回应不盖掉推来的词；旧核心词是 `null`；停用了 `pulse` 照样有，没有软件包自己发它 |
| `tests/kernel/seams.test.js` | 配置写了的赢；只有一个能用的用它；不止一个没写的报错 |
| `tests/kernel/loader.test.js` | 按 `id` 对账：新增、拿掉、停用、改配置 |
| `tests/kernel/themes.test.js` | 外观包（2026-11-02）：只挑带网页外观的、编号放不进地址的和撞了编号的不要；清单的编号照核心的、种类一律可选；起来时订 `packages`、订不上照 `package.list`；换不到票据的照样列着、加载时故障；推来装了的当场加载、卸了的撤下；升级了、加载过又装回来的只说一句刷新；掉了队重订；一件件来 |
| `tests/boundaries.test.js` | 软件包只 `import` `lib/` 和自己的文件；内核不 `import` 软件包；每份清单合法（设置项的出厂值过得了自己的校验，`inject` 的服务有人提供） |
| `tests/packages/*.test.js` | 每个可选包停用了，兜底接得住（照挂载位和职能的表查，不起浏览器） |
| `tests/host.test.js` | 平台的 API 只在 `src/host/` 里用（「宿主」的「页面自己守的」第 1 条，照源码查）；浏览器那一份的地址带口令、下载带名字；这台设备上存的按账号分开、旧键搬过来、读写抛错不致命；连核心只认一条像 WebSocket 的线；直接连网页软件的那一份问正在跑的网页软件是哪一版（`GET /listen` 的 `version`，miyu-agent/miyu#108） |

### 怎么搬

一步一步，每步测试先写、先红，搬完现有的测试照旧全绿、页面行为不变：

1. 内核：上下文、配置、挂载位、职能、加载器，带各自的测试。
2. 起页面改成经内核：编进内核的服务接上现在的连接、会话仓库、投影；现有的整页先当一个基础系统的包跑起来。
3. 从这个大包里一件件拆出软件包，拆一件加一条「停用它兜底接得住」：主题、人格、灯箱、mermaid、媒体卡片、链接卡片、公式、代码高亮、预览工作区、跳转条、待办、运行状态行、斜杠命令、消息的按钮、左栏的临时浮出；它们的数和字从 `resources/` 搬进各自的清单。
4. 基础系统拆成页面骨架、对话区、输入框、左栏、时间线、Markdown 几个包，声明各自的挂载位。
5. 设置页、软件包页，`/pkg`、`/config`。

### 出处

- `00-设计理念.md` 第三、四节；`05-内核接口.md` 第一、二、九节；`12-进程形态与分发.md` R6、R8；`14-配置.md` 第二、三、六节；设计 21 X2。
- Cordis 的论文和 deepseek-harness 的网页（`docs/architecture.md`、`docs/cordis-primer.md`、`docs/capability-seams.md`、`packages/client/runtime/src/client/slots.ts`、`packages/client/ui-theme/`、`packages/client/ui-settings/`）。
