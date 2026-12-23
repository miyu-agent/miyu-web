//! 起这台电脑上的程序（`/open`、`/reveal` 共用）：照 `PATH` 找，一个个参数交给它（不经 shell），几样挨个试、头一个成的算。
//!
//! - **不跟着网页软件一起没**（2026-12-23）：网页软件常在一个 systemd 用户服务里（开机起来的托盘把它带起来、自己写的服务），
//!   服务的 `KillMode` 默认是整组杀：服务停了（自己写的服务，主进程退了也是），里面起的编辑器跟着没，没保存的字就丢了。Linux 上经
//!   `systemd-run --user --scope` 起，它自己换进一个新的 scope 再变成那个程序；没有 systemd、连不上用户的那一份的直接起。Unix 上
//!   另起一个进程组，终端里按 `Ctrl+C` 停网页软件时打不到它。macOS 的 `open`、Windows 的资源管理器都是交给系统去起，本来就不在里面。
//! - **环境变量**：核心给软件包的 `MIYU_*`、服务管理器给网页软件自己的那几个（`OWN`）不给开出来的程序，别的照原样。
//! - **等多久**：开得成开不成一般马上就知道（退出码）；过了 `WAIT` 还在跑的当开成了、不再等它（有的程序一直跑到人关掉窗口）。

use std::ffi::{OsStr, OsString};
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::time::Duration;

use tokio::process::Command;
use tokio::sync::OnceCell;

/// 起来以后等它多久。
const WAIT: Duration = Duration::from_secs(2);
/// 问一句（`xdg-mime`）最多等多久。
const ASK: Duration = Duration::from_secs(5);
/// 换进新的 scope 的写法。`--expand-environment=no`：路径里的 `$名字` 不展开（systemd 254 起才有这个参数，以后的版本里 scope 也会默认展开）。
const SCOPE: [&str; 5] = [
    "--user",
    "--scope",
    "--collect",
    "--quiet",
    "--expand-environment=no",
];
/// 服务管理器、拉起网页软件的那个程序给它自己的几个变量，不往下传：`NOTIFY_SOCKET` 这类传下去，开出来的程序会替网页软件说话。
const OWN: [&str; 10] = [
    "INVOCATION_ID",
    "JOURNAL_STREAM",
    "NOTIFY_SOCKET",
    "LISTEN_FDS",
    "LISTEN_PID",
    "LISTEN_FDNAMES",
    "MEMORY_PRESSURE_WATCH",
    "MEMORY_PRESSURE_WRITE",
    "XDG_ACTIVATION_TOKEN",
    "DESKTOP_STARTUP_ID",
];

/// 照哪一份环境变量找程序、起程序：平常是这个进程的，测试换成假的（一个都不从这个进程带过去）。
#[derive(Debug, Clone, Default)]
pub(crate) struct Env {
    vars: Vec<(OsString, OsString)>,
}

impl Env {
    /// 这个进程的。
    pub(crate) fn current() -> Env {
        Env {
            vars: std::env::vars_os().collect(),
        }
    }

    /// 写死的几个（测试）。
    #[cfg(all(test, unix))]
    pub(crate) fn of(vars: &[(&str, &OsStr)]) -> Env {
        Env {
            vars: vars
                .iter()
                .map(|(name, value)| (OsString::from(name), value.to_os_string()))
                .collect(),
        }
    }

    /// 一个变量；空的当没设。Windows 上名字不分大小写。
    pub(crate) fn get(&self, name: &str) -> Option<&OsStr> {
        self.vars
            .iter()
            .find(|(key, _)| same_name(key, name))
            .map(|(_, value)| value.as_os_str())
            .filter(|value| !value.is_empty())
    }

    /// 家目录。
    pub(crate) fn home(&self) -> Option<PathBuf> {
        self.get(if cfg!(windows) { "USERPROFILE" } else { "HOME" })
            .map(PathBuf::from)
    }

    /// 给开出来的程序的那几个。
    fn handed(&self) -> impl Iterator<Item = &(OsString, OsString)> {
        self.vars.iter().filter(|(key, _)| {
            let name = key.to_string_lossy().to_ascii_uppercase();
            // Windows 上 `=C:` 这种是系统记当前目录用的，不是真的变量
            !name.starts_with('=') && !name.starts_with("MIYU_") && !OWN.contains(&name.as_str())
        })
    }

