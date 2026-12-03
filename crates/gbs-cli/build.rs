use std::env;
use std::fs;
use std::path::PathBuf;

fn main() {
    let manifest_dir = PathBuf::from(env::var("CARGO_MANIFEST_DIR").unwrap());
    let mcp_html = manifest_dir
        .join("..")
        .join("..")
        .join("dist-mcp")
        .join("mcp-app.html");
    println!("cargo:rerun-if-changed={}", mcp_html.display());

    let out_dir = PathBuf::from(env::var("OUT_DIR").unwrap());
    let dest = out_dir.join("mcp-app.html");

    if mcp_html.exists() {
        let content = fs::read_to_string(&mcp_html)
            .expect("读取 dist-mcp/mcp-app.html 失败");
        fs::write(&dest, content).expect("写入 OUT_DIR/mcp-app.html 失败");
    } else {
        let fallback = r#"<!doctype html>
<html lang="zh-CN">
  <head><meta charset="UTF-8"><title>Git Branch Studio</title></head>
  <body style="font-family:system-ui,sans-serif;padding:24px;">
    <h3>Git Branch Studio MCP App 资源未内置</h3>
    <p>请先在仓库根目录执行 <code>pnpm run build:mcp-app</code> 后再重新编译 <code>gbs-cli</code>。</p>
  </body>
</html>"#;
        fs::write(&dest, fallback).expect("写入 fallback mcp-app.html 失败");
    }
}
