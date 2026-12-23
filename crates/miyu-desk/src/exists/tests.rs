//! 几个路径在不在：照问的先后一一对应；Windows 上不碰别的机器。

use super::*;

fn plain(text: &str) -> Option<String> {
    (!text.contains("%FF")).then(|| text.replace("%2F", "/"))
}

#[test]
fn every_path_is_kept_in_order_even_the_unreadable_ones() {
    let got = asked("k=1&path=%2Fa+b&path=%FF&path=&path=%2Fc", plain).expect("不多");
    let some = |text: &str| Some(text.to_string());
    assert_eq!(got, [some("/a b"), None, some(""), some("/c")]);
    assert_eq!(asked("", plain), Some(vec![]));
}

#[test]
fn more_than_the_most_is_refused() {
    let many = |count: usize| vec!["path=%2Fa"; count].join("&");
    assert_eq!(asked(&many(MOST), plain).map(|paths| paths.len()), Some(64));
    assert_eq!(asked(&many(MOST + 1), plain), None);
}

#[cfg(unix)]
#[tokio::test]
async fn files_folders_and_the_rest() {
    let dir = std::env::temp_dir().join(format!("miyu-exists-{}", std::process::id()));
    std::fs::create_dir_all(dir.join("w")).expect("建测试目录");
    std::fs::write(dir.join("w/报告 1.md"), "x").expect("写得进");
    let _socket = std::os::unix::net::UnixListener::bind(dir.join("s")).expect("听得了");
    let env = Env::of(&[("HOME", dir.as_os_str())]);
    let at = |name: &str| Some(dir.join(name).display().to_string());
    let paths = vec![
        at("w/报告 1.md"),
        None,
        Some("~/w".to_string()),
        at("no"),
        Some("w".to_string()),
        Some("~/w/报告 1.md".to_string()),
        at("s"),
        Some("/dev/null".to_string()),
        Some("a\0b".to_string()),
    ];
    assert_eq!(
        exists_with(paths, env).await,
        r#"{"kinds":["file",null,"dir",null,null,"file",null,null,null]}"#
    );
    std::fs::remove_dir_all(&dir).expect("清测试目录");
}

/// 本机的共享（管理员开得了）走的也是网络那一套：在也当不在，链接指过去的也一样。
#[cfg(windows)]
#[test]
fn network_paths_are_not_asked_about() {
    assert_eq!(kind(r"C:\Windows", None), Some("dir"));
    assert_eq!(kind(r"C:\Windows\explorer.exe", None), Some("file"));
    for path in [
        r"\\localhost\c$\Windows",
        "//localhost/c$/Windows",
        r"\\?\UNC\localhost\c$\Windows",
    ] {
        assert_eq!(kind(path, None), None, "{path}");
    }
    assert_eq!(kind("~/Windows", Some(Path::new(r"C:\"))), Some("dir"));
    assert_eq!(
        kind("~///localhost/c$/Windows", Some(Path::new(r"C:\"))),
        None
    );
    let link = std::env::temp_dir().join(format!("miyu-exists-{}", std::process::id()));
    // 没开开发者模式、不是管理员的建不了链接，这一段就不查
    if std::os::windows::fs::symlink_dir(r"\\localhost\c$\Windows", &link).is_ok() {
        assert_eq!(
            kind(&link.display().to_string(), None),
            None,
            "指到共享上的链接"
        );
        std::fs::remove_dir(&link).expect("删得掉链接");
    }
}
