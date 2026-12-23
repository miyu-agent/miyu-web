//! 没有自己的默认程序时谁算纯文本（和终端 `src/launch/linux.rs` 同一条规矩）：照假的 `xdg-mime`、假的种类库走一遍。

use super::super::{Opened, open_with};
use crate::fake::{Fake, mime, shown};

/// 种类是 `kind`、自己没有默认程序的文件：交给了谁（`gio` 是纯文本的那个程序，`firefox` 是浏览器）。`library` 是 `share` 下面种类库里的几行。
async fn goes_to(tag: &str, kind: &str, library: &str) -> String {
    let says = mime(kind, &[("text/plain", "vim.desktop")]);
    let fake = Fake::new(tag, &[("xdg-mime", &says), ("gio", ""), ("firefox", "")]);
    fake.desktop("vim.desktop");
    subclasses(&fake, "share", library);
    opened_by(&fake, &[]).await
}

/// 往 `share`（相对这一套的目录）下面写一份种类库。
fn subclasses(fake: &Fake, share: &str, lines: &str) {
    let dir = fake.dir.join(share).join("mime");
    std::fs::create_dir_all(&dir).expect("建得了");
    std::fs::write(dir.join("subclasses"), lines).expect("写得进");
}

async fn opened_by(fake: &Fake, more: &[(&str, &str)]) -> String {
    let file = fake.file("a");
    assert_eq!(
        open_with(shown(&file), fake.env(more)).await,
        Opened::Opened
    );
    let last = fake.log().pop().expect("起过");
    last.split('|').next().unwrap_or_default().to_string()
}

#[tokio::test]
async fn pages_and_pictures_go_to_the_browser() {
    // 真的种类库里 html、svg 都是纯文本的子类：不照它（2026-10-24 项目主人：点 .html 进了编辑器）
    let library = "text/html text/plain\napplication/xhtml+xml application/xml\n\
        image/svg+xml application/xml\napplication/xml text/plain\n";
    for (tag, kind) in [
        ("html", "text/html"),
        ("xhtml", "application/xhtml+xml"),
        ("svg", "image/svg+xml"),
        ("png", "image/png"),
    ] {
        assert_eq!(goes_to(tag, kind, library).await, "firefox", "{kind}");
    }
}

#[tokio::test]
async fn other_text_goes_to_the_plain_text_program() {
    for (tag, kind) in [("sh", "text/x-shellscript"), ("rs", "text/rust")] {
        assert_eq!(goes_to(tag, kind, "").await, "gio", "{kind}");
    }
}

#[tokio::test]
async fn kinds_under_plain_text_go_to_the_plain_text_program() {
    // GNOME 上 .toml、.json 认成 `application/…`；隔几层的、有好几个父类的也算
    let library = "application/zip application/x-archive\napplication/toml text/plain\n\
        application/geo+json application/json\napplication/json application/x-other\n\
        application/json application/json5\napplication/json5 text/plain\n";
    for (tag, kind) in [
        ("toml", "application/toml"),
        ("geo", "application/geo+json"),
    ] {
        assert_eq!(goes_to(tag, kind, library).await, "gio", "{kind}");
    }
    for (tag, kind) in [("pdf", "application/pdf"), ("zip", "application/zip")] {
        assert_eq!(goes_to(tag, kind, library).await, "firefox", "{kind}");
    }
    // 没有种类库的（最小的系统）当不是
    assert_eq!(goes_to("bare", "application/toml", "").await, "firefox");
}

#[tokio::test]
async fn the_climb_ends_on_loops_and_after_eight_steps() {
    let looped = "a/a a/b\na/b a/c\na/c a/a\na/a a/a\n";
    assert_eq!(goes_to("loop", "a/a", looped).await, "firefox");
    let chain = |steps: usize| {
        let links: String = (1..steps).map(|n| format!("a/{} a/{n}\n", n - 1)).collect();
        format!("{links}a/{} text/plain\n", steps - 1)
    };
    assert_eq!(goes_to("eight", "a/0", &chain(8)).await, "gio");
    assert_eq!(goes_to("nine", "a/0", &chain(9)).await, "firefox");
}

#[tokio::test]
async fn the_library_is_read_from_every_data_folder() {
    let says = mime("application/toml", &[("text/plain", "vim.desktop")]);
    let programs = [("xdg-mime", says.as_str()), ("gio", ""), ("firefox", "")];
    // 自己家里的 `~/.local/share`
    let fake = Fake::new("own", &programs);
    fake.desktop("vim.desktop");
    subclasses(&fake, "home/.local/share", "application/toml a/b\n");
    assert_eq!(opened_by(&fake, &[]).await, "firefox");
    // 一条链分在两个目录里
    subclasses(&fake, "share", "a/b text/plain\n");
    assert_eq!(opened_by(&fake, &[]).await, "gio");
    // 设了 `XDG_DATA_HOME` 的照它，不看 `~/.local/share`
    let other = fake.dir.join("other");
    assert_eq!(
        opened_by(&fake, &[("XDG_DATA_HOME", shown(&other))]).await,
        "firefox"
    );
}

#[tokio::test]
async fn without_a_plain_text_program_a_browser_opens_it() {
    let says = mime("application/toml", &[]);
    let fake = Fake::new(
        "noplain",
        &[("xdg-mime", &says), ("gio", ""), ("firefox", "")],
    );
    subclasses(&fake, "share", "application/toml text/plain\n");
    assert_eq!(opened_by(&fake, &[]).await, "firefox");
}
