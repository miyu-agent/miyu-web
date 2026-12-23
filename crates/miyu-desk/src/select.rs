//! 文件管理器那几样（`/reveal`、`/open` 共用）：打开一个文件夹、在它的上一层里选中一个文件。这里只写照哪几个程序、带什么参数，
//! 起它们在 `launch`。

use std::ffi::OsString;
use std::path::Path;

use crate::launch::Step;
use crate::winpath;

/// 文件管理器在 D-Bus 上的名字（freedesktop.org 的 `FileManager1`：GNOME、KDE、Xfce 这些的文件管理器都认）。
const MANAGER: &str = "org.freedesktop.FileManager1";
const MANAGER_AT: &str = "/org/freedesktop/FileManager1";

/// 打开文件夹 `dir` 照先后试的（`os` 照 `std::env::consts::OS` 的写法，测试里能换）。macOS 用 `open -R`：在 Finder 里选中，不打开
/// （包目录照 `open` 开就是启动它，第四轮审查 W4-4）。
pub(crate) fn folder(os: &str, dir: &Path) -> Vec<Step> {
    match os {
        "macos" => vec![Step::start("open", [OsString::from("-R"), dir.into()])],
        "windows" => vec![Step::explorer(format!("\"{}\"", windows(dir)))],
        _ => vec![Step::start("xdg-open", [dir])],
    }
}

/// 选中文件 `file` 照先后试的。Linux 上 D-Bus 的 `ShowItems`（`gdbus`、`busctl`、`dbus-send` 哪个有用哪个），没有文件管理器认它的退回
/// 打开上一层。
pub(crate) fn file(os: &str, file: &Path) -> Vec<Step> {
    match os {
        "macos" => vec![Step::start("open", [OsString::from("-R"), file.into()])],
        // 路径自己带引号：资源管理器拆这一串时空格、逗号都算分隔
        "windows" => vec![Step::explorer(format!("/select,\"{}\"", windows(file)))],
        _ => {
            let uri = uri(file);
            let mut steps = vec![
                Step::call(
                    "gdbus",
                    [
                        "call",
                        "--session",
                        "--dest",
                        MANAGER,
                        "--object-path",
                        MANAGER_AT,
                        "--method",
                        &format!("{MANAGER}.ShowItems"),
                        &format!("['{uri}']"),
                        "''",
                    ],
                ),
                Step::call(
                    "busctl",
                    [
                        "--user",
                        "call",
                        MANAGER,
                        MANAGER_AT,
                        MANAGER,
                        "ShowItems",
                        "ass",
                        "1",
                        &uri,
                        "",
                    ],
                ),
                Step::call(
                    "dbus-send",
                    [
                        "--session",
                        "--print-reply",
                        &format!("--dest={MANAGER}"),
                        MANAGER_AT,
                        &format!("{MANAGER}.ShowItems"),
                        &format!("array:string:{uri}"),
                        "string:",
                    ],
                ),
            ];
            if let Some(dir) = file.parent() {
                steps.extend(folder(os, dir));
            }
            steps
        }
    }
}

fn windows(path: &Path) -> String {
    winpath::plain(&path.to_string_lossy())
}

/// `file://` 网址（RFC 3986）：除了不用转的那几种字符和 `/`，一个字节一个 `%XX`。逗号、引号、括号也转：`dbus-send` 照逗号拆几项，
/// `gdbus` 照引号拆字符串。
fn uri(file: &Path) -> String {
    let mut out = String::from("file://");
    for byte in file.as_os_str().as_encoded_bytes() {
        match byte {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'.' | b'_' | b'~' | b'/' => {
                out.push(char::from(*byte));
            }
            other => out.push_str(&format!("%{other:02X}")),
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn words(step: &Step) -> Vec<String> {
        step.words
            .iter()
            .map(|word| word.to_string_lossy().into_owned())
            .collect()
    }

    #[test]
    fn macos_selects_the_folder_in_finder_instead_of_opening_it() {
        // 应用包也是目录：照 `open <目录>` 开就是启动它（第四轮审查 W4-4）
        let app = Path::new("/Applications/Calculator.app");
        let steps = folder("macos", app);
        assert_eq!(steps.len(), 1);
        assert_eq!(steps[0].program, "open");
        assert_eq!(words(&steps[0]), ["-R", "/Applications/Calculator.app"]);
        let steps = folder("linux", app);
        assert_eq!(steps[0].program, "xdg-open");
        assert_eq!(words(&steps[0]), ["/Applications/Calculator.app"]);
    }

    #[test]
    fn explorer_gets_one_quoted_piece() {
        // 资源管理器自己拆命令行：逗号是分隔，不带引号的 `a, b` 开的是别处；整段套引号（`"/select,…"`）它不认
        for (path, line) in [
            (r"C:\Users\me\a.txt", r#"/select,"C:\Users\me\a.txt""#),
            (
                r"C:\Users\me\My Files, 2026\发票 1.pdf",
                r#"/select,"C:\Users\me\My Files, 2026\发票 1.pdf""#,
            ),
            // 页面给的写法里有 `/`、`\\?\` 的，换成资源管理器认的
            (
                r"C:\Users\me\w/src/a.rs",
                r#"/select,"C:\Users\me\w\src\a.rs""#,
            ),
            (r"\\?\C:\Users\me\a.txt", r#"/select,"C:\Users\me\a.txt""#),
            (r"\\?\UNC\nas\doc\a.txt", r#"/select,"\\nas\doc\a.txt""#),
        ] {
            let steps = file("windows", Path::new(path));
            assert_eq!(steps.len(), 1);
            assert_eq!(steps[0].program, "explorer");
            assert_eq!(words(&steps[0]), [line]);
        }
        let steps = folder("windows", Path::new(r"C:\Users\me/a, b"));
        assert_eq!(words(&steps[0]), [r#""C:\Users\me\a, b""#]);
    }

    #[test]
    fn linux_asks_the_file_manager_over_dbus_then_opens_the_folder() {
        let steps = file("linux", Path::new("/home/me/我的 文件/a#b%20,'c'.md"));
        let programs: Vec<&str> = steps.iter().map(|step| step.program.as_str()).collect();
        assert_eq!(programs, ["gdbus", "busctl", "dbus-send", "xdg-open"]);
        let uri = "file:///home/me/%E6%88%91%E7%9A%84%20%E6%96%87%E4%BB%B6/a%23b%2520%2C%27c%27.md";
        assert_eq!(words(&steps[0])[8], format!("['{uri}']"));
        assert_eq!(words(&steps[1])[6..], ["ass", "1", uri, ""]);
        assert_eq!(words(&steps[2])[5], format!("array:string:{uri}"));
        assert_eq!(words(&steps[3]), ["/home/me/我的 文件"]);
    }
}
