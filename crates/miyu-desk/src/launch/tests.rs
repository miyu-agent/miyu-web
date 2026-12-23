//! 起程序：照假的环境变量找；脱出网页软件所在的 systemd 单元；自己的环境变量不往下传；还在跑的不等。

use super::*;

#[test]
fn programs_come_only_from_absolute_folders_on_the_path() {
    let bin = std::env::temp_dir().join(format!("miyu-find-{}", std::process::id()));
    std::fs::create_dir_all(&bin).expect("建测试目录");
    std::fs::write(bin.join("plain"), "x").expect("写得进");
    let path = format!(":.:bin:{}:/bin", bin.display());
    let env = Env::of(&[("PATH", OsStr::new(&path))]);
    assert_eq!(env.find("sh"), Some(PathBuf::from("/bin/sh")));
    assert_eq!(env.find("/bin/sh"), Some(PathBuf::from("/bin/sh")));
    assert_eq!(env.find("plain"), None, "没有执行位的不算");
    assert_eq!(env.find("./sh"), None);
    assert_eq!(Env::default().find("sh"), None, "没有 PATH 的不猜");
    std::fs::remove_dir_all(&bin).expect("清测试目录");
}

#[test]
fn what_belongs_to_the_web_software_is_not_handed_on() {
    let all = [
        "HOME",
        "PATH",
        "DISPLAY",
        "WAYLAND_DISPLAY",
        "DBUS_SESSION_BUS_ADDRESS",
        "XDG_RUNTIME_DIR",
        "MIYU_HOME",
        "MIYU_PACKAGE_STATE",
        "MIYU_ANYTHING_NEW",
        "NOTIFY_SOCKET",
        "LISTEN_FDS",
        "INVOCATION_ID",
        "JOURNAL_STREAM",
        "MEMORY_PRESSURE_WATCH",
        "XDG_ACTIVATION_TOKEN",
    ];
    let vars: Vec<(&str, &OsStr)> = all.iter().map(|name| (*name, OsStr::new("x"))).collect();
    let env = Env::of(&vars);
    let handed: Vec<_> = env
        .handed()
        .map(|(name, _)| name.to_string_lossy())
        .collect();
    assert_eq!(handed, all[..6]);
}

#[cfg(target_os = "linux")]
mod linux {
    use super::super::*;
    use crate::fake::{Fake, SCOPE, shown};

    const WORDS: &str = "systemd-run|--user|--scope|--collect|--quiet|--expand-environment=no|--";

    /// 停掉、退出网页软件所在的服务时，systemd 把里面剩下的都杀掉：开出来的编辑器不能还在里面。
    #[tokio::test]
    async fn programs_are_started_outside_the_service() {
        let fake = Fake::new(
            "scope",
            &[("systemd-run", SCOPE), ("true", ""), ("gio", "")],
        );
        let launcher = Launcher::new(fake.env(&[]));
        let step = Step::start("gio", ["launch", "a b"]);
        assert!(launcher.first(std::slice::from_ref(&step)).await);
        assert!(launcher.first(&[step]).await);
        let bin = fake.dir.join("bin");
        let gio = format!("{WORDS}|{}|launch|a b", shown(&bin.join("gio")));
        assert_eq!(
            fake.log(),
            [
                format!("{WORDS}|{}", shown(&bin.join("true"))).as_str(),
                "true",
                &gio,
                "gio|launch|a b",
                // 能不能换进新的 scope 只试一次
                &gio,
                "gio|launch|a b",
            ]
        );
    }

    #[tokio::test]
    async fn an_older_systemd_is_asked_without_the_newer_option() {
        let old = format!("case \"$*\" in *expand*) exit 1 ;; esac; {SCOPE}");
        let fake = Fake::new("old", &[("systemd-run", &old), ("true", ""), ("gio", "")]);
        assert!(
            Launcher::new(fake.env(&[]))
                .first(&[Step::start("gio", ["x"])])
                .await
        );
        let log = fake.log();
        assert_eq!(log.last().map(String::as_str), Some("gio|x"));
        assert!(log[log.len() - 2].starts_with("systemd-run|--user|--scope|--collect|--quiet|--|"));
    }

    #[tokio::test]
    async fn without_a_user_manager_programs_are_started_directly() {
        let fake = Fake::new(
            "direct",
            &[("systemd-run", "exit 1"), ("true", ""), ("gio", "")],
        );
        assert!(
            Launcher::new(fake.env(&[]))
                .first(&[Step::start("gio", ["x"])])
                .await
        );
        assert_eq!(fake.log().last().map(String::as_str), Some("gio|x"));
    }

    #[tokio::test]
    async fn one_line_calls_stay_where_they_are() {
        let fake = Fake::new(
            "call",
            &[("systemd-run", SCOPE), ("true", ""), ("gdbus", "")],
        );
        assert!(
            Launcher::new(fake.env(&[]))
                .first(&[Step::call("gdbus", ["x"])])
                .await
        );
        assert_eq!(fake.log(), ["gdbus|x"]);
    }

    /// 真的起一个：它看到的环境变量里没有网页软件自己的。
    #[tokio::test]
    async fn the_program_does_not_see_our_variables() {
        let fake = Fake::new("env", &[("editor", "export -p > \"$1\"")]);
        let out = fake.dir.join("env");
        let more = [
            ("MIYU_HOME", "/data"),
            ("MIYU_TOKEN", "secret"),
            ("LANG", "zh_CN.UTF-8"),
        ];
        let step = Step::start("editor", [&out]);
        assert!(Launcher::new(fake.env(&more)).first(&[step]).await);
        let seen = std::fs::read_to_string(&out).expect("写了");
        assert!(seen.contains("zh_CN.UTF-8"), "{seen}");
        assert!(
            !seen.contains("MIYU_") && !seen.contains("secret"),
            "{seen}"
        );
    }

    /// 一直跑着的（人在里面写字）：马上交回「开了」，不杀它；自成一组，终端里按 Ctrl+C 停网页软件时打不到它。
    #[tokio::test]
    async fn a_program_that_keeps_running_is_left_alone() {
        let fake = Fake::new(
            "keeps",
            &[(
                "editor",
                "echo $$ > \"$1\"; while [ -e \"$1\" ]; do /bin/sleep 0.05; done",
            )],
        );
        let pid = fake.dir.join("pid");
        let launcher = Launcher::new(fake.env(&[]));
        let steps = [Step::start("editor", [&pid])];
        // 它自己不会退：等它的话永远等不到，十秒是给忙着的机器留的
        let opened = tokio::time::timeout(Duration::from_secs(10), launcher.first(&steps)).await;
        assert_eq!(opened.ok(), Some(true), "不等它退出");
        drop(launcher);
        let id = std::fs::read_to_string(&pid).expect("写了");
        let stat = std::fs::read_to_string(format!("/proc/{}/stat", id.trim())).expect("还在跑");
        let group = stat
            .rsplit(") ")
            .next()
            .and_then(|rest| rest.split(' ').nth(2));
        assert_eq!(group, Some(id.trim()), "自成一组");
    }
}
