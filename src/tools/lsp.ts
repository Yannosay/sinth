import * as fs from "fs";
import * as path from "path";
import { fileURLToPath, pathToFileURL } from "url";
import { Diagnostic, Loc, SinthError } from "../compiler/diagnostics";
import { loadConfig, realRoot } from "../project/config";
import { Project } from "../project/project";
import { explain } from "./codes";
import { format } from "./format";
import { LanguageService, Place, SymbolKind, wordAt } from "./language";

interface Message {
  id?: number | string;
  method?: string;
  params?: Record<string, unknown>;
}

interface Position {
  line: number;
  character: number;
}

interface Range {
  start: Position;
  end: Position;
}

interface Located {
  root: string;
  file: string;
}

interface Document {
  opened: string;
  text: string;
  timer?: NodeJS.Timeout;
}

const CHECK_DELAY = 200;
const SYMBOL_KINDS: Record<SymbolKind, number> = { component: 5, function: 12, variable: 13, constant: 14, parameter: 13, type: 26, import: 2, element: 19, keyword: 14, attribute: 7, event: 24 };
const COMPLETION_KINDS: Record<SymbolKind, number> = { component: 7, function: 3, variable: 6, constant: 21, parameter: 10, type: 25, import: 9, element: 7, keyword: 14, attribute: 10, event: 23 };
const SEVERITIES: Record<Diagnostic["severity"], number> = { error: 1, warning: 2, hint: 4 };

const toPlace = (p: Position): Place => ({ line: p.line + 1, col: p.character + 1 });
const toPosition = (p: Place): Position => ({ line: Math.max(0, p.line - 1), character: Math.max(0, p.col - 1) });

function projectRootOf(file: string, workspace: string[]): string {
  const limit = workspace.filter(w => file.startsWith(w + path.sep)).sort((a, b) => a.length - b.length)[0];
  for (let dir = path.dirname(file); ; dir = path.dirname(dir)) {
    if (fs.existsSync(path.join(dir, "sinth.config.json"))) return dir;
    if (dir === limit || dir === path.dirname(dir)) return limit ?? path.dirname(file);
  }
}

export class LanguageServer {
  private readonly documents = new Map<string, Document>();
  private readonly services = new Map<string, LanguageService>();
  private readonly linked = new Map<string, string>();
  private workspace: string[] = [];
  private stopping = false;

  constructor(private readonly write: (message: object) => void, private readonly version: string, private readonly exit: (code: number) => void) {}

  receive(message: Message): void {
    if (!message.method) return;
    const { id, method, params = {} } = message;
    if (id === undefined) {
      this.guard(() => this.notified(method, params));
      return;
    }
    try {
      this.write({ jsonrpc: "2.0", id, result: this.answer(method, params) ?? null });
    } catch (err) {
      const unknown = err instanceof UnknownMethod;
      this.write({ jsonrpc: "2.0", id, error: { code: unknown ? -32601 : -32603, message: (err as Error).message } });
    }
  }

  private guard(run: () => void): void {
    try {
      run();
    } catch (err) {
      this.write({ jsonrpc: "2.0", method: "window/logMessage", params: { type: 1, message: `Sinth: ${(err as Error).stack ?? String(err)}` } });
    }
  }

  private notified(method: string, params: Record<string, unknown>): void {
    const doc = params.textDocument as { uri: string; text?: string } | undefined;
    switch (method) {
      case "textDocument/didOpen": this.changed(doc!.uri, doc!.text ?? ""); break;
      case "textDocument/didChange": this.edited(doc!.uri, params.contentChanges as { text: string; range?: Range }[]); break;
      case "textDocument/didSave": this.checkAll(); break;
      case "textDocument/didClose": this.closed(doc!.uri); break;
      case "workspace/didChangeWatchedFiles": this.filesChanged(params.changes as { uri: string }[]); break;
      case "exit": this.exit(this.stopping ? 0 : 1); break;
    }
  }

