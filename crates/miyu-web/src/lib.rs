//! 网页软件（`docs/blueprint/web-module.md`「怎么走」第九条、第十一条，施工 W-9）：一个单独的程序，是核心的一个头。
//!
//! - [`serve`]：听 `web.listen` 的一个端口（出厂 `127.0.0.1`），单实例、空闲退出（听局域网时不退）；给页面文件，`/ws` 把浏览器的 WebSocket 一帧一条转成核心
//!   协议的一行一条，经本机传输连核心，不读本机令牌。给页面、核对 Host 和 Origin、`/ws` 照转这几样在共用的
//!   `miyu-webserve` 里（施工 O-16，`webserve.md`「搬家表」）。
//! - `desk`：这台电脑上的几样，只给本机来的、带设备令牌：`/open` 开文件、`/reveal` 开目录或选中文件、`/exists` 问在不在、`/pick-dir` 选目录（crate `miyu-desk`）、`/wallpaper` 桌面壁纸（2026-10-30）。
//! - `follow`：跟着核心的配置推送，`web.listen`、`web.port` 变了当场换监听（2026-10-30）。
//! - `ticket`：`/ticket`，这台电脑上的页面没有凭据时要一张交接票，只认本机来的、页面自己发的（2026-11-03 项目主人：本机就不要凭证了，W-1089）。
//! - [`shutdown`]：`miyu web stop` 和 `/stop`，停掉在跑的网页软件（托盘「停止」「退出」先停它，W-1091）；`miyu web status`（W-1214）。
//! - `listen`：`/listen`，在听的地址、端口；带登录令牌 `POST` 照核心的配置当场换（2026-10-30）。
//! - `media`：`/media`，带登录令牌换票据，照票据一块块给 blob、本机文件，能分段（施工 W-10）。
//! - [`backstage`]：软件后台页，带登录令牌 `POST /page` 换票据，`/p/<票据>/<包>/<路径>` 照 `package.file` 给（施工 F-6 下）。
//! - `theme`：网页外观，带登录令牌 `POST /theme` 换票据，`/t/<票据>/<包>/<路径>` 照 `package.file` 给外观包网页目录里的文件（核心 TH-1）。
//! - [`export`]：导出原始包，带登录令牌 `POST /export`，网页软件照本机令牌叫核心写到自己的临时子目录，`/export/<票据>` 交给浏览器一次、给完删（W-1098）。
//! - [`open`]：`miyu web` 交来的参数：确保 `serve` 在跑，第一次、`--reset` 的照终端的样子出示本机令牌要一次性码，开浏览器
//!   （连核心、开浏览器的那两样在 `miyu-webserve`）。
//! - [`help`]：`miyu web` 的参数、帮助页、写错时怎么说（核心 CL-7 起由网页包自己印）。
//! - [`settings`]：网页包里的 `web.json`（装好在 `resources/packages/webui/`）：内容安全策略、媒体类型的表；端口、空闲多久照清单。
//!
//! 不依赖核心：只用 `miyu-ipc`、`miyu-store`、`miyu-log`、`miyu-webserve`（分层照 `01-架构.md` 第九节第 5 层）。

pub mod backstage;
mod compat;
mod desk;
pub mod export;
mod follow;
pub mod help;
mod listen;
mod media;
pub mod open;
mod port;
pub mod serve;
pub mod settings;
pub mod shutdown;
mod texts;
mod theme;
mod ticket;

/// 运行日志的目标。
const TARGET: &str = "miyu::web";
