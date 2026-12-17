/** CodeMirror 6 factory shared by the Markdown, code, text, CSV and HTML viewers. */
import { Compartment, EditorState, type Extension } from "@codemirror/state";
import {
  EditorView,
  drawSelection,
  dropCursor,
  highlightActiveLine,
  highlightActiveLineGutter,
  highlightSpecialChars,
  keymap,
  lineNumbers,
  rectangularSelection,
} from "@codemirror/view";
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { highlightSelectionMatches, searchKeymap } from "@codemirror/search";
import { closeBrackets, closeBracketsKeymap } from "@codemirror/autocomplete";
import {
  HighlightStyle,
  LanguageDescription,
  bracketMatching,
  foldGutter,
  foldKeymap,
  indentUnit,
  syntaxHighlighting,
} from "@codemirror/language";
import { languages } from "@codemirror/language-data";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { tags as t } from "@lezer/highlight";
import type { Settings } from "../../domain/settings";

const highlightStyle = HighlightStyle.define([
  { tag: [t.keyword, t.operatorKeyword, t.modifier], color: "var(--syn-keyword)" },
  { tag: [t.string, t.special(t.string), t.regexp], color: "var(--syn-string)" },
  { tag: [t.number, t.bool, t.null, t.atom], color: "var(--syn-number)" },
  { tag: [t.comment, t.lineComment, t.blockComment], color: "var(--syn-comment)", fontStyle: "italic" },
  { tag: [t.function(t.variableName), t.function(t.propertyName), t.labelName], color: "var(--syn-function)" },
  { tag: [t.typeName, t.className, t.namespace], color: "var(--syn-type)" },
  { tag: [t.propertyName, t.attributeName], color: "var(--syn-property)" },
  { tag: [t.tagName, t.angleBracket], color: "var(--syn-tag)" },
  { tag: [t.heading, t.heading1, t.heading2, t.heading3], color: "var(--syn-heading)", fontWeight: "700" },
  { tag: t.strong, fontWeight: "700" },
  { tag: t.emphasis, fontStyle: "italic" },
  { tag: t.strikethrough, textDecoration: "line-through" },
  { tag: [t.link, t.url], color: "var(--syn-link)", textDecoration: "underline" },
  { tag: [t.processingInstruction, t.monospace], color: "var(--syn-string)" },
  { tag: [t.meta, t.contentSeparator, t.quote], color: "var(--syn-comment)" },
]);

const baseTheme = EditorView.theme({
  "&": { height: "100%", backgroundColor: "var(--editor-bg)", color: "var(--text)" },
  ".cm-scroller": { fontFamily: "var(--editor-font)", fontSize: "var(--editor-size)", lineHeight: "1.6" },
  ".cm-content": { caretColor: "var(--accent)", padding: "12px 0" },
  ".cm-cursor": { borderLeftColor: "var(--accent)", borderLeftWidth: "2px" },
  "&.cm-focused": { outline: "none" },
  ".cm-gutters": { backgroundColor: "var(--editor-bg)", color: "var(--text-faint)", border: "none" },
  ".cm-activeLine": { backgroundColor: "var(--editor-active-line)" },
  ".cm-activeLineGutter": { backgroundColor: "var(--editor-active-line)", color: "var(--text)" },
  ".cm-selectionBackground, &.cm-focused .cm-selectionBackground, ::selection": {
    backgroundColor: "rgb(var(--accent-rgb) / 0.28) !important",
  },
  ".cm-selectionMatch": { backgroundColor: "rgb(var(--accent-rgb) / 0.18)" },
  ".cm-matchingBracket": { backgroundColor: "rgb(var(--accent-rgb) / 0.25)", outline: "none" },
  ".cm-panels": { backgroundColor: "var(--surface-2)", color: "var(--text)", borderColor: "var(--border)" },
  ".cm-panels input, .cm-panels button": { fontFamily: "inherit" },
  ".cm-searchMatch": { backgroundColor: "rgb(var(--accent-rgb) / 0.3)" },
  ".cm-searchMatch.cm-searchMatch-selected": { backgroundColor: "rgb(var(--accent-rgb) / 0.55)" },
  ".cm-foldPlaceholder": { backgroundColor: "var(--surface-3)", border: "none", color: "var(--text-dim)" },
});

