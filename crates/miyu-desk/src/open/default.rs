//! Linux 上照种类找默认程序，没有的时候算不算纯文本（和终端 `src/launch/linux.rs` 同一条规矩，2026-12-23）。
//!
//! 脚本、源码、配置文件的种类常常没有登记程序，照纯文本的开，不然落到浏览器里：
//!
//! - `text/html`、`application/xhtml+xml`、`image/…`（svg 也是）不算，照旧交浏览器（2026-10-24 项目主人：点 `.html` 进了编辑器）；
//! - 别的 `text/…` 都算；
//! - 不是 `text/` 打头的（GNOME 上 `.toml`、`.yaml`、`.json` 认成 `application/…`），共享种类库里写着它是 `text/plain` 的子类就算。

use std::collections::HashSet;
use std::ffi::OsStr;
use std::io::ErrorKind;
use std::path::PathBuf;

use crate::launch::{Env, Launcher};

const PLAIN: &str = "text/plain";
/// 种类库里顺着父类最多往上找几层。
const CLIMB: usize = 8;

/// 开它的默认程序（桌面文件的名字）：自己没有、算纯文本的照 `text/plain` 的；都没有的是 `None`。
pub(super) async fn program(launcher: &Launcher, kind: &str) -> Option<String> {
    let own = ask(launcher, kind).await;
    if own.is_some() || kind == PLAIN || !is_text(kind, launcher.env()) {
        return own;
    }
    ask(launcher, PLAIN).await
}

async fn ask(launcher: &Launcher, kind: &str) -> Option<String> {
    launcher
        .ask(
            "xdg-mime",
            &["query".as_ref(), "default".as_ref(), kind.as_ref()],
        )
        .await
}

/// 没有自己的默认程序的 `kind` 算不算纯文本。
fn is_text(kind: &str, env: &Env) -> bool {
    if matches!(kind, "text/html" | "application/xhtml+xml") || kind.starts_with("image/") {
        return false;
    }
    kind.starts_with("text/") || under_plain(kind, env)
}

/// 共享种类库里 `kind` 是不是 `text/plain` 的子类：`mime/subclasses` 一行一对「子类 父类」，一个种类可以有好几个父类。用到时才读，不留着。
fn under_plain(kind: &str, env: &Env) -> bool {
    let library: Vec<String> = data_dirs(env).filter_map(subclasses).collect();
    let pairs: Vec<(&str, &str)> = library
        .iter()
        .flat_map(|text| text.lines())
        .filter_map(|line| line.trim().split_once(' '))
        .collect();
    let mut seen = HashSet::from([kind]);
    let mut level = vec![kind];
    for _ in 0..CLIMB {
        // 见过的不再走：写成一圈的到这里就没有下一层了
        level = pairs
            .iter()
            .filter(|(child, _)| level.contains(child))
            .map(|(_, parent)| *parent)
            .filter(|parent| seen.insert(parent))
            .collect();
        if level.contains(&PLAIN) {
            return true;
        }
        if level.is_empty() {
            return false;
        }
    }
    false
}

/// 一个数据目录里的那一份；没有的、读不出来的当没有（后一样记一行）。
fn subclasses(dir: PathBuf) -> Option<String> {
    let file = dir.join("mime").join("subclasses");
    match std::fs::read_to_string(&file) {
        Ok(text) => Some(text),
        Err(error) => {
            if error.kind() != ErrorKind::NotFound {
                tracing::warn!(target: crate::TARGET, file = %file.display(), %error, "mime subclasses not read");
            }
            None
        }
    }
}

/// 桌面文件在哪：头一个有它的数据目录里的 `applications/<名字>`。
pub(super) fn desktop_file(env: &Env, id: &str) -> Option<PathBuf> {
    data_dirs(env)
        .map(|dir| dir.join("applications").join(id))
        .find(|file| file.is_file())
}

/// 数据目录：`XDG_DATA_HOME`（没设的 `~/.local/share`）在前，接着 `XDG_DATA_DIRS`（没设的 `/usr/local/share:/usr/share`）。
fn data_dirs(env: &Env) -> impl Iterator<Item = PathBuf> {
    let own = env
        .get("XDG_DATA_HOME")
        .map(PathBuf::from)
        .or_else(|| env.home().map(|home| home.join(".local/share")));
    let shared = env
        .get("XDG_DATA_DIRS")
        .unwrap_or(OsStr::new("/usr/local/share:/usr/share"));
    own.into_iter()
        .chain(std::env::split_paths(shared))
        .filter(|dir| dir.is_absolute())
}

#[cfg(all(test, target_os = "linux"))]
mod tests;
