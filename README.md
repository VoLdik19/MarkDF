# MarkDF

A fast desktop viewer/editor for Markdown and PDF (plus images, CSV, HTML and code), built with Rust + Tauri 2 and TypeScript. See [FEATURES.md](FEATURES.md) for everything it does.

## Build

Requirements: Node.js 20+, Rust (stable), Windows with WebView2.

```powershell
npm install
npm run dev                # development
npx tauri build --no-bundle   # release exe -> src-tauri/target/release/markdf.exe
npm test                   # frontend tests
```
