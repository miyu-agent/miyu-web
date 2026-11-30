## Miyu 网页

这个仓库是 Miyu 的网页界面，分三块：

- 网页软件 `miyu-web`（`crates/miyu-web`）：只听本机的端口给页面，把浏览器的 WebSocket 转成核心协议；
- 它用的底子 `miyu-webserve`（`crates/miyu-webserve`）；
- 页面本身（`web-demo/`）：原生 JavaScript、ES 模块，不用框架，也不用构建。

核心在 [miyu-agent/miyu](https://github.com/miyu-agent/miyu)，这里在 `Cargo.toml` 里用 git 依赖钉住核心的一个提交。

### 常用命令

```bash
cargo fmt --check                                            # 格式
cargo clippy --all-targets --locked -- -D warnings           # clippy，警告当错
cargo doc --no-deps --document-private-items --locked        # 文档，也要零警告
cargo test --locked --no-fail-fast                           # Rust 的测试
MIYU_RESOURCES=<核心检出>/resources node --test 'web-demo/tests/**/*.test.js'   # 页面的纯逻辑测试，要读核心的出厂资源
cargo clippy --manifest-path web-demo/bridge/Cargo.toml --all-targets --locked -- -D warnings   # 演示用的桥
cargo xtask licenses                                         # 第三方依赖的许可证，加了、升了依赖时跑
cargo xtask privacy                                          # 被跟踪的文本里有没有带真实用户名的路径
```

页面的纯逻辑测试里，`<核心检出>` 可以是 `Cargo.toml` 钉住的那个提交在 cargo 缓存里的检出，CI 就是这样找的。

### 规矩

- **用核心**：只经门面 crate `miyu-client` 用核心的代码，不直接依赖核心里别的 crate；门面缺的东西在核心仓库提。测试里假扮核心的那几样（`miyu-ipc`、`miyu-store`）只放在开发依赖里，和门面钉同一个提交。
- **协议**：协议、事件的形状以核心仓库的 `docs/zh/reference/` 和 `internal/blueprint/` 为准；要改协议的先在核心仓库提。
- **升级核心**：一起改仓库根 `Cargo.toml` 里钉住的提交（三行）和 `web-demo/bridge/Cargo.toml` 里那一行，三个平台的 CI 都过了再合。
- **代码**：每个 `.rs` 文件不超过 500 行，测试也算；clippy `-D warnings`；不吞错误，不写 `let _ =`、`.ok()` 把错误扔掉。页面的代码按软件包分在 `web-demo/packages/` 里，一个包一件事，写法见 `docs/blueprint/web/architecture.md`。
- **测试**：改了行为先写一条能证明问题的测试，修之前它是红的，修完变绿。真跑起来测时，数据根用沙箱（`MIYU_HOME` 指到单独的目录），不碰 `~/.miyu`，不重启别人在用的核心；密钥和地址只放在命令里，不写进文件。
- **合进 main**：推 `step/` 开头的分支跑 CI，三个平台都过了再快进合进 main。
- **提交信息**：和核心仓库一致，见核心 AGENTS.md「施工的规矩」一节。标题写 `<类型>(<范围>): <这次改动的效果，说人话> (<编号>)`，类型是 `feat`、`fix`、`perf`、`refactor`、`docs`、`test`、`chore` 之一，例如 `fix(登录): 停用的账号登录时说「已停用」 (W-335)`；没有编号的不写括号。标题不写只有内部才懂的说法，也不写实现细节。正文三段：为什么、改了什么、怎么验。一件事一个提交，图纸、字表和代码进同一个提交；已经推了的不改。
- **给人看的字**：三种语言，中文是正本，不写死在代码里。界面上只放人要的，说法照通用软件的短句；控件不画描边。
- **样式**：颜色、圆角、字体用主题的 CSS 变量（`web-demo/styles/tokens.css`、`base.css`），不写死颜色值；样式里画了东西的类要在 `web-demo/resources/parts.json` 里有部件名（测试会查）。
- **图纸**：在 `docs/blueprint/`（`web.md`、`web-ui.md`、`web-module.md`、`webserve.md`、`web/`）；改了界面先改图纸。
- **安全**：仓库是公开的，被 git 跟踪的文本里不写带真实用户名的路径、本机的临时目录、密钥和内网地址。推之前跑 `cargo xtask privacy`（CI 也跑）；测试要用家目录时，写 `xtask/src/privacy.rs` 里列的虚构名字。加第三方依赖之前先看许可证：仓库是 AGPL-3.0-or-later，依赖要能和它合在一起发。页面里核心、软件包、用户给的字一律当字画（`textContent`），不当 HTML。
- **平台**：Linux、macOS（M 系列）、Windows 都要编得过、测试过；页面的纯逻辑测试和演示的桥只在 Linux 上跑。
