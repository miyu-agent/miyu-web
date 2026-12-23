//! 用默认程序打开一个本机的文件（`/open`，2026-12-23 项目主人：改过的文件要能直接打开）。浏览器开不了本机的文件，由和页面在同一台
//! 电脑上的网页软件、桥替它开。
//!
//! - Linux 照终端的「用程序开」（终端仓库 `tui.md`「展示」第 7 条）：照文件本身问 `xdg-mime` 是什么种类、默认程序是哪个桌面文件，
//!   `gio launch` → `gtk-launch` → `xdg-open`；没有默认程序的交浏览器。macOS `open`，Windows `rundll32 url.dll,FileProtocolHandler`
//!   （不经过 `cmd`）。都没有的交「开不了」。
//! - 打开就会运行的（`runs`）不开，改成在文件管理器里选中；链接照它指向的真实文件判。
//! - 文件夹用文件管理器打开。FIFO、设备、套接字不开，当不在。路径一定是绝对的，当一个参数交给程序，不经 shell。

use std::ffi::OsStr;
use std::path::{Path, PathBuf};

use crate::launch::{Env, Launcher, Step};
use crate::{reveal, runs, select, winpath};

/// 开的结果。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Opened {
    /// 交给程序开了。
    Opened,
    /// 打开就会运行的：没开它，在文件管理器里选中了。
    Revealed,
    /// 不在，或者不是文件、文件夹。
    Missing,
    /// 这台电脑上没有能开它的程序。
    Unavailable,
}

impl Opened {
    /// 回给页面的 JSON：`{"ok": true}`、`{"revealed": true}`、`{"missing": true}`、`{"unavailable": true}`。
    pub fn json(&self) -> &'static str {
        match self {
            Opened::Opened => r#"{"ok":true}"#,
            Opened::Revealed => r#"{"revealed":true}"#,
            Opened::Missing => r#"{"missing":true}"#,
            Opened::Unavailable => r#"{"unavailable":true}"#,
        }
    }
}

/// Linux 上没设 `$BROWSER` 时挨个试的浏览器（同终端）。
const BROWSERS: [&str; 7] = [
    "firefox",
    "chromium",
    "chromium-browser",
    "google-chrome",
    "google-chrome-stable",
    "brave-browser",
    "microsoft-edge",
];

/// 要开的是什么。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum What {
    Folder,
    /// 打开就会运行的（macOS 的包也是，它是文件夹）。
    Runs,
    /// 平常的文件；`exec`：有执行位。
    File {
        exec: bool,
    },
}

/// 打开 `path`（页面交来的写法，`~`、`~/…` 照家目录接）。
pub async fn open(path: &str) -> Opened {
    open_with(path, Env::current()).await
}

async fn open_with(path: &str, env: Env) -> Opened {
    let os = std::env::consts::OS;
    let Some(full) = reveal::expand(path, env.home().as_deref()) else {
        return Opened::Missing;
    };
    let pathext = env
        .get("PATHEXT")
        .map(|list| list.to_string_lossy().into_owned());
    let file = full.clone();
    let looked = tokio::task::spawn_blocking(move || look(os, &file, pathext.as_deref())).await;
    let what = match looked {
        Ok(Some(what)) => what,
        Ok(None) => return Opened::Missing,
        Err(error) => {
            tracing::warn!(target: crate::TARGET, %error, "file not looked at");
            return Opened::Unavailable;
        }
    };
    let launcher = Launcher::new(env);
    let steps = match what {
        What::Runs => return selected(&launcher, os, &full).await,
        // macOS 上走到这里的都不是包（包在上面），照开这个文件夹本身
        What::Folder if os == "macos" => vec![Step::start("open", [&full])],
        What::Folder => select::folder(os, &full),
        What::File { .. } if os == "windows" => vec![windows(&full)],
        What::File { .. } if os == "macos" => {
            // 没有默认程序的，`open` 的退出码不是 0
            let mut steps = vec![Step::start("open", [&full])];
            steps.extend(browsers(os, &full, launcher.env()));
            steps
        }
        What::File { exec } => return linux(&launcher, &full, exec).await,
    };
    opened(launcher.first(&steps).await, &full)
}

/// 看 `file` 是什么：不在、不是文件也不是文件夹、Windows 上备用数据流的写法交 `None`。
fn look(os: &str, file: &Path, pathext: Option<&str>) -> Option<What> {
    if os == "windows" && winpath::has_stream(&file.to_string_lossy()) {
        return None;
    }
    let meta = std::fs::metadata(file).ok()?;
    if !meta.is_file() && !meta.is_dir() {
        return None;
    }
    let runs = |path: &Path| {
        path.file_name()
            .is_some_and(|name| runs::name_runs(os, &name.to_string_lossy(), pathext))
    };
    if meta.is_dir() {
        let package = os == "macos"
            && (runs(file) || real(file).is_none_or(|real| runs(&real)) || bundle(file));
        return Some(if package { What::Runs } else { What::Folder });
    }
    // 说不清链接指到哪儿的当会跑
    let exec = crate::launch::executable(&meta);
    let runs = runs(file) || real(file).is_none_or(|real| runs(&real)) || (os == "macos" && exec);
    Some(if runs {
        What::Runs
    } else {
        What::File { exec }
    })
}

