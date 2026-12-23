//! 打开就会运行的文件（`/open`）：交给系统打开，跑起来的就是它自己。这种不开，改成在文件管理器里选中，要不要跑由人决定。
//!
//! 照名字认一遍、照指向的真实文件的名字再认一遍（调的一方把两个名字都交来），有一个是就算；Linux 上还照 `xdg-mime` 说的种类。
//! `.sh`、`.py` 在 Linux 上交给默认程序是进编辑器，照开；在 Windows 上是跑它，不开。

/// Windows 上双击就跑、或者照里面写的去跑别的、改系统设置的。
const WINDOWS: &[&str] = &[
    "exe",
    "com",
    "bat",
    "cmd",
    "ps1",
    "psm1",
    "vbs",
    "vbe",
    "js",
    "jse",
    "wsf",
    "wsh",
    "msi",
    "msix",
    "appx",
    "scr",
    "pif",
    "cpl",
    "hta",
    "lnk",
    "url",
    "reg",
    "jar",
    "msc",
    "chm",
    "inf",
    "scf",
    "py",
    "pyw",
    "rb",
    "pl",
    "sh",
    "application",
    "appref-ms",
    "settingcontent-ms",
    "search-ms",
    "library-ms",
    // 同一类的：安装包的别的写法、Python 装上以后也认的、脚本组件
    "msp",
    "msixbundle",
    "appxbundle",
    "appinstaller",
    "pyc",
    "pyz",
    "pyzw",
    "rbw",
    "ws",
    "wsc",
    "sct",
];

/// macOS 上的（有执行位的普通文件另算，它在终端里跑）。
const MACOS: &[&str] = &[
    "command", "tool", "terminal", "workflow", "pkg", "mpkg", "app", "jar", "webloc", "inetloc",
    "fileloc", "action",
];

/// Linux 上的。
const LINUX: &[&str] = &["desktop", "appimage", "run", "jar"];

/// `xdg-mime` 说是这些种类的：程序、启动器；Java 的包、Windows 的程序装了 Java、Wine 就能直接跑。
const KINDS: &[&str] = &[
    "application/x-executable",
    "application/x-pie-executable",
    "application/x-sharedlib",
    "application/x-desktop",
    "application/vnd.appimage",
    "application/x-iso9660-appimage",
    "application/java-archive",
    "application/x-java-archive",
    "application/vnd.microsoft.portable-executable",
    "application/x-ms-dos-executable",
    "application/x-msdownload",
    "application/x-msi",
    "application/x-ms-shortcut",
];

/// 默认程序是它的，交给它就是跑（Wine 还认 `.bat`，没有它的时候 `.bat` 是进编辑器）。
const RUNNER: &str = "wine.desktop";

/// 照名字：`os` 照 `std::env::consts::OS` 的写法（测试里能换）；`pathext` 是 Windows 的环境变量 `PATHEXT`（这台电脑上另外装的脚本
/// 语言会写进去）。
pub(crate) fn name_runs(os: &str, name: &str, pathext: Option<&str>) -> bool {
    // Windows 打开时把末尾的点和空格去掉：`a.exe.` 开的就是 `a.exe`
    let name = if os == "windows" {
        name.trim_end_matches(['.', ' '])
    } else {
        name
    };
    let Some((_, ending)) = name.rsplit_once('.') else {
        return false;
    };
    let ending = ending.to_ascii_lowercase();
    let known = match os {
        "windows" => WINDOWS,
        "macos" => MACOS,
        _ => LINUX,
    };
    known.contains(&ending.as_str())
        || (os == "windows"
            && pathext.is_some_and(|list| {
                list.split(';')
                    .filter_map(|one| one.trim().strip_prefix('.'))
                    .any(|one| one.eq_ignore_ascii_case(&ending))
            }))
}

/// 照 `xdg-mime` 说的种类。
pub(crate) fn kind_runs(kind: &str) -> bool {
    KINDS.contains(&kind.to_ascii_lowercase().as_str())
}

/// 默认程序（桌面文件的名字）是不是专门跑它的。
pub(crate) fn runner(id: &str) -> bool {
    id == RUNNER
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn windows_script_names_run_however_they_are_written() {
        let runs = |name: &str| name_runs("windows", name, None);
        for ending in [
            "exe",
            "com",
            "bat",
            "cmd",
            "ps1",
            "psm1",
            "vbs",
            "vbe",
            "js",
            "jse",
            "wsf",
            "wsh",
            "msi",
            "msix",
            "appx",
            "scr",
            "pif",
            "cpl",
            "hta",
            "lnk",
            "url",
            "reg",
            "jar",
            "msc",
            "chm",
            "inf",
            "scf",
            "py",
            "pyw",
            "rb",
            "pl",
            "sh",
            "application",
            "appref-ms",
            "settingcontent-ms",
            "search-ms",
            "library-ms",
        ] {
            assert!(runs(&format!("报告.{ending}")), "{ending}");
            assert!(runs(&format!("a.{}", ending.to_uppercase())), "{ending}");
        }
        // 系统打开时去掉末尾的点和空格
        for name in ["a.exe.", "a.exe ", "a.js. . ", "发票.pdf.lnk", ".js"] {
            assert!(runs(name), "{name:?}");
        }
        for name in [
            "a.txt", "a.md", "a.json", "a.html", "js", "a.jsx", "a.ts", "README", "",
        ] {
            assert!(!runs(name), "{name:?}");
        }
    }

    #[test]
    fn windows_also_reads_pathext() {
        let list = Some(".COM;.EXE; .Tcl ;;.");
        assert!(name_runs("windows", "a.tcl", list));
        assert!(!name_runs("windows", "a.tcl", None));
        assert!(!name_runs("windows", "a.txt", list));
        assert!(!name_runs("windows", "a", list));
        assert!(!name_runs("linux", "a.tcl", list), "别的系统不看它");
    }

    #[test]
    fn macos_and_linux_have_their_own_lists() {
        for ending in [
            "command", "tool", "terminal", "workflow", "pkg", "mpkg", "app", "jar", "webloc",
            "inetloc", "fileloc", "action", "Command",
        ] {
            assert!(name_runs("macos", &format!("a.{ending}"), None), "{ending}");
        }
        for name in ["a.desktop", "Tool-x86_64.AppImage", "setup.run", "a.JAR"] {
            assert!(name_runs("linux", name, None), "{name}");
        }
        // 这些在 Linux 上交给默认程序是进编辑器
        for name in ["a.sh", "a.py", "a.js", "a.desktop.txt", "a.md"] {
            assert!(!name_runs("linux", name, None), "{name}");
        }
        assert!(!name_runs("macos", "a.py", None));
    }

    #[test]
    fn linux_kinds_that_are_programs() {
        for kind in [
            "application/x-executable",
            "application/x-pie-executable",
            "application/x-sharedlib",
            "application/x-desktop",
            "application/vnd.microsoft.portable-executable",
        ] {
            assert!(kind_runs(kind), "{kind}");
        }
        for kind in ["text/plain", "text/x-shellscript", "application/pdf", ""] {
            assert!(!kind_runs(kind), "{kind}");
        }
        assert!(runner("wine.desktop") && !runner("vim.desktop"));
    }
}
