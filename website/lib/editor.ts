import { indentWithTab } from "@codemirror/commands";
import { css } from "@codemirror/lang-css";
import { html } from "@codemirror/lang-html";
import { javascript } from "@codemirror/lang-javascript";
import { Compartment, EditorState, type Extension } from "@codemirror/state";
import { keymap } from "@codemirror/view";
import { basicSetup, EditorView } from "codemirror";
import { sinthLanguage } from "./sinth-mode";
import { editorTheme } from "./theme";

const LANGUAGES: Record<string, () => Extension> = { sinth: () => sinthLanguage, html, js: () => javascript(), css };

export interface EditorSettings {
  code: string;
  language: string;
  readonly: boolean;
  label: string;
  changed: (code: string) => void;
}

export interface Editor {
  setCode(code: string): void;
  setReadonly(readonly: boolean): void;
  destroy(): void;
}

const access = (readonly: boolean): Extension => [EditorState.readOnly.of(readonly), EditorView.editable.of(!readonly)];

export function createEditor(parent: HTMLElement, settings: EditorSettings): Editor {
  const mode = new Compartment();
  const view = new EditorView({
    parent,
    doc: settings.code,
    extensions: [
      basicSetup,
      keymap.of([indentWithTab]),
      EditorState.tabSize.of(2),
      LANGUAGES[settings.language](),
      editorTheme,
      mode.of(access(settings.readonly)),
      EditorView.contentAttributes.of({ "aria-label": settings.label, tabindex: "0" }),
      EditorView.updateListener.of(update => {
        if (update.docChanged) settings.changed(update.state.doc.toString());
      }),
    ],
  });
  return {
    setCode(code) {
      if (code !== view.state.doc.toString()) view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: code } });
    },
    setReadonly: readonly => view.dispatch({ effects: mode.reconfigure(access(readonly)) }),
    destroy: () => view.destroy(),
  };
}
