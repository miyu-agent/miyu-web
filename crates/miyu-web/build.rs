//! `miyu-web` release 链接参数：Linux x86_64 glibc 开启 `-z pack-relative-relocs`（RELR 打包）。

fn main() {
    let cfg = |name: &str| std::env::var(name).unwrap_or_default();
    if cfg("CARGO_CFG_TARGET_OS") == "linux"
        && cfg("CARGO_CFG_TARGET_ARCH") == "x86_64"
        && cfg("CARGO_CFG_TARGET_ENV") == "gnu"
        && cfg("PROFILE") == "release"
    {
        println!("cargo:rustc-link-arg-bin=miyu-web=-Wl,-z,pack-relative-relocs");
    }
}