export interface EditorOptions {
  parent: HTMLElement;
  doc: string;
  filename: string;
  settings: Settings;
  onChange?: (text: string) => void;
  onSelection?: (line: number, col: number) => void;
  extensions?: Extension[];
  readOnly?: boolean;
  markdownMode?: boolean;
}

export interface EditorHandle {
  view: EditorView;
  getText(): string;
  setText(text: string): void;
  focus(): void;
  applySettings(settings: Settings): void;
  destroy(): void;
}

/** Finds the CodeMirror language for a file name (used for syntax highlighting). */
export function languageFor(filename: string): LanguageDescription | null {
  return LanguageDescription.matchFilename(languages, filename);
}

export function createEditor(opts: EditorOptions): EditorHandle {
  const wrap = new Compartment();
  const gutters = new Compartment();
  const tabs = new Compartment();
  const attrs = new Compartment();
  const lang = new Compartment();
  const readOnly = new Compartment();

  const settingsExtensions = (s: Settings) => ({
    wrap: s.lineWrap ? EditorView.lineWrapping : [],
    gutters: s.lineNumbers ? [lineNumbers(), highlightActiveLineGutter(), foldGutter()] : [],
    tabs: [EditorState.tabSize.of(s.tabSize), indentUnit.of(" ".repeat(s.tabSize))],
    attrs: EditorView.contentAttributes.of({ spellcheck: String(s.spellcheck), autocorrect: "off" }),
  });
  const initial = settingsExtensions(opts.settings);

  let suppress = false;
  const view = new EditorView({
    parent: opts.parent,
    state: EditorState.create({
      doc: opts.doc,
      extensions: [
        highlightSpecialChars(),
        history(),
        drawSelection(),
        dropCursor(),
        EditorState.allowMultipleSelections.of(true),
        rectangularSelection(),
        bracketMatching(),
        closeBrackets(),
        highlightActiveLine(),
        highlightSelectionMatches(),
        syntaxHighlighting(highlightStyle),
        baseTheme,
        keymap.of([...closeBracketsKeymap, ...defaultKeymap, ...searchKeymap, ...historyKeymap, ...foldKeymap, indentWithTab]),
        wrap.of(initial.wrap),
        gutters.of(initial.gutters),
        tabs.of(initial.tabs),
        attrs.of(initial.attrs),
        lang.of([]),
        readOnly.of(EditorState.readOnly.of(opts.readOnly ?? false)),
        EditorView.updateListener.of((u) => {
          if (u.docChanged && !suppress) opts.onChange?.(u.state.doc.toString());
          if ((u.selectionSet || u.docChanged) && opts.onSelection) {
            const head = u.state.selection.main.head;
            const line = u.state.doc.lineAt(head);
            opts.onSelection(line.number, head - line.from + 1);
          }
        }),
        ...(opts.extensions ?? []),
      ],
    }),
  });

  // Load the language lazily so startup stays fast.
  if (opts.markdownMode) {
    view.dispatch({ effects: lang.reconfigure(markdown({ base: markdownLanguage, codeLanguages: languages })) });
  } else {
    const desc = languageFor(opts.filename);
    if (desc) {
      desc
        .load()
        .then((support) => view.dispatch({ effects: lang.reconfigure(support) }))
        .catch(() => undefined);
    }
  }

  return {
    view,
    getText: () => view.state.doc.toString(),
    setText(text) {
      suppress = true;
      view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text } });
      suppress = false;
    },
    focus: () => view.focus(),
    applySettings(s) {
      const e = settingsExtensions(s);
      view.dispatch({
        effects: [wrap.reconfigure(e.wrap), gutters.reconfigure(e.gutters), tabs.reconfigure(e.tabs), attrs.reconfigure(e.attrs)],
      });
    },
    destroy: () => view.destroy(),
  };
}
