<div align="center">

<img src="app-icon.png" alt="MarkDF" width="110" />

# MarkDF

**A fast, modern desktop app to read and edit Markdown and PDF files — in tabs, like a browser.**

Built with Rust + Tauri 2 and TypeScript. No Electron, no framework, ~9 MB.

</div>

---

## Why

Stop opening PDFs in a browser and Markdown in a code editor. MarkDF opens both (and more) in one lightweight window with tabs, and lets you actually edit them.

## Highlights

### Markdown
- **Preview / Split / Code** modes with a formatting toolbar and shortcuts
- GitHub-style tables, task lists (click the checkbox to toggle), syntax-highlighted code, KaTeX math, front matter
- Outline panel, local images, export to HTML, print / save as PDF, optional auto-save

### PDF
- Smooth viewing: thumbnails, bookmarks, links, search, zoom, password-protected files
- **Editing:** double-click any text to replace it (keeps size, weight and color), plus highlight, text, shapes, arrows, pen, whiteout, images and signatures
- Page tools: rotate, delete, reorder, insert blank pages, merge another PDF, extract pages
- Unicode text support (Czech and other accents work), full undo/redo

### Everything else
- Tabs you can reorder, pin, middle-click to close and reopen; session restore
- Command palette (`Ctrl+Shift+P`), folder explorer, drag & drop, "Open with" support
- Also opens images/SVG, CSV/TSV (sortable table), HTML preview, JSON and source code
- Dark/light themes, accent colors, UI zoom, auto-reload when files change on disk

See [FEATURES.md](FEATURES.md) for the full list and known limitations.

## Keyboard shortcuts

| Action | Shortcut |
|---|---|
| Command palette | `Ctrl+Shift+P` |
| Open / Save | `Ctrl+O` / `Ctrl+S` |
| New tab / Close tab / Reopen | `Ctrl+T` / `Ctrl+W` / `Ctrl+Shift+T` |
| Toggle sidebar | `F4` |
| Find in PDF | `Ctrl+F` |
| PDF tools | `V` select, `H` highlight, `T` text, `R` rectangle, `P` pen |

## Build from source

Requirements: Node.js 20+, Rust (stable) and WebView2 (included in Windows 11).

```powershell
npm install
npm run dev                    # run in development
npx tauri build --no-bundle    # release exe → src-tauri/target/release/markdf.exe
npm test                       # frontend tests
cargo test --manifest-path src-tauri/Cargo.toml
```

## Architecture

Small, single-purpose modules, wired together through interfaces:

- **Rust backend** (`src-tauri/src`): `domain` → `services` → `infrastructure` → thin `commands`, composed in `lib.rs`
- **Frontend** (`src`): `core` utilities, `domain` state, injected `services`, `commands` registry, `ui` shell, and one folder per format under `viewers/`

Extending is one registration:

| To add… | Do this |
|---|---|
| A file format | Implement `Viewer` + `ViewerFactory`, register in `app.ts` |
| A setting | Add an entry to `SETTING_DEFS` (the settings page is generated) |
| A command | Register it in `CommandRegistry` |
| A PDF tool | Implement `Tool` in `viewers/pdf/tools` |

## Limitations

PDF text editing is cover-and-replace (no reflow of the original paragraph); password-protected PDFs are view-only; HTML previews never run scripts; interactive PDF form fields can't be filled in yet.
