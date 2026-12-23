//! 打开目录、选中文件（`/reveal`）：在这台电脑上用系统的文件管理器打开一个文件夹（蓝图 `web.md`「设置页」第 20 条：技能、脚本两页的
//! 「打开目录」），或者在它的上一层里选中一个文件（2026-12-23）。浏览器开不了本机的文件夹；网页软件、桥和页面在同一台电脑上，由它们开
//! （同 `/pick-dir`）。
//!
//! - 文件只选中，不打开（打开在 [`crate::open`]）；`~`、`~/…` 照家目录接。
//! - 还没建的：只有技能、脚本的文件夹（`MADE`），在 Miyu 的数据根里面、上一层在的建出来再开（核心给的是自己放技能、脚本的文件夹，
//!   还没放过东西的不在）；别的交「不在」，不建（审计 #088：原来上一层在就建，这台电脑上任何能写的地方都能被建出一层目录；2026-12-23 起
//!   名字也要对得上：删掉了的文件不会被建成一个同名的文件夹）。
//! - 哪个系统用哪个程序在 `select`；没有这个程序的交「开不了」，页面退回复制路径。

use std::io::ErrorKind;
use std::path::{Component, Path, PathBuf};

use crate::launch::{Env, Launcher};
use crate::{select, winpath};

/// 还没有的文件夹，叫这两个名字的才建。
const MADE: [&str; 2] = ["skills", "scripts"];

/// 开的结果。
pub enum Revealed {
    /// 开了、选中了。
    Opened,
    /// 不在，或者不是文件、目录。
    Missing,
    /// 这台机器上开不了（没有文件管理器的程序）。
    Unavailable,
}

impl Revealed {
    /// 回给页面的 JSON：`{"ok": true}`、`{"missing": true}`、`{"unavailable": true}`。
    pub fn json(&self) -> &'static str {
        match self {
            Revealed::Opened => r#"{"ok":true}"#,
            Revealed::Missing => r#"{"missing":true}"#,
            Revealed::Unavailable => r#"{"unavailable":true}"#,
        }
    }
}

/// `~`、`~/…` 照家目录接；别的照原样（相对路径不认）。
pub fn expand(path: &str, home: Option<&Path>) -> Option<PathBuf> {
    let rest = if path == "~" {
        Some("")
    } else {
        path.strip_prefix("~/").or_else(|| path.strip_prefix("~\\"))
    };
    let full = match rest {
        Some("") => home?.to_path_buf(),
        Some(rest) => home?.join(rest),
        None => PathBuf::from(path),
    };
    full.is_absolute().then_some(full)
}

/// 要开的那个目录：在的照它（不是目录的不开）；不在的，名字在 `MADE` 里、上一层在、在 `makeable` 里某一个的里面的建出来（数据根；
/// 照真实路径比，链接、`..` 绕不出去）。
pub fn ready(dir: &Path, makeable: &[PathBuf]) -> Option<PathBuf> {
    match std::fs::metadata(dir) {
        Ok(meta) => return meta.is_dir().then(|| dir.to_path_buf()),
        Err(e) if e.kind() != ErrorKind::NotFound => return None,
        Err(_) => {}
    }
    let name = match dir.components().next_back()? {
        Component::Normal(name) => name,
        _ => return None,
    };
    if !MADE.iter().any(|made| name == *made) {
        return None;
    }
    let parent = std::fs::canonicalize(dir.parent()?).ok()?;
    if !parent.is_dir() || !inside_any(&parent, makeable) {
        return None;
    }
    // 照真实路径建，交回页面给的写法（Windows 的真实路径带 `\\?\`，文件管理器不认）
    let made = parent.join(name);
    match std::fs::create_dir(&made) {
        Ok(()) => Some(dir.to_path_buf()),
        Err(e) => {
            tracing::warn!(target: crate::TARGET, dir = %made.display(), error = %e, "folder not made");
            None
        }
    }
}

/// `path`（真实路径）是不是 `roots` 里某一个本身或者在它里面：根照真实路径比，还没有的不算。
fn inside_any(path: &Path, roots: &[PathBuf]) -> bool {
    roots
        .iter()
        .filter_map(|root| std::fs::canonicalize(root).ok())
        .any(|root| path.starts_with(root))
}

/// 要用文件管理器做的事。
enum Wanted {
    /// 打开这个目录。
    Folder(PathBuf),
    /// 选中这个文件。
    File(PathBuf),
}

/// `full` 是目录还是文件；都不是的、不在又不该建的交 `None`。
fn wanted(full: PathBuf, makeable: &[PathBuf]) -> Option<Wanted> {
    if cfg!(windows) && winpath::has_stream(&full.to_string_lossy()) {
        return None;
    }
    if std::fs::metadata(&full).is_ok_and(|meta| meta.is_file()) {
        return Some(Wanted::File(full));
    }
    ready(&full, makeable).map(Wanted::Folder)
}

/// 打开 `path`（页面交来的写法）这个目录，是文件的在上一层里选中它。不在的只在 `makeable`（数据根）里面建，见 [`ready`]。
pub async fn reveal(path: &str, makeable: &[PathBuf]) -> Revealed {
    reveal_with(path, makeable, Env::current()).await
}

async fn reveal_with(path: &str, makeable: &[PathBuf], env: Env) -> Revealed {
    let Some(full) = expand(path, env.home().as_deref()) else {
        return Revealed::Missing;
    };
    let makeable = makeable.to_vec();
    let looked = tokio::task::spawn_blocking(move || wanted(full, &makeable)).await;
    let os = std::env::consts::OS;
    let steps = match looked {
        Ok(Some(Wanted::Folder(dir))) => select::folder(os, &dir),
        Ok(Some(Wanted::File(file))) => select::file(os, &file),
        Ok(None) => return Revealed::Missing,
        Err(error) => {
            tracing::warn!(target: crate::TARGET, %error, "path not looked at");
            return Revealed::Unavailable;
        }
    };
    if Launcher::new(env).first(&steps).await {
        Revealed::Opened
    } else {
        tracing::warn!(target: crate::TARGET, path, "no file manager opens it");
        Revealed::Unavailable
    }
}

#[cfg(test)]
mod tests;