    /// 照 `PATH` 找一个程序（只认里面的绝对目录）；写着绝对路径的看它在不在。Windows 上先看系统自己的目录。
    fn find(&self, program: &str) -> Option<PathBuf> {
        let given = Path::new(program);
        if given.is_absolute() {
            return runnable(given).then(|| given.to_path_buf());
        }
        if program.contains('/') {
            return None;
        }
        let system = self.get("SystemRoot").filter(|_| cfg!(windows));
        let system = system
            .map(PathBuf::from)
            .into_iter()
            .flat_map(|root| [root.join("System32"), root]);
        let listed = self.get("PATH").into_iter().flat_map(std::env::split_paths);
        let name = format!("{program}{}", std::env::consts::EXE_SUFFIX);
        system
            .chain(listed)
            .filter(|dir| dir.is_absolute())
            .map(|dir| dir.join(&name))
            .find(|file| runnable(file))
    }
}

fn same_name(key: &OsStr, name: &str) -> bool {
    if cfg!(windows) {
        key.eq_ignore_ascii_case(name)
    } else {
        key == name
    }
}

/// 是文件、Unix 上有执行位。
fn runnable(file: &Path) -> bool {
    std::fs::metadata(file).is_ok_and(|meta| meta.is_file() && (cfg!(windows) || executable(&meta)))
}

/// 有没有执行位（Windows 上没有这回事，一律没有）。
pub(crate) fn executable(meta: &std::fs::Metadata) -> bool {
    #[cfg(unix)]
    {
        std::os::unix::fs::PermissionsExt::mode(&meta.permissions()) & 0o111 != 0
    }
    #[cfg(not(unix))]
    {
        let _ = meta;
        false
    }
}

/// 要起的一个程序：名字、参数。
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Step {
    pub(crate) program: String,
    pub(crate) words: Vec<OsString>,
    /// 这个程序要活得比网页软件久（人在里面写字）：脱出去起。只替人说一句话就退的（D-Bus 的一次调用）不用。
    stays: bool,
}

impl Step {
    /// 起一个人要用的程序。
    pub(crate) fn start<W: Into<OsString>>(
        program: &str,
        words: impl IntoIterator<Item = W>,
    ) -> Step {
        Step {
            program: program.to_string(),
            words: words.into_iter().map(Into::into).collect(),
            stays: true,
        }
    }

    /// 说一句话就退的程序。
    pub(crate) fn call<W: Into<OsString>>(
        program: &str,
        words: impl IntoIterator<Item = W>,
    ) -> Step {
        Step {
            stays: false,
            ..Step::start(program, words)
        }
    }

    /// Windows 的资源管理器：`line` 照原样接在命令行后面（它自己拆命令行，不照别的程序的引号规矩），开成了也交 1，不看退出码。
    pub(crate) fn explorer(line: String) -> Step {
        Step::start(EXPLORER, [line])
    }
}

const EXPLORER: &str = "explorer";

/// 照一份环境变量起程序。
pub(crate) struct Launcher {
    env: Env,
    /// 能不能换进新的 scope：头一次要用时试一下，写着 `systemd-run` 在哪、带哪几个参数；不能的是空的。
    scope: OnceCell<Option<(PathBuf, &'static [&'static str])>>,
}

impl Launcher {
    pub(crate) fn new(env: Env) -> Launcher {
        Launcher {
            env,
            scope: OnceCell::new(),
        }
    }

    pub(crate) fn env(&self) -> &Env {
        &self.env
    }

    /// 照先后试，头一个成的算；都不成的交 `false`。
    pub(crate) async fn first(&self, steps: &[Step]) -> bool {
        for step in steps {
            if self.run(step).await {
                return true;
            }
        }
        false
    }

