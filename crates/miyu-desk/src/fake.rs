//! 测试用的一套假程序（Linux）：一个目录里放几个 shell 脚本，只照它找程序——真的文件管理器、编辑器、浏览器一个都不会被打开。
//! 每个脚本把自己的名字、收到的参数记一行，参数之间用 `|` 隔开。

use std::ffi::OsStr;
use std::path::{Path, PathBuf};
use std::process::Command;

use crate::launch::Env;

/// 假的 `systemd-run`：记一行，跳过自己的参数，换成后面那个程序。
pub(crate) const SCOPE: &str = r#"while [ "$1" != -- ]; do shift; done; shift; exec "$@""#;

pub(crate) struct Fake {
    pub(crate) dir: PathBuf,
}

impl Fake {
    /// `programs` 是名字和记完那一行以后还做什么（空的就退，退出码 0）。
    pub(crate) fn new(tag: &str, programs: &[(&str, &str)]) -> Fake {
        let dir = std::env::temp_dir().join(format!("miyu-desk-{tag}-{}", std::process::id()));
        if dir.exists() {
            std::fs::remove_dir_all(&dir).expect("清上次剩下的");
        }
        for sub in ["bin", "home", "share/applications"] {
            std::fs::create_dir_all(dir.join(sub)).expect("建测试目录");
        }
        let fake = Fake {
            dir: dir.canonicalize().expect("真实路径"),
        };
        std::fs::write(fake.dir.join("log"), "").expect("写得进");
        for (name, then) in programs {
            fake.program(name, then);
        }
        fake
    }

    fn program(&self, name: &str, then: &str) {
        let log = self.dir.join("log");
        let body = format!(
            "#!/bin/sh\nline='{name}'\nfor word in \"$@\"; do line=\"$line|$word\"; done\nprintf '%s\\n' \"$line\" >> '{}'\n{then}\n",
            log.display()
        );
        // 经另一个进程写：自己写的话，别的测试这时起的子进程会带走还开着的写句柄，跑它时报「文件正忙」
        let wrote = Command::new("/bin/sh")
            .args(["-c", r#"printf '%s' "$2" > "$1" && chmod 755 "$1""#, "sh"])
            .arg(self.dir.join("bin").join(name))
            .arg(body)
            .status()
            .expect("起得了 sh");
        assert!(wrote.success());
    }

    /// 放一个桌面文件，交回它的路径。
    pub(crate) fn desktop(&self, id: &str) -> String {
        let file = self.dir.join("share/applications").join(id);
        std::fs::write(&file, "[Desktop Entry]\n").expect("写得进");
        file.display().to_string()
    }

    /// 在家目录里放一个文件，交回它的路径。
    pub(crate) fn file(&self, name: &str) -> PathBuf {
        let file = self.dir.join("home").join(name);
        std::fs::write(&file, "x").expect("写得进");
        file
    }

    /// 只有这一套的环境变量，再加 `more`。
    pub(crate) fn env(&self, more: &[(&str, &str)]) -> Env {
        let (bin, home, share) = (
            self.dir.join("bin"),
            self.dir.join("home"),
            self.dir.join("share"),
        );
        let mut vars: Vec<(&str, &OsStr)> = vec![
            ("PATH", bin.as_os_str()),
            ("HOME", home.as_os_str()),
            ("XDG_DATA_DIRS", share.as_os_str()),
        ];
        vars.extend(more.iter().map(|(name, value)| (*name, OsStr::new(*value))));
        Env::of(&vars)
    }

    /// 起过哪些程序、各带什么参数，一个一行。
    pub(crate) fn log(&self) -> Vec<String> {
        std::fs::read_to_string(self.dir.join("log"))
            .expect("读得到")
            .lines()
            .map(str::to_string)
            .collect()
    }
}

impl Drop for Fake {
    fn drop(&mut self) {
        drop(std::fs::remove_dir_all(&self.dir));
    }
}

/// 假的 `xdg-mime`：说文件是 `kind` 这一种，`defaults` 是哪一种的默认程序是哪个桌面文件。
pub(crate) fn mime(kind: &str, defaults: &[(&str, &str)]) -> String {
    let answers: String = defaults
        .iter()
        .map(|(kind, id)| format!("'default {kind}') echo '{id}' ;;\n"))
        .collect();
    format!("case \"$2 $3\" in\n{answers}filetype*) echo '{kind}' ;;\nesac")
}

/// 绝对路径的写法。
pub(crate) fn shown(path: &Path) -> &str {
    path.to_str().expect("UTF-8")
}