  private answer(method: string, params: Record<string, unknown>): unknown {
    if (method === "initialize") return this.initialize(params);
    if (method === "shutdown") {
      this.stopping = true;
      return null;
    }
    const uri = (params.textDocument as { uri: string } | undefined)?.uri;
    const doc = uri === undefined ? undefined : this.documents.get(uri);
    if (!HANDLED.has(method)) throw new UnknownMethod(`Unknown request '${method}'`);
    if (!doc) return null;
    if (method === "textDocument/formatting") return this.formatting(doc, params.options as { tabSize?: number; insertSpaces?: boolean } | undefined);
    if (!fs.existsSync(doc.opened)) return null;
    const { root, file } = this.locate(doc);
    const service = this.serviceFor(root);
    const at = params.position ? toPlace(params.position as Position) : { line: 1, col: 1 };
    switch (method) {
      case "textDocument/definition": {
        const loc = service.definition(file, at);
        return loc ? { uri: this.uriOf(loc.file), range: this.wordRange(service, loc) } : null;
      }
      case "textDocument/hover": {
        const hover = service.hover(file, at);
        return hover ? { contents: { kind: "markdown", value: [hover.code && `\`\`\`sinth\n${hover.code}\n\`\`\``, hover.text].filter(Boolean).join("\n\n") } } : null;
      }
      case "textDocument/completion": return service.complete(file, at).map(s => ({
        label: s.name, kind: COMPLETION_KINDS[s.kind], detail: s.detail, documentation: s.doc ? { kind: "markdown", value: s.doc } : undefined, insertText: s.insert,
      }));
      default: return service.symbols(file).map(s => ({
        name: s.name, detail: s.detail, kind: SYMBOL_KINDS[s.kind], range: this.wordRange(service, s.loc), selectionRange: this.wordRange(service, s.loc),
      }));
    }
  }

  private initialize(params: Record<string, unknown>): object {
    const folders = (params.workspaceFolders as { uri: string }[] | null) ?? (params.rootUri ? [{ uri: params.rootUri as string }] : []);
    this.workspace = folders.filter(f => f.uri.startsWith("file:")).map(f => fileURLToPath(f.uri));
    return {
      serverInfo: { name: "sinth", version: this.version },
      capabilities: {
        textDocumentSync: { openClose: true, change: 2, save: true },
        documentFormattingProvider: true,
        definitionProvider: true,
        hoverProvider: true,
        documentSymbolProvider: true,
        completionProvider: { triggerCharacters: [".", "(", ","] },
      },
    };
  }

  private locate(doc: Document): Located {
    const opened = projectRootOf(doc.opened, this.workspace);
    const root = realRoot(opened);
    if (root !== opened) this.linked.set(root, opened);
    return { root, file: path.join(root, path.relative(opened, doc.opened)) };
  }

  private uriOf(file: string): string {
    const root = [...this.linked.keys()].find(r => file.startsWith(r + path.sep));
    return pathToFileURL(root ? path.join(this.linked.get(root)!, path.relative(root, file)) : file).href;
  }

  private serviceFor(root: string): LanguageService {
    let service = this.services.get(root);
    if (!service) {
      const { config } = loadConfig(root, "development");
      service = new LanguageService(new Project(root, config, true));
      this.services.set(root, service);
      for (const doc of this.documents.values()) {
        const place = this.locate(doc);
        if (place.root === root) service.project.setUnsaved(place.file, doc.text);
      }
    }
    return service;
  }

  private changed(uri: string, text: string): void {
    if (!uri.startsWith("file:")) return;
    const doc = this.documents.get(uri) ?? { opened: fileURLToPath(uri), text };
    doc.text = text;
    this.documents.set(uri, doc);
    this.guard(() => this.update(doc, text));
    clearTimeout(doc.timer);
    doc.timer = setTimeout(() => this.guard(() => this.checkAll()), CHECK_DELAY);
  }

  private edited(uri: string, changes: { text: string; range?: Range }[]): void {
    let text = this.documents.get(uri)?.text ?? "";
    for (const change of changes) {
      if (!change.range) {
        text = change.text;
        continue;
      }
      const { start, end } = change.range;
      const offset = (p: Position): number => {
        let at = 0;
        for (let line = 0; line < p.line; line++) {
          const next = text.indexOf("\n", at);
          if (next === -1) return text.length;
          at = next + 1;
        }
        return Math.min(at + p.character, text.length);
      };
      text = text.slice(0, offset(start)) + change.text + text.slice(offset(end));
    }
    this.changed(uri, text);
  }

  private closed(uri: string): void {
    const doc = this.documents.get(uri);
    if (!doc) return;
    clearTimeout(doc.timer);
    this.documents.delete(uri);
    this.write({ jsonrpc: "2.0", method: "textDocument/publishDiagnostics", params: { uri, diagnostics: [] } });
    this.update(doc, undefined);
  }

  private update(doc: Document, text: string | undefined): void {
    if (!fs.existsSync(doc.opened)) return;
    const { root, file } = this.locate(doc);
    this.serviceFor(root).update(file, text);
  }

