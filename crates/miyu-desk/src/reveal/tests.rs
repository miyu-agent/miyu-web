//! 打开目录、选中文件：哪些建、哪些不建；Linux 上照假的程序走一遍。

use super::*;

#[test]
fn home_relative_paths_are_joined_and_relative_ones_refused() {
    // 家目录照这个系统的绝对路径写（Windows 上 `/home/me` 不算绝对；原来这个测试在桥里只在 Linux 上跑）
    let home = if cfg!(windows) {
        Path::new(r"C:\Users\me")
    } else {
        Path::new("/home/me")
    };
    assert_eq!(
        expand("~/.miyu/home/admin/skills", Some(home)),
        Some(home.join(".miyu/home/admin/skills"))
    );
    assert_eq!(expand("~", Some(home)), Some(home.to_path_buf()));
    assert_eq!(expand("~/x", None), None);
    assert_eq!(expand("skills", Some(home)), None);
    #[cfg(unix)]
    assert_eq!(
        expand("/srv/skills", Some(home)),
        Some(PathBuf::from("/srv/skills"))
    );
}

#[test]
fn a_missing_folder_is_made_only_under_an_existing_parent() {
    let root = std::env::temp_dir().join(format!("miyu-reveal-{}", std::process::id()));
    std::fs::create_dir_all(&root).expect("建测试目录");
    // macOS 的 `/var` 是链接：建出来的照真实路径交回
    let root = root.canonicalize().expect("真实路径");
    let makeable = [root.clone()];
    let skills = root.join("skills");
    assert_eq!(ready(&skills, &makeable), Some(skills.clone()));
    assert!(skills.is_dir());
    assert_eq!(ready(&root.join("a").join("b"), &makeable), None);
    let file = root.join("f.txt");
    std::fs::write(&file, b"x").expect("写测试文件");
    assert_eq!(ready(&file, &makeable), None);
    std::fs::remove_dir_all(&root).expect("清测试目录");
}

/// 审计 #088：数据根外面的不建（原来上一层在就建，`GET /reveal` 能在这台电脑上任何能写的地方建一层目录）。
#[test]
fn a_missing_folder_outside_the_data_root_is_not_made() {
    let root = std::env::temp_dir().join(format!("miyu-reveal-outside-{}", std::process::id()));
    std::fs::create_dir_all(&root).expect("建测试目录");
    let data = root.join("data");
    std::fs::create_dir_all(&data).expect("建数据根");
    let outside = root.join("skills");
    assert_eq!(ready(&outside, std::slice::from_ref(&data)), None);
    assert!(!outside.exists(), "数据根外面的不建");
    // `..` 绕出数据根的也不建
    let around = data.join("..").join("skills");
    assert_eq!(ready(&around, std::slice::from_ref(&data)), None);
    assert!(!outside.exists(), "绕出去的不建");
    // 在的目录哪里都照开
    assert_eq!(
        ready(&root, std::slice::from_ref(&data)),
        Some(root.clone())
    );
    std::fs::remove_dir_all(&root).expect("清测试目录");
}

/// 改过又删掉的文件：数据根里面的也不替人建成一个同名的文件夹（2026-12-23 `/reveal` 也收文件以后）。
#[test]
fn a_missing_file_in_the_data_root_is_not_made_into_a_folder() {
    let root = std::env::temp_dir().join(format!("miyu-reveal-file-{}", std::process::id()));
    std::fs::create_dir_all(&root).expect("建测试目录");
    for name in ["notes.md", "LICENSE", "workspace"] {
        let file = root.join(name);
        assert_eq!(ready(&file, std::slice::from_ref(&root)), None, "{name}");
        assert!(!file.exists(), "{name}");
    }
    std::fs::remove_dir_all(&root).expect("清测试目录");
}

#[cfg(target_os = "linux")]
mod linux {
    use super::super::*;
    use crate::fake::{Fake, shown};

    #[tokio::test]
    async fn a_file_is_selected_and_a_folder_opened() {
        let fake = Fake::new("reveal", &[("gdbus", ""), ("xdg-open", "")]);
        let file = fake.file("a b.md");
        let got = reveal_with(shown(&file), &[], fake.env(&[])).await;
        assert_eq!(got.json(), r#"{"ok":true}"#);
        let got = reveal_with("~", &[], fake.env(&[])).await;
        assert_eq!(got.json(), r#"{"ok":true}"#);
        let home = shown(&fake.dir.join("home")).to_string();
        let log = fake.log();
        assert_eq!(log.len(), 2);
        assert!(
            log[0].starts_with("gdbus|") && log[0].contains("/a%20b.md']|"),
            "{}",
            log[0]
        );
        assert_eq!(log[1], format!("xdg-open|{home}"));
    }

    #[tokio::test]
    async fn without_a_file_manager_on_the_bus_the_folder_around_it_opens() {
        let fake = Fake::new("around", &[("dbus-send", "exit 1"), ("xdg-open", "")]);
        fake.file("a.md");
        let got = reveal_with("~/a.md", &[], fake.env(&[])).await;
        assert_eq!(got.json(), r#"{"ok":true}"#);
        let home = shown(&fake.dir.join("home")).to_string();
        assert_eq!(fake.log()[1..], [format!("xdg-open|{home}")]);
    }

    #[tokio::test]
    async fn a_missing_file_is_missing_and_nothing_starts() {
        let fake = Fake::new("gone", &[("gdbus", ""), ("xdg-open", "")]);
        let root = [fake.dir.join("home")];
        let got = reveal_with("~/a.md", &root, fake.env(&[])).await;
        assert_eq!(got.json(), r#"{"missing":true}"#);
        assert_eq!(
            reveal_with("/dev/null", &root, fake.env(&[])).await.json(),
            got.json()
        );
        assert!(fake.log().is_empty());
        assert!(!fake.dir.join("home/a.md").exists());
    }
}
