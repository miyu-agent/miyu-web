//! 几个路径在不在、是文件还是文件夹（`/exists`，2026-12-23）：页面拿模型写在正文里的字来问，在的才画成能点的。
//!
//! 页面是自动问的，没有人点过，字是模型写的（可能照着网页、别人的文件写），所以：
//!
//! - Windows 上只碰本机盘上的路径：`\\server\share` 这类的、路上的链接指到别的机器去的，一律不碰文件、直接当不在。问一下那里有没有这个
//!   文件，Windows 就把这个人的登录凭据发给那台机器了（`winpath::settle`）。
//! - 只认绝对路径和 `~/…`；只说是文件还是文件夹，FIFO、设备、套接字当不在。
//! - 在阻塞线程里问：慢的盘不卡住别的请求。

use std::path::Path;

use crate::launch::Env;
use crate::{reveal, winpath};

/// 一次最多问几个。
pub const MOST: usize = 64;

/// 从查询串里拆出要问的路径：每一个 `path=`，照写的先后（同名的键写几次就是几个）。解不开的是 `None`、占着它的位置；多于 [`MOST`] 个的
/// 整个不认。`decode` 解 `%xx`，`+` 在这里先换成空格。
pub fn asked(query: &str, decode: impl Fn(&str) -> Option<String>) -> Option<Vec<Option<String>>> {
    let paths: Vec<_> = query
        .split('&')
        .filter_map(|pair| pair.strip_prefix("path="))
        .map(|value| decode(&value.replace('+', " ")))
        .collect();
    (paths.len() <= MOST).then_some(paths)
}

/// 问这几个，交回给页面的 JSON：`{"kinds": ["file", "dir", null, …]}`，和问的一一对应。
pub async fn exists(paths: Vec<Option<String>>) -> String {
    exists_with(paths, Env::current()).await
}

async fn exists_with(paths: Vec<Option<String>>, env: Env) -> String {
    let count = paths.len();
    let home = env.home();
    let looked = tokio::task::spawn_blocking(move || {
        paths
            .iter()
            .map(|path| kind(path.as_deref()?, home.as_deref()))
            .collect()
    })
    .await;
    let kinds: Vec<Option<&str>> = looked.unwrap_or_else(|error| {
        tracing::warn!(target: crate::TARGET, %error, "paths not looked at");
        vec![None; count]
    });
    serde_json::json!({ "kinds": kinds }).to_string()
}

/// 一个路径是什么。
fn kind(path: &str, home: Option<&Path>) -> Option<&'static str> {
    let mut full = reveal::expand(path, home)?;
    if cfg!(windows) {
        full = winpath::settle(full.to_str()?, &part)?.into();
    }
    let meta = std::fs::metadata(full).ok()?;
    if meta.is_file() {
        Some("file")
    } else if meta.is_dir() {
        Some("dir")
    } else {
        None
    }
}

/// 路上的一段是什么：只看它自己，不跟链接。
fn part(path: &str) -> winpath::Part {
    match std::fs::symlink_metadata(path) {
        Err(_) => winpath::Part::Gone,
        Ok(meta) if !meta.is_symlink() => winpath::Part::Plain,
        Ok(_) => std::fs::read_link(path)
            .ok()
            .and_then(|target| target.to_str().map(str::to_string))
            .map_or(winpath::Part::Gone, winpath::Part::Link),
    }
}

#[cfg(test)]
mod tests;
