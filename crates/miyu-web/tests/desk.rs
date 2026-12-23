//! 这台电脑上的几样（`web-ui.md`「怎么走」第五条，2026-10-30）：`/open`、`/reveal`、`/exists`、`/pick-dir`、`/wallpaper` 要设备令牌，不带的、核心不认的 401；
//! 只认 `GET`；`/wallpaper/events` 不要令牌、是一条事件流、最多开 16 条（第四轮审查 W4-3）；对端不是回环的 403。不真开程序、文件管理器、选目录框：只开不在的。

use std::sync::Arc;
use std::sync::atomic::Ordering;

use tokio::io::{AsyncReadExt, AsyncWriteExt};

use crate::fake::{self, Core, LOGIN};
use crate::support::*;

/// 起网页软件和核心的替身。
async fn site() -> (Home, Arc<Core>, u16) {
    let home = Home::new();
    let core = Arc::new(Core::default());
    fake::serve(fake_core(&home), Arc::clone(&core));
    let (_, port, _serving) = start_with(&home, 0, settings(600)).await;
    (home, core, port)
}

fn bearer(login: &str) -> String {
    format!("Bearer {login}")
}

#[tokio::test]
async fn it_needs_a_login_the_core_knows() {
    let (_home, core, port) = site().await;
    let host = format!("127.0.0.1:{port}");
    for path in [
        "/open?path=%2Fnowhere%2Fat%2Fall",
        "/reveal?path=%2Fnowhere%2Fat%2Fall",
        "/exists?path=%2Fnowhere%2Fat%2Fall",
        "/pick-dir?title=x",
        "/wallpaper?dark=0",
    ] {
        assert_eq!(
            request(port, "GET", path, &host, &[]).await.status,
            401,
            "{path} 不带令牌"
        );
        let wrong = bearer("nope");
        let answer = request(port, "GET", path, &host, &[("Authorization", &wrong)]).await;
        assert_eq!(answer.status, 401, "{path} 核心不认");
    }
    let good = bearer(LOGIN);
    for path in ["/open", "/reveal", "/exists"] {
        let answer = request(port, "POST", path, &host, &[("Authorization", &good)]).await;
        assert_eq!(answer.status, 405, "{path} 只认 GET");
    }
    // 认的令牌：不在的不开，回「不在」
    for path in ["/open", "/reveal"] {
        let path = format!("{path}?path=%2Fnowhere%2Fat%2Fall");
        let answer = request(port, "GET", &path, &host, &[("Authorization", &good)]).await;
        assert_eq!(answer.status, 200);
        assert_eq!(answer.header("cache-control"), Some("no-store"));
        assert_eq!(String::from_utf8_lossy(&answer.body), r#"{"missing":true}"#);
    }
    assert!(core.hellos.load(Ordering::SeqCst) >= 1);
}

#[tokio::test]
async fn wallpaper_events_stream_without_a_login() {
    let (_home, _core, port) = site().await;
    let mut stream = tokio::net::TcpStream::connect(("127.0.0.1", port))
        .await
        .expect("连得上");
    let text = format!("GET /wallpaper/events HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\n\r\n");
    stream.write_all(text.as_bytes()).await.expect("写得进");
    let mut head = vec![0u8; 1024];
    let read = within("回头", stream.read(&mut head))
        .await
        .expect("读得到");
    let head = String::from_utf8_lossy(&head[..read]).to_lowercase();
    assert!(head.starts_with("http/1.1 200"), "{head}");
    assert!(head.contains("content-type: text/event-stream"), "{head}");
}

#[tokio::test]
async fn wallpaper_streams_are_capped() {
    let (_home, _core, port) = site().await;
    let text = format!("GET /wallpaper/events HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\n\r\n");
    let mut open = Vec::new();
    for _ in 0..=miyu_web::serve::MOST_WALLPAPER_STREAMS {
        let mut stream = tokio::net::TcpStream::connect(("127.0.0.1", port))
            .await
            .expect("连得上");
        stream.write_all(text.as_bytes()).await.expect("写得进");
        let mut head = [0u8; 12];
        within("回头", stream.read_exact(&mut head))
            .await
            .expect("读得到");
        open.push((head, stream));
    }
    let (last, _) = open.pop().expect("有");
    assert_eq!(&last, b"HTTP/1.1 503", "满了的不给");
    assert!(open.iter().all(|(head, _)| head == b"HTTP/1.1 200"));
    // 关掉一条，空出来的能再开
    drop(open.pop());
    tokio::time::sleep(std::time::Duration::from_millis(200)).await;
    let mut stream = tokio::net::TcpStream::connect(("127.0.0.1", port))
        .await
        .expect("连得上");
    stream.write_all(text.as_bytes()).await.expect("写得进");
    let mut head = [0u8; 12];
    within("回头", stream.read_exact(&mut head))
        .await
        .expect("读得到");
    assert_eq!(&head, b"HTTP/1.1 200");
}

/// 一个路径照 `URLSearchParams` 的写法转。
fn encoded(path: &std::path::Path) -> String {
    path.to_string_lossy()
        .bytes()
        .map(|b| match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' => (b as char).to_string(),
            other => format!("%{other:02X}"),
        })
        .collect()
}

/// 几个路径在不在（2026-12-23）：照问的先后一一对应，解不开的也占着位置；多于 64 个的 400。
#[tokio::test]
async fn paths_are_answered_in_the_order_they_were_asked() {
    let (home, _core, port) = site().await;
    let host = format!("127.0.0.1:{port}");
    let good = bearer(LOGIN);
    let file = home.dir.join("报告 1.md");
    std::fs::write(&file, "x").expect("写得进");
    let (file, dir) = (encoded(&file), encoded(&home.dir));
    let ask = async |query: &str| {
        let path = format!("/exists?{query}");
        let answer = request(port, "GET", &path, &host, &[("Authorization", &good)]).await;
        let body = String::from_utf8_lossy(&answer.body).into_owned();
        (answer.status, body)
    };
    let query = format!("path={dir}&path=%FF&path={file}&path=notes.md&path={dir}no&path={dir}");
    let expected = r#"{"kinds":["dir",null,"file",null,null,"dir"]}"#;
    assert_eq!(ask(&query).await, (200, expected.to_string()));
    assert_eq!(ask("").await, (200, r#"{"kinds":[]}"#.to_string()));
    let many = |count: usize| vec![format!("path={file}"); count].join("&");
    let (status, body) = ask(&many(64)).await;
    assert_eq!((status, body.matches("file").count()), (200, 64));
    assert_eq!(ask(&many(65)).await.0, 400);
}

/// 审计 #088：数据根外面、上一层在的目录不建，回「不在」（原来建出来再开）。不真开文件管理器：外面的不建也就不开。
#[tokio::test]
async fn reveal_does_not_make_folders_outside_the_data_root() {
    let (home, _core, port) = site().await;
    let host = format!("127.0.0.1:{port}");
    // 名字是会建的那种（`skills`），只因为在外面才不建
    let outside = home.dir.join("skills");
    let encoded = encoded(&outside);
    let good = bearer(LOGIN);
    let answer = request(
        port,
        "GET",
        &format!("/reveal?path={encoded}"),
        &host,
        &[("Authorization", &good)],
    )
    .await;
    assert_eq!(answer.status, 200);
    assert_eq!(String::from_utf8_lossy(&answer.body), r#"{"missing":true}"#);
    assert!(!outside.exists(), "数据根外面的不建");
}
