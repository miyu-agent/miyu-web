//! 用默认程序打开：`look` 认什么能开、什么只选中（三个系统的规矩都在这里照假目录查）；Linux 上照假的程序走一遍。

use super::*;

#[test]
fn windows_goes_through_the_file_protocol_handler() {
    let step = windows(Path::new(r"C:\Users\me/w/a & b.txt"));
    assert_eq!(step.program, "rundll32");
    assert_eq!(
        step.words,
        ["url.dll,FileProtocolHandler", r"C:\Users\me\w\a & b.txt"]
    );
}

#[test]
fn macos_falls_back_to_a_browser() {
    let steps = browsers("macos", Path::new("/w/a.md"), &Env::default());
    assert_eq!(steps.len(), 1);
    assert_eq!(steps[0].program, "open");
    assert_eq!(steps[0].words, ["-a", "Safari", "/w/a.md"]);
}

#[cfg(unix)]
mod looks {
    use std::os::unix::fs::{PermissionsExt, symlink};

    use super::super::*;

    fn dir(tag: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("miyu-look-{tag}-{}", std::process::id()));
        if dir.exists() {
            std::fs::remove_dir_all(&dir).expect("清上次剩下的");
        }
        std::fs::create_dir_all(&dir).expect("建测试目录");
        dir
    }

    fn put(dir: &Path, name: &str, mode: u32) -> PathBuf {
        let file = dir.join(name);
        std::fs::write(&file, "x").expect("写得进");
        std::fs::set_permissions(&file, std::fs::Permissions::from_mode(mode)).expect("改得了");
        file
    }

    const PLAIN: Option<What> = Some(What::File { exec: false });

    #[test]
    fn a_link_is_judged_by_its_own_name_and_by_what_it_points_at() {
        let dir = dir("links");
        let (text, script) = (put(&dir, "a.txt", 0o644), put(&dir, "evil.js", 0o644));
        symlink(&script, dir.join("报告.txt")).expect("建得了链接");
        symlink("报告.txt", dir.join("again.txt")).expect("建得了链接");
        symlink(&text, dir.join("a.lnk")).expect("建得了链接");
        symlink(&text, dir.join("b.txt")).expect("建得了链接");
        symlink(dir.join("nowhere"), dir.join("broken.txt")).expect("建得了链接");
        let windows = |name: &str| look("windows", &dir.join(name), None);
        assert_eq!(windows("evil.js"), Some(What::Runs));
        assert_eq!(windows("报告.txt"), Some(What::Runs), "指到的是脚本");
        assert_eq!(windows("again.txt"), Some(What::Runs), "隔了一层的也是");
        assert_eq!(
            windows("a.lnk"),
            Some(What::Runs),
            "链接自己的名字是快捷方式"
        );
        assert_eq!(windows("b.txt"), PLAIN);
        assert_eq!(windows("a.txt"), PLAIN);
        assert_eq!(windows("broken.txt"), None);
        assert_eq!(look("linux", &script, None), PLAIN, "Linux 上是进编辑器");
        std::fs::remove_dir_all(&dir).expect("清测试目录");
    }

    #[test]
    fn windows_streams_and_trailing_dots_do_not_get_through() {
        let dir = dir("streams");
        // 这些在 Windows 上是同一个文件的另一种写法，这里真的建出来，只看认不认
        let stream = put(&dir, "a.txt:evil.exe", 0o644);
        let dotted = put(&dir, "a.exe.", 0o644);
        let tcl = put(&dir, "a.tcl", 0o644);
        assert_eq!(look("windows", &stream, None), None);
        assert_eq!(look("windows", &dotted, None), Some(What::Runs));
        assert_eq!(look("windows", &tcl, Some(".EXE;.TCL")), Some(What::Runs));
        assert_eq!(look("windows", &tcl, None), PLAIN);
        assert_eq!(look("linux", &stream, None), PLAIN, "别的系统上只是个名字");
        std::fs::remove_dir_all(&dir).expect("清测试目录");
    }

    #[test]
    fn macos_does_not_run_executables_or_bundles() {
        let dir = dir("macos");
        let macos = |path: &Path| look("macos", path, None);
        assert_eq!(macos(&put(&dir, "build", 0o755)), Some(What::Runs));
        assert_eq!(macos(&put(&dir, "notes.md", 0o644)), PLAIN);
        assert_eq!(macos(&put(&dir, "x.command", 0o644)), Some(What::Runs));
        let folder = |name: &str| {
            let folder = dir.join(name);
            std::fs::create_dir_all(&folder).expect("建得了");
            folder
        };
        assert_eq!(macos(&folder("src")), Some(What::Folder));
        assert_eq!(macos(&folder("Calculator.app")), Some(What::Runs));
        let pane = folder("X.prefPane");
        std::fs::create_dir_all(pane.join("Contents")).expect("建得了");
        put(&pane.join("Contents"), "Info.plist", 0o644);
        assert_eq!(macos(&pane), Some(What::Runs), "名字不在单子上的包");
        assert_eq!(look("linux", &pane, None), Some(What::Folder));
        std::fs::remove_dir_all(&dir).expect("清测试目录");
    }

    #[test]
    fn only_plain_files_and_folders_are_opened() {
        let dir = dir("special");
        let fifo = dir.join("pipe");
        let made = std::process::Command::new("mkfifo").arg(&fifo).status();
        assert!(made.expect("有 mkfifo").success());
        let _socket = std::os::unix::net::UnixListener::bind(dir.join("s")).expect("听得了");
        for path in [
            fifo,
            dir.join("s"),
            PathBuf::from("/dev/null"),
            dir.join("no"),
        ] {
            assert_eq!(look("linux", &path, None), None, "{}", path.display());
        }
        std::fs::remove_dir_all(&dir).expect("清测试目录");
    }
}