  private filesChanged(changes: { uri: string }[]): void {
    if (changes.some(change => change.uri.endsWith("sinth.config.json"))) this.services.clear();
    for (const service of this.services.values()) {
      service.project.forgetBuildModules();
      service.project.invalidate();
    }
    this.checkAll();
  }

  private checkAll(): void {
    for (const [uri, doc] of this.documents) this.guard(() => this.check(uri, doc));
  }

  private check(uri: string, doc: Document): void {
    let found: Diagnostic[];
    const { root, file } = this.locate(doc);
    try {
      if (fs.existsSync(file)) found = this.serviceFor(root).diagnostics(file);
      else {
        format(doc.text, file);
        found = [];
      }
    } catch (err) {
      if (!(err instanceof SinthError)) throw err;
      found = [err.diagnostic];
    }
    this.write({ jsonrpc: "2.0", method: "textDocument/publishDiagnostics", params: { uri, diagnostics: found.map(d => this.diagnostic(d, doc.text, file)) } });
  }

  private diagnostic(d: Diagnostic, text: string, file: string): object {
    const own = d.loc && path.resolve(d.loc.file) === path.resolve(file);
    const start = own && d.loc ? toPosition(d.loc) : { line: 0, character: 0 };
    const line = text.split(/\r?\n/)[start.line] ?? "";
    const word = own && d.loc ? wordAt(text, d.loc) : undefined;
    const length = d.loc?.length ?? (word && word.from === d.loc?.col ? word.to - word.from : 1);
    const elsewhere = d.loc && !own ? `${path.basename(d.loc.file)}:${d.loc.line}: ` : "";
    const hint = d.hint ? `\n${d.hint}` : "";
    return {
      range: { start, end: { line: start.line, character: Math.min(start.character + length, Math.max(line.length, start.character + 1)) } },
      severity: SEVERITIES[d.severity], code: d.code, source: "sinth", message: `${elsewhere}${d.message}${hint}`,
      codeDescription: explain(d.code) ? { href: "https://sinth.yannosay.com/docs/reference/errors" } : undefined,
    };
  }

  private wordRange(service: LanguageService, loc: Loc): Range {
    const word = wordAt(service.project.sourceOf(loc.file), loc);
    const start = toPosition(loc);
    return { start, end: { line: start.line, character: start.character + (word ? word.to - word.from : 0) } };
  }

  private formatting(doc: Document, options: { tabSize?: number; insertSpaces?: boolean } | undefined): object[] {
    let text: string;
    try {
      text = format(doc.text, doc.opened, { indent: options?.insertSpaces === false ? "\t" : " ".repeat(options?.tabSize ?? 2) });
    } catch (err) {
      if (err instanceof SinthError) return [];
      throw err;
    }
    const lines = doc.text.split("\n");
    return text === doc.text ? [] : [{ range: { start: { line: 0, character: 0 }, end: { line: lines.length - 1, character: lines[lines.length - 1].length } }, newText: text }];
  }
}

class UnknownMethod extends Error {}

const HANDLED = new Set(["textDocument/formatting", "textDocument/definition", "textDocument/hover", "textDocument/completion", "textDocument/documentSymbol"]);

export function serveLanguage(version: string): Promise<number> {
  return new Promise(resolve => {
    const server = new LanguageServer(message => {
      const body = Buffer.from(JSON.stringify(message));
      process.stdout.write(`Content-Length: ${body.byteLength}\r\n\r\n`);
      process.stdout.write(body);
    }, version, code => process.exit(code));
    let pending = Buffer.alloc(0);
    process.stdin.on("data", (chunk: Buffer) => {
      pending = Buffer.concat([pending, chunk]);
      for (;;) {
        const split = pending.indexOf("\r\n\r\n");
        if (split === -1) return;
        const length = Number(/Content-Length: *(\d+)/i.exec(pending.toString("latin1", 0, split))?.[1]);
        if (!Number.isInteger(length)) {
          pending = pending.subarray(split + 4);
          continue;
        }
        if (pending.byteLength < split + 4 + length) return;
        const body = pending.toString("utf-8", split + 4, split + 4 + length);
        pending = pending.subarray(split + 4 + length);
        let message: Message;
        try {
          message = JSON.parse(body) as Message;
        } catch {
          continue;
        }
        server.receive(message);
      }
    });
    process.stdin.on("end", () => resolve(0));
  });
}