/// 链接指到底的那个文件。有的盘（内存盘这类）问不出真实路径：不是链接的就是它自己，是链接的交 `None`。
fn real(file: &Path) -> Option<PathBuf> {
    match std::fs::canonicalize(file) {
        Ok(real) => Some(real),
        Err(_) => std::fs::symlink_metadata(file)
            .is_ok_and(|meta| !meta.is_symlink())
            .then(|| file.to_path_buf()),
    }
}

/// macOS 的包：名字不在单子上的（`.prefPane` 这类），照里面有没有 `Contents/Info.plist` 认。
fn bundle(dir: &Path) -> bool {
    dir.join("Contents").join("Info.plist").is_file()
}

/// Windows：交给系统的处理程序，不经过 `cmd`（文件名里的 `&` 会被它当成命令分隔）。没有默认程序的由系统自己问人用什么开。
fn windows(file: &Path) -> Step {
    let path = winpath::plain(&file.to_string_lossy());
    Step::start(
        "rundll32",
        ["url.dll,FileProtocolHandler".to_string(), path],
    )
}

async fn linux(launcher: &Launcher, file: &Path, exec: bool) -> Opened {
    let kind = launcher
        .ask(
            "xdg-mime",
            &["query".as_ref(), "filetype".as_ref(), file.as_os_str()],
        )
        .await;
    if kind.as_deref().is_some_and(runs::kind_runs) {
        return selected(launcher, "linux", file).await;
    }
    let id = match &kind {
        Some(kind) => default_program(launcher, kind).await,
        None => None,
    };
    if let Some(id) = id {
        if runs::runner(&id) {
            return selected(launcher, "linux", file).await;
        }
        let gtk = Step::start("gtk-launch", [OsStr::new(&id), file.as_os_str()]);
        let steps: Vec<Step> = desktop_file(launcher.env(), &id)
            .map(|desktop| {
                Step::start(
                    "gio",
                    ["launch".as_ref(), desktop.as_os_str(), file.as_os_str()],
                )
            })
            .into_iter()
            .chain([gtk])
            .collect();
        if launcher.first(&steps).await {
            return Opened::Opened;
        }
        // `xdg-open` 自己另认一遍程序，认成什么这里管不着：有执行位的不交给它
        if exec {
            return selected(launcher, "linux", file).await;
        }
        if launcher.first(&[Step::start("xdg-open", [file])]).await {
            return Opened::Opened;
        }
    }
    opened(
        launcher
            .first(&browsers("linux", file, launcher.env()))
            .await,
        file,
    )
}

/// 开它的默认程序（桌面文件的名字）；没有的是 `None`。`text/…` 自己没有的照 `text/plain` 的（脚本、源码，种类的规范里它们都是纯文本）。
async fn default_program(launcher: &Launcher, kind: &str) -> Option<String> {
    let ask = |kind: String| async move {
        launcher
            .ask(
                "xdg-mime",
                &["query".as_ref(), "default".as_ref(), kind.as_ref()],
            )
            .await
    };
    match ask(kind.to_string()).await {
        None if kind.starts_with("text/") && kind != "text/plain" => {
            ask("text/plain".to_string()).await
        }
        found => found,
    }
}

/// 桌面文件在哪：`XDG_DATA_HOME`（没设的 `~/.local/share`）在前，接着 `XDG_DATA_DIRS`（没设的 `/usr/local/share:/usr/share`），
/// 头一个有它的目录里的 `applications/<名字>`。
fn desktop_file(env: &Env, id: &str) -> Option<PathBuf> {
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
        .map(|dir| dir.join("applications").join(id))
        .find(|file| file.is_file())
}

/// 交浏览器的几样：`$BROWSER` 里写的（冒号隔开的几个，带 `%s` 的把它换成路径），再试认识的。
fn browsers(os: &str, file: &Path, env: &Env) -> Vec<Step> {
    let listed = env
        .get("BROWSER")
        .map(|list| list.to_string_lossy().into_owned());
    let mut steps: Vec<Step> = listed
        .as_deref()
        .unwrap_or_default()
        .split(':')
        .filter_map(|entry| {
            let mut words = entry.split_whitespace();
            let program = words.next()?;
            let path = file.to_string_lossy();
            let mut args: Vec<String> = words.map(|word| word.replace("%s", &path)).collect();
            if !entry.contains("%s") {
                args.push(path.into_owned());
            }
            Some(Step::start(program, args))
        })
        .collect();
    if os == "macos" {
        steps.push(Step::start(
            "open",
            ["-a".as_ref(), "Safari".as_ref(), file.as_os_str()],
        ));
    } else {
        steps.extend(BROWSERS.iter().map(|name| Step::start(name, [file])));
    }
    steps
}

/// 不开，在文件管理器里选中。
async fn selected(launcher: &Launcher, os: &str, file: &Path) -> Opened {
    if launcher.first(&select::file(os, file)).await {
        Opened::Revealed
    } else {
        opened(false, file)
    }
}

fn opened(done: bool, file: &Path) -> Opened {
    if done {
        return Opened::Opened;
    }
    tracing::warn!(target: crate::TARGET, file = %file.display(), "nothing opens it");
    Opened::Unavailable
}

#[cfg(test)]
mod tests;