#[cfg(target_os = "linux")]
mod linux {
    use std::os::unix::fs::{PermissionsExt, symlink};

    use super::super::*;
    use crate::fake::{Fake, mime, shown};

    async fn opens(fake: &Fake, path: &Path, more: &[(&str, &str)]) -> Opened {
        open_with(shown(path), fake.env(more)).await
    }

    /// 起过的里面，问 `xdg-mime` 的不算。
    fn started(fake: &Fake) -> Vec<String> {
        let asked = |line: &String| line.starts_with("xdg-mime|");
        fake.log().into_iter().filter(|line| !asked(line)).collect()
    }

    #[tokio::test]
    async fn the_default_program_is_started_from_its_desktop_file() {
        let word = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
        let says = mime(
            &format!("{word}; charset=binary"),
            &[(word, "word.desktop")],
        );
        let fake = Fake::new(
            "default",
            &[("xdg-mime", &says), ("gio", ""), ("xdg-open", "")],
        );
        let desktop = fake.desktop("word.desktop");
        let file = fake.file("a.docx");
        assert_eq!(opens(&fake, &file, &[]).await, Opened::Opened);
        assert_eq!(
            started(&fake),
            [format!("gio|launch|{desktop}|{}", shown(&file))]
        );
        // `~/…` 照家目录接
        assert_eq!(open_with("~/a.docx", fake.env(&[])).await, Opened::Opened);
        assert_eq!(
            started(&fake)[1],
            format!("gio|launch|{desktop}|{}", shown(&file))
        );
    }

    #[tokio::test]
    async fn the_next_program_is_tried_when_one_is_missing_or_fails() {
        let says = mime("text/markdown", &[("text/markdown", "typora.desktop")]);
        let fake = Fake::new(
            "next",
            &[
                ("xdg-mime", &says),
                ("gio", "exit 1"),
                ("gtk-launch", "exit 2"),
                ("xdg-open", ""),
            ],
        );
        let desktop = fake.desktop("typora.desktop");
        let file = fake.file("a.md");
        let path = shown(&file);
        assert_eq!(opens(&fake, &file, &[]).await, Opened::Opened);
        assert_eq!(
            started(&fake),
            [
                format!("gio|launch|{desktop}|{path}"),
                format!("gtk-launch|typora.desktop|{path}"),
                format!("xdg-open|{path}"),
            ]
        );
    }

    #[tokio::test]
    async fn source_files_without_a_program_of_their_own_open_as_plain_text() {
        let says = mime("text/x-shellscript", &[("text/plain", "vim.desktop")]);
        let fake = Fake::new("text", &[("xdg-mime", &says), ("gio", ""), ("firefox", "")]);
        let desktop = fake.desktop("vim.desktop");
        let file = fake.file("build.sh");
        std::fs::set_permissions(&file, std::fs::Permissions::from_mode(0o755)).expect("改得了");
        assert_eq!(opens(&fake, &file, &[]).await, Opened::Opened);
        assert_eq!(
            started(&fake),
            [format!("gio|launch|{desktop}|{}", shown(&file))]
        );
    }

    #[tokio::test]
    async fn without_a_default_program_a_browser_opens_it() {
        let fake = Fake::new(
            "browser",
            &[
                ("xdg-mime", ""),
                ("mine", ""),
                ("chromium", ""),
                ("xdg-open", ""),
            ],
        );
        let file = fake.file("a b.html");
        let path = shown(&file);
        let mine = [("BROWSER", "gone:mine --new %s")];
        assert_eq!(opens(&fake, &file, &mine).await, Opened::Opened);
        assert_eq!(opens(&fake, &file, &[]).await, Opened::Opened);
        assert_eq!(
            started(&fake),
            [format!("mine|--new|{path}"), format!("chromium|{path}")]
        );
    }

    #[tokio::test]
    async fn nothing_to_open_it_with_says_so() {
        let fake = Fake::new("nothing", &[]);
        let file = fake.file("a.bin");
        assert_eq!(opens(&fake, &file, &[]).await, Opened::Unavailable);
        let folder = fake.dir.join("home");
        assert_eq!(opens(&fake, &folder, &[]).await, Opened::Unavailable);
    }