    /// 起一个：没有这个程序、起不来、马上退了而且退出码不是 0 的交 `false`（后两样记一行）。
    async fn run(&self, step: &Step) -> bool {
        let program = step.program.as_str();
        let Some(file) = self.env.find(program) else {
            return false;
        };
        let mut command = if step.stays {
            self.outside(&file).await
        } else {
            Command::new(&file)
        };
        if program == EXPLORER {
            add_raw(&mut command, &step.words);
        } else {
            command.args(&step.words);
        }
        self.dress(&mut command);
        let mut child = match command.spawn() {
            Ok(child) => child,
            Err(error) => {
                tracing::warn!(target: crate::TARGET, program, %error, "program not started");
                return false;
            }
        };
        match tokio::time::timeout(WAIT, child.wait()).await {
            // 还在跑：不等它了，它退了 tokio 收尸
            Err(_) => true,
            Ok(Ok(status)) if status.success() || program == EXPLORER => true,
            Ok(Ok(status)) => {
                tracing::warn!(target: crate::TARGET, program, %status, "program did not open it");
                false
            }
            Ok(Err(error)) => {
                tracing::warn!(target: crate::TARGET, program, %error, "program not waited for");
                false
            }
        }
    }

    /// 问一个程序一句，交回它说的头一行（`;` 后面的字符集不要）；没有这个程序、没答的是 `None`。
    pub(crate) async fn ask(&self, program: &str, words: &[&OsStr]) -> Option<String> {
        let mut command = Command::new(self.env.find(program)?);
        command.args(words);
        self.dress(&mut command);
        command.stdout(Stdio::piped()).kill_on_drop(true);
        let out = match tokio::time::timeout(ASK, command.output()).await {
            Ok(Ok(out)) => out,
            Ok(Err(error)) => {
                tracing::warn!(target: crate::TARGET, program, %error, "program not asked");
                return None;
            }
            Err(_) => {
                tracing::warn!(target: crate::TARGET, program, "program did not answer");
                return None;
            }
        };
        let said = String::from_utf8_lossy(&out.stdout);
        let said = said.lines().next()?.split(';').next()?.trim();
        (out.status.success() && !said.is_empty()).then(|| said.to_string())
    }

    /// 起 `program` 的命令：能换进新的 scope 的经 `systemd-run`，不能的直接起。
    async fn outside(&self, program: &Path) -> Command {
        let scope = self.scope.get_or_init(|| self.find_scope()).await;
        let Some((runner, words)) = scope else {
            return Command::new(program);
        };
        let mut command = Command::new(runner);
        command.args(*words).arg("--").arg(program);
        command
    }

    /// 试一下能不能换进新的 scope：起一个什么都不做的 `true`。先照带 `--expand-environment` 的试，旧的 systemd 不认它，再照不带的试
    /// （旧的在 scope 里本来就不展开）。
    async fn find_scope(&self) -> Option<(PathBuf, &'static [&'static str])> {
        if !cfg!(target_os = "linux") {
            return None;
        }
        let runner = self.env.find("systemd-run")?;
        let nothing = self.env.find("true")?;
        for words in [&SCOPE[..], &SCOPE[..SCOPE.len() - 1]] {
            let mut probe = Command::new(&runner);
            probe.args(words).arg("--").arg(&nothing);
            self.dress(&mut probe);
            probe.kill_on_drop(true);
            let ran = tokio::time::timeout(WAIT, probe.status()).await;
            if matches!(ran, Ok(Ok(status)) if status.success()) {
                return Some((runner, words));
            }
        }
        tracing::info!(target: crate::TARGET, "no user scope, programs are started directly");
        None
    }

    /// 每个程序都一样的那几样：环境变量、标准输入输出接空、自成一组、Windows 上不开控制台。
    fn dress(&self, command: &mut Command) {
        command
            .env_clear()
            .envs(self.env.handed().map(|(key, value)| (key, value)))
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null());
        #[cfg(unix)]
        command.process_group(0);
        crate::no_console(command);
    }
}

/// 参数照原样接在命令行后面（Windows）；别的系统没有命令行这一串，照平常的参数交。
fn add_raw(command: &mut Command, words: &[OsString]) {
    #[cfg(windows)]
    for word in words {
        command.raw_arg(word);
    }
    #[cfg(not(windows))]
    command.args(words);
}

#[cfg(all(test, unix))]
mod tests;
