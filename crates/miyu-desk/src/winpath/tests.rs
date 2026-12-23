//! Windows 的路径照写法认：哪些有备用数据流、哪些是本机盘上的；往下走的时候一次都不碰别的机器。

use std::cell::RefCell;

use super::*;

#[test]
fn a_colon_after_the_drive_is_a_stream() {
    for path in [
        r"C:\a.txt:b.exe",
        r"C:\a.exe::$DATA",
        "C:/a/b.txt:s",
        r"\\?\C:\a:b",
        r"\\nas\doc\a.txt:b",
    ] {
        assert!(has_stream(path), "{path}");
    }
    for path in [r"C:\a.txt", "C:/a b/c.txt", r"\\?\C:\a", r"\\nas\doc\a.txt"] {
        assert!(!has_stream(path), "{path}");
    }
}

#[test]
fn explorer_paths_use_backslashes_and_no_prefix() {
    assert_eq!(
        plain(r"C:\Users\me/.miyu/root\skills"),
        r"C:\Users\me\.miyu\root\skills"
    );
    assert_eq!(plain(r"\\?\C:\a"), r"C:\a");
    assert_eq!(plain("//nas/doc/a"), r"\\nas\doc\a");
    assert_eq!(plain(r"\\?\UNC\nas\doc"), r"\\nas\doc");
}

/// 照一份假的盘走一遍：`links` 是哪一段是链接、指到哪；`gone` 是不在的。交回走到哪、问过哪几段。
fn walk(path: &str, links: &[(&str, &str)]) -> (Option<String>, Vec<String>) {
    let asked = RefCell::new(Vec::new());
    let look = |part: &str| {
        asked.borrow_mut().push(part.to_string());
        if part.ends_with("gone") {
            return Part::Gone;
        }
        links
            .iter()
            .find(|(at, _)| *at == part)
            .map_or(Part::Plain, |(_, to)| Part::Link((*to).to_string()))
    };
    let got = settle(path, &look);
    (got, asked.into_inner())
}

#[test]
fn other_machines_are_never_touched() {
    for path in [
        r"\\server\share\a.txt",
        "//server/share/a.txt",
        r"/\server\share",
        r"\/server/share",
        r"\\?\UNC\server\share\a.txt",
        "//?/UNC/server/share/a.txt",
        r"\\?\unc\server\share",
        r"\\.\UNC\server\share",
        r"\\.\pipe\x",
        r"\\.\C:\a.txt",
        r"\\?\GLOBALROOT\Device\Mup\server\share",
        r"\??\UNC\server\share",
        r"\\server@SSL\DavWWWRoot\a",
        r"\\127.0.0.1\c$",
        r"\server\share",
        "server",
        r"C:a.txt",
        "",
    ] {
        assert_eq!(walk(path, &[]), (None, vec![]), "{path}");
    }
}

#[test]
fn local_paths_are_walked_one_piece_at_a_time() {
    let (got, asked) = walk(r"C:\Users/me\.\w\..\a.txt", &[]);
    assert_eq!(got.as_deref(), Some(r"\\?\C:\Users\me\a.txt"));
    assert_eq!(
        asked,
        [
            r"\\?\C:\Users",
            r"\\?\C:\Users\me",
            r"\\?\C:\Users\me\w",
            r"\\?\C:\Users\me\a.txt"
        ]
    );
    assert_eq!(walk(r"\\?\d:\a", &[]).0.as_deref(), Some(r"\\?\d:\a"));
    assert_eq!(walk(r"C:\", &[]).0.as_deref(), Some(r"\\?\C:\"));
    let (got, asked) = walk(r"C:\gone\a\b", &[]);
    assert_eq!((got, asked.len()), (None, 1), "不在的到此为止");
}

/// 正文里写的是本机的路径，路上的链接指到别的机器去：跟过去也会把登录凭据发出去。
#[test]
fn links_are_not_followed_to_other_machines() {
    let outside = [
        (r"\\?\C:\w\repo\docs", r"\\evil\share"),
        (r"\\?\C:\w\u", r"\\?\UNC\evil\share"),
        (r"\\?\C:\w\slash", "//evil/share"),
        (r"\\?\C:\w\hop", r"..\w\repo\docs"),
        (r"\\?\C:\w\drive", "D:x"),
    ];
    for path in [
        r"C:\w\repo\docs",
        r"C:\w\repo\docs\a.txt",
        r"C:\w\u\a.txt",
        r"C:\w\slash\a",
        r"C:\w\hop\a",
        r"C:\w\drive\a",
    ] {
        let (got, asked) = walk(path, &outside);
        assert_eq!(got, None, "{path}");
        for one in asked {
            assert!(
                one.starts_with(r"\\?\C:\") && !one.contains("evil"),
                "{path}: {one}"
            );
        }
    }
    let inside = [
        (r"\\?\C:\w\up", r"..\x"),
        (r"\\?\C:\w\far", r"\\?\D:\y"),
        (r"\\?\C:\w\root", r"\z"),
        (r"\\?\C:\w\disk", r"\\?\Volume{0f1e-2d}\"),
        (r"\\?\C:\w\loop", "loop"),
    ];
    for (path, to) in [
        (r"C:\w\up\a", Some(r"\\?\C:\x\a")),
        (r"C:\w\far\a", Some(r"\\?\D:\y\a")),
        (r"C:\w\root\a", Some(r"\\?\C:\z\a")),
        (r"C:\w\disk\a", Some(r"\\?\Volume{0f1e-2d}\a")),
        (r"C:\w\loop\a", None),
    ] {
        assert_eq!(walk(path, &inside).0.as_deref(), to, "{path}");
    }
}
