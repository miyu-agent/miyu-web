//! Windows 的路径照写法认（`/open`、`/reveal`、`/exists` 用）：只看字，不碰文件，所以别的系统上也编、也测。

/// 有没有备用数据流的写法：盘符以外还有 `:`（`a.txt:b.exe`、`a.exe::$DATA`）。
pub(crate) fn has_stream(path: &str) -> bool {
    let path = path.replace('/', r"\");
    let rest = path
        .strip_prefix(r"\\?\")
        .or_else(|| path.strip_prefix(r"\\.\"))
        .unwrap_or(&path);
    let rest = match rest.as_bytes() {
        [drive, b':', ..] if drive.is_ascii_alphabetic() => &rest[2..],
        _ => rest,
    };
    rest.contains(':')
}

/// 交给资源管理器、`rundll32` 的写法：`/` 换成 `\`，去掉 `\\?\`（两样它们都不认）。
pub(crate) fn plain(path: &str) -> String {
    let path = path.replace('/', r"\");
    if let Some(share) = path.strip_prefix(r"\\?\UNC\") {
        return format!(r"\\{share}");
    }
    match path.strip_prefix(r"\\?\") {
        Some(rest) if rest.as_bytes().get(1) == Some(&b':') => rest.to_string(),
        _ => path,
    }
}

/// 本机盘上的绝对路径拆成两截：盘的根（`\\?\C:\`）和后面那一段；`\\server\share`、`\\?\UNC\…`、`\\.\…` 这些和相对路径都不是。
fn on_disk(path: &str) -> Option<(String, String)> {
    let path = path.replace('/', r"\");
    let path = path.strip_prefix(r"\\?\").unwrap_or(&path);
    // 挂在文件夹上的本机盘，读链接读出来是 `\\?\Volume{…}\`
    if let Some((volume, rest)) = path.split_once(r"}\")
        && let Some(id) = volume.strip_prefix("Volume{")
        && id.bytes().all(|b| b.is_ascii_hexdigit() || b == b'-')
    {
        return Some((format!(r"\\?\Volume{{{id}}}\"), rest.to_string()));
    }
    match path.as_bytes() {
        [drive, b':', b'\\', ..] if drive.is_ascii_alphabetic() => {
            Some((format!(r"\\?\{}", &path[..3]), path[3..].to_string()))
        }
        _ => None,
    }
}

/// 路上的一段是什么。
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum Part {
    /// 在，不是链接。
    Plain,
    /// 是链接，指到这里。
    Link(String),
    /// 不在、看不了。
    Gone,
}

/// 链接最多跟几个。
const HOPS: usize = 32;

/// `path` 真正在本机盘上的哪儿：不是本机盘的、路上的链接指到别的机器的交 `None`。一段一段往下走，每一段先问 `look`（只看这一段本身、
/// 不跟链接），确定是本机的才接着走——问 `\\server\share` 上的文件在不在，Windows 就把这个人的登录凭据发给那台机器了，跟着一个指过去的
/// 链接问也一样。交回的、问 `look` 的都是 `\\?\` 的写法：系统不再替它改（`COM1` 当成设备、末尾的点和空格去掉）。
pub(crate) fn settle(path: &str, look: &dyn Fn(&str) -> Part) -> Option<String> {
    if has_stream(path) {
        return None;
    }
    let (mut root, rest) = on_disk(path)?;
    let mut done: Vec<String> = Vec::new();
    let mut left: Vec<String> = pieces(&rest);
    let mut hops = 0;
    while let Some(piece) = left.pop() {
        match piece.as_str() {
            "" | "." => continue,
            ".." => {
                done.pop();
                continue;
            }
            _ => done.push(piece),
        }
        match look(&whole(&root, &done)) {
            Part::Plain => {}
            Part::Gone => return None,
            Part::Link(target) => {
                hops += 1;
                if hops > HOPS {
                    return None;
                }
                done.pop();
                let target = target.replace('/', r"\");
                if let Some((other, rest)) = on_disk(&target) {
                    root = other;
                    done.clear();
                    left.extend(pieces(&rest));
                } else if target.starts_with(r"\\") || target.contains(':') {
                    return None;
                } else {
                    if target.starts_with('\\') {
                        done.clear();
                    }
                    left.extend(pieces(&target));
                }
            }
        }
    }
    Some(whole(&root, &done))
}

/// 拆成一段一段，倒过来放（从后往前取）。
fn pieces(rest: &str) -> Vec<String> {
    rest.split('\\').rev().map(str::to_string).collect()
}

fn whole(root: &str, done: &[String]) -> String {
    format!("{root}{}", done.join(r"\"))
}

#[cfg(test)]
mod tests;
