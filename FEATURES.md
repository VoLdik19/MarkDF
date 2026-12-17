# MarkDF – features

MarkDF is a fast desktop viewer/editor for **Markdown** and **PDF** (plus many other formats), built with
**Rust + Tauri 2** (backend) and **TypeScript** (UI, no framework).

Run it: `MarkDF.exe` (or `src-tauri\target\release\markdf.exe`). Double-click, or use *Open with → MarkDF* on `.md` / `.pdf` files.

## What you asked for

| Request | Status |
|---|---|
| Open `.md` and `.pdf` | ✅ |
| Browser-like multiple tabs | ✅ drag to reorder, pin, middle-click close, reopen closed tab |
| Edit PDF | ✅ annotations, text, whiteout, signature, page operations (see below) |
| Edit Markdown + show source | ✅ Preview / Split / Code modes with formatting toolbar |
| Modern, polished UI | ✅ custom title bar, dark/light themes, accent colors |
| Rust + Tauri → .exe | ✅ |
| SOLID, modular, atomic | ✅ see *Architecture* |
| Settings | ✅ Settings tab (auto-saved) |
| More formats | ✅ images, SVG, CSV/TSV, HTML, JSON, source code |
| Icon | ✅ orange "M↓" on a document |

## Extra features I added (beyond the request)

**App**
- Command palette (`Ctrl+Shift+P`) – every action, open tabs and recent files, fuzzy search
- Explorer sidebar (open a folder, browse files, `F4` / `Ctrl+B`)
- Session restore – reopens your tabs, active tab and scroll state on next launch
- Reopen closed tab (`Ctrl+Shift+T`), pinned tabs, drag-reorder tabs, tab context menu
- Drag & drop files onto the window to open them
- Single instance: opening another file while MarkDF runs adds a tab to the existing window
- Auto-reload when a file changes on disk (asks first if you have unsaved edits)
- Recent files on the start page
- Unsaved-changes protection on close
- UI zoom, theme (dark/light/system), accent color, status bar toggle

**Markdown**
- Live preview with GitHub-style tables, task lists, strikethrough, footnote-style extras, front matter display
- Syntax-highlighted code blocks, KaTeX math (`$..$`, `$$..$$`)
- Click task-list checkboxes in the preview to toggle them in the file
- Outline panel, local images resolved relative to the file, relative links open in new tabs
- Formatting toolbar (bold, italic, headings, lists, links, tables, code…) and shortcuts
- Export to standalone HTML, print / save as PDF
- Optional auto-save
- Safe: preview is sanitized (DOMPurify)

**PDF viewer**
- Smooth page rendering with selectable text, clickable links, outline/bookmarks, thumbnails
- Search with match highlighting (`Ctrl+F`, `F3`), go-to-page, zoom, fit width / fit page
- Password-protected PDFs: prompts for the password
- Optional dark-mode inversion

**PDF editor**
- Tools: highlight (on selected text), text (Unicode – Czech etc. works), rectangle, ellipse, line, arrow, freehand pen, whiteout, image, signature pad
- Text tool has a "white background" option so you can cover and replace existing text
- Select / move / resize / duplicate / delete annotations, arrow-key nudging, color & width controls
- Full undo/redo
- Page operations: rotate, delete, move, insert blank page, insert pages from another PDF (merge), extract page
- Edits are written into the PDF on save (`Ctrl+S`), *Save as* keeps the original

**Other formats**
- Images (PNG, JPG, GIF, WebP, SVG…) with zoom / fit / rotate / checkerboard background
- CSV / TSV as a sortable, filterable table
- HTML preview (scripts disabled for safety) with source editing
- Code / text / JSON / config files with CodeMirror editor, syntax highlighting, JSON formatting

## Honest limitations
- PDF "text editing" is *cover and replace* (whiteout + new text), not true reflow of the original text.
- Encrypted PDFs can be viewed, but not edited/saved.
- Page operations flatten annotations that are not yet saved into the PDF first.
- HTML preview never runs scripts.
- Filling interactive PDF form fields is not supported.

## Architecture
- `src-tauri/src` – `domain` (pure types), `services` (file ops, launch, external open), `infrastructure` (JSON store behind a `DocumentStore` trait), `commands` (thin IPC adapters), `lib.rs` composition root.
- `src` – `core` (utilities), `domain` (tabs, settings, undo), `services` (injected through one `AppServices` interface), `commands` (registry + key binder), `ui` (title bar, palette, sidebar…), `viewers` (one folder per format).
- **Adding a format** = write a `Viewer` + `ViewerFactory`, register it in `app.ts`. Nothing else changes.
- **Adding a setting** = add one entry to `SETTING_DEFS`; the settings page is generated from it.
- **Adding a command** = register it in `CommandRegistry`; it appears in the palette and can have a shortcut.
- **Adding a PDF tool** = implement `Tool` in `viewers/pdf/tools`.

## Tested
- 12 Rust tests, 43 frontend tests, TypeScript strict type-check.
- Real-app tests of the built exe (driven through the WebView): opened every format, Markdown split-edit + save (incl. Czech characters and task toggling), PDF rectangle / pen / Czech text → saved → reopened with edits burned in, undo/redo, search, insert/rotate/delete page, command palette, settings page, light theme.

## Developer notes
- `npm run dev` / `npm run build`, `npx tauri build --no-bundle` for the exe.
- Debug hook: set `localStorage['markdf.debug']='1'` and reload to expose `window.__markdf`.