    #[tokio::test]
    async fn what_would_run_is_selected_instead_of_opened() {
        // 桌面文件的种类常被认成 text/plain（这台机器上就是），默认程序是编辑器也不开：换一台就成了启动它
        let says = mime("text/plain", &[("text/plain", "vim.desktop")]);
        let fake = Fake::new("runs", &[("xdg-mime", &says), ("gio", ""), ("gdbus", "")]);
        fake.desktop("vim.desktop");
        let entry = fake.file("x.desktop");
        let text = fake.file("a.txt");
        let home = fake.dir.join("home");
        symlink(&entry, home.join("说明.txt")).expect("建得了链接");
        symlink(&text, home.join("a.run")).expect("建得了链接");
        for name in ["x.desktop", "说明.txt", "a.run"] {
            let before = started(&fake).len();
            assert_eq!(
                opens(&fake, &home.join(name), &[]).await,
                Opened::Revealed,
                "{name}"
            );
            let new = started(&fake).split_off(before);
            assert_eq!(new.len(), 1, "{name}");
            assert!(
                new[0].starts_with("gdbus|call|--session|"),
                "{name}: {}",
                new[0]
            );
        }
        assert_eq!(opens(&fake, &text, &[]).await, Opened::Opened, "平常的照开");
    }

    #[tokio::test]
    async fn programs_are_known_by_their_kind_and_wine_is_a_runner() {
        for (tag, kind, id) in [
            ("elf", "application/x-pie-executable", "hex.desktop"),
            ("launcher", "application/x-desktop", "vim.desktop"),
            ("wine", "application/x-bat", "wine.desktop"),
        ] {
            let says = mime(kind, &[(kind, id)]);
            let fake = Fake::new(tag, &[("xdg-mime", &says), ("gio", ""), ("busctl", "")]);
            fake.desktop(id);
            let file = fake.file("a");
            assert_eq!(opens(&fake, &file, &[]).await, Opened::Revealed, "{tag}");
            let started = started(&fake);
            assert_eq!(started.len(), 1, "{tag}");
            assert!(
                started[0].starts_with("busctl|--user|call|"),
                "{}",
                started[0]
            );
        }
    }

    #[tokio::test]
    async fn an_executable_file_is_not_left_to_xdg_open() {
        let says = mime("text/x-python", &[("text/x-python", "code.desktop")]);
        let fake = Fake::new(
            "exec",
            &[("xdg-mime", &says), ("gdbus", "exit 1"), ("xdg-open", "")],
        );
        let file = fake.file("a.py");
        assert_eq!(opens(&fake, &file, &[]).await, Opened::Opened);
        assert_eq!(started(&fake), [format!("xdg-open|{}", shown(&file))]);
        std::fs::set_permissions(&file, std::fs::Permissions::from_mode(0o755)).expect("改得了");
        assert_eq!(opens(&fake, &file, &[]).await, Opened::Revealed);
        let started = started(&fake).split_off(1);
        assert_eq!(started.len(), 2);
        assert!(started[0].starts_with("gdbus|"), "{}", started[0]);
        // 没有文件管理器认 `ShowItems` 的退回打开上一层，不是打开它
        assert_eq!(
            started[1],
            format!("xdg-open|{}", shown(&fake.dir.join("home")))
        );
    }

    #[tokio::test]
    async fn the_path_is_one_argument_whatever_is_in_it() {
        let says = mime("text/plain", &[("text/plain", "vim.desktop")]);
        let fake = Fake::new(
            "names",
            &[
                ("xdg-mime", &says),
                ("gio", ""),
                ("systemd-run", crate::fake::SCOPE),
                ("true", ""),
            ],
        );
        let desktop = fake.desktop("vim.desktop");
        for name in [
            "-rf.txt",
            "a; touch b.txt",
            "$HOME ${PATH}.txt",
            "'\"`x`.txt",
            "a&b #%20.txt",
        ] {
            let file = fake.file(name);
            assert_eq!(opens(&fake, &file, &[]).await, Opened::Opened, "{name}");
            let last = started(&fake).pop().expect("起过");
            assert_eq!(last, format!("gio|launch|{desktop}|{}", shown(&file)));
        }
    }

    #[tokio::test]
    async fn relative_missing_and_special_paths_open_nothing() {
        let fake = Fake::new(
            "missing",
            &[("xdg-mime", ""), ("xdg-open", ""), ("firefox", "")],
        );
        fake.file("a.md");
        for path in [
            "",
            "a.md",
            "-a.md",
            "--help",
            "~",
            "/nowhere/at/all",
            "/dev/null",
            "~/no.md",
        ] {
            let got = open_with(path, fake.env(&[])).await;
            let expected = if path == "~" {
                Opened::Opened
            } else {
                Opened::Missing
            };
            assert_eq!(got, expected, "{path:?}");
        }
        // 只有 `~` 是个在的文件夹
        assert_eq!(
            started(&fake),
            [format!("xdg-open|{}", shown(&fake.dir.join("home")))]
        );
        assert!(!fake.dir.join("home/no.md").exists(), "不替人建");
    }
}
