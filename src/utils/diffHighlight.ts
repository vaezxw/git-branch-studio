export type DiffCodeLang =
  | "ts"
  | "rust"
  | "python"
  | "go"
  | "c_like"
  | "css"
  | "markup"
  | "json"
  | "yaml"
  | "toml"
  | "shell"
  | "sql"
  | "plain";

export type TokenKind =
  | "plain"
  | "keyword"
  | "string"
  | "comment"
  | "number"
  | "type"
  | "attr";

export interface CodeToken {
  text: string;
  kind: TokenKind;
}

export interface UnifiedDiffRow {
  kind: "meta" | "hunk" | "add" | "del" | "context";
  text: string;
  codeText: string;
  oldLine: number | null;
  newLine: number | null;
  hunkPatch?: string;
}

export interface SplitDiffCell {
  lineNum: number | null;
  text: string;
  change: "context" | "del" | "add" | "empty";
}

export type SplitDiffRow =
  | { kind: "meta"; text: string }
  | { kind: "hunk"; text: string; hunkPatch?: string }
  | { kind: "pair"; left: SplitDiffCell; right: SplitDiffCell };

export interface ParsedDiff {
  unified: UnifiedDiffRow[];
  split: SplitDiffRow[];
  isSyntheticNewFile: boolean;
}

export function detectCodeLang(filePath: string): DiffCodeLang {
  const lower = filePath.toLowerCase();
  const base = lower.split(/[/\\]/).pop() ?? "";
  const ext = base.includes(".") ? base.slice(base.lastIndexOf(".") + 1) : "";

  if (["ts", "tsx", "js", "jsx", "mjs", "cjs", "mts"].includes(ext)) return "ts";
  if (ext === "rs") return "rust";
  if (ext === "py") return "python";
  if (ext === "go") return "go";
  if (["java", "kt", "kts", "cs", "c", "cpp", "cc", "h", "hpp", "swift"].includes(ext)) {
    return "c_like";
  }
  if (["css", "scss", "less"].includes(ext)) return "css";
  if (["html", "htm", "xml", "svg", "vue", "svelte"].includes(ext)) return "markup";
  if (["json", "jsonc"].includes(ext)) return "json";
  if (["yml", "yaml"].includes(ext)) return "yaml";
  if (ext === "toml") return "toml";
  if (["sh", "bash", "zsh", "ps1", "bat", "cmd"].includes(ext)) return "shell";
  if (ext === "sql") return "sql";
  return "plain";
}

export function parseUnifiedDiff(diffText: string): ParsedDiff {
  const lines = diffText ? diffText.split("\n") : [];
  const unified: UnifiedDiffRow[] = [];
  const split: SplitDiffRow[] = [];

  let oldLine = 0;
  let newLine = 0;
  let delBuf: Array<{ lineNum: number; text: string }> = [];
  let addBuf: Array<{ lineNum: number; text: string }> = [];

  const fileHeaderLines: string[] = [];
  let hasDiffGitHeader = false;
  let hasDevNullMinus = false;
  let currentHunkUnifiedIdx: number | null = null;
  let currentHunkSplitIdx: number | null = null;
  let currentHunkLines: string[] = [];

  const finalizeCurrentHunk = () => {
    if (
      currentHunkUnifiedIdx !== null &&
      currentHunkLines.length > 0 &&
      fileHeaderLines.some((l) => l.startsWith("--- ")) &&
      fileHeaderLines.some((l) => l.startsWith("+++ "))
    ) {
      const patch = [...fileHeaderLines, ...currentHunkLines].join("\n") + "\n";
      unified[currentHunkUnifiedIdx].hunkPatch = patch;
      if (currentHunkSplitIdx !== null) {
        const sRow = split[currentHunkSplitIdx];
        if (sRow && sRow.kind === "hunk") {
          sRow.hunkPatch = patch;
        }
      }
    }
    currentHunkUnifiedIdx = null;
    currentHunkSplitIdx = null;
    currentHunkLines = [];
  };

  const flushBuffers = () => {
    const count = Math.max(delBuf.length, addBuf.length);
    for (let i = 0; i < count; i++) {
      const d = delBuf[i];
      const a = addBuf[i];
      split.push({
        kind: "pair",
        left: d
          ? { lineNum: d.lineNum, text: d.text, change: "del" }
          : { lineNum: null, text: "", change: "empty" },
        right: a
          ? { lineNum: a.lineNum, text: a.text, change: "add" }
          : { lineNum: null, text: "", change: "empty" },
      });
    }
    delBuf = [];
    addBuf = [];
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    // 跳过末尾因尾随换行产生的空行
    if (i === lines.length - 1 && line === "") {
      continue;
    }

    const isMeta =
      line.startsWith("diff --git") ||
      line.startsWith("index ") ||
      line.startsWith("--- ") ||
      line.startsWith("+++ ") ||
      line.startsWith("new file mode") ||
      line.startsWith("deleted file mode") ||
      line.startsWith("rename from") ||
      line.startsWith("rename to") ||
      line.startsWith("similarity index");

    if (isMeta) {
      flushBuffers();
      finalizeCurrentHunk();
      if (line.startsWith("diff --git")) {
        hasDiffGitHeader = true;
        fileHeaderLines.length = 0;
      }
      if (line.startsWith("--- /dev/null")) {
        hasDevNullMinus = true;
      }
      fileHeaderLines.push(line);
      unified.push({
        kind: "meta",
        text: line,
        codeText: line,
        oldLine: null,
        newLine: null,
      });
      split.push({ kind: "meta", text: line });
      continue;
    }

    if (line.startsWith("@@")) {
      flushBuffers();
      finalizeCurrentHunk();
      const match = line.match(/^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/);
      if (match) {
        oldLine = Number(match[1]);
        newLine = Number(match[2]);
      }
      currentHunkUnifiedIdx = unified.length;
      currentHunkSplitIdx = split.length;
      currentHunkLines = [line];
      unified.push({
        kind: "hunk",
        text: line,
        codeText: line,
        oldLine: null,
        newLine: null,
      });
      split.push({ kind: "hunk", text: line });
      continue;
    }

    if (line.startsWith("\\ No newline at end of file")) {
      flushBuffers();
      if (currentHunkUnifiedIdx !== null) {
        currentHunkLines.push(line);
      }
      unified.push({
        kind: "meta",
        text: line,
        codeText: line,
        oldLine: null,
        newLine: null,
      });
      split.push({ kind: "meta", text: line });
      continue;
    }

    if (currentHunkUnifiedIdx !== null) {
      currentHunkLines.push(line);
    }

    if (line.startsWith("-")) {
      const code = line.slice(1);
      const ln = oldLine++;
      unified.push({
        kind: "del",
        text: line,
        codeText: code,
        oldLine: ln,
        newLine: null,
      });
      delBuf.push({ lineNum: ln, text: code });
      continue;
    }

    if (line.startsWith("+")) {
      const code = line.slice(1);
      const ln = newLine++;
      unified.push({
        kind: "add",
        text: line,
        codeText: code,
        oldLine: null,
        newLine: ln,
      });
      addBuf.push({ lineNum: ln, text: code });
      continue;
    }

    flushBuffers();
    const code = line.startsWith(" ") ? line.slice(1) : line;
    const oLn = oldLine > 0 ? oldLine++ : null;
    const nLn = newLine > 0 ? newLine++ : null;
    unified.push({
      kind: "context",
      text: line,
      codeText: code,
      oldLine: oLn,
      newLine: nLn,
    });
    split.push({
      kind: "pair",
      left: { lineNum: oLn, text: code, change: "context" },
      right: { lineNum: nLn, text: code, change: "context" },
    });
  }

  flushBuffers();
  finalizeCurrentHunk();
  const isSyntheticNewFile = hasDevNullMinus && !hasDiffGitHeader;
  return { unified, split, isSyntheticNewFile };
}

const KEYWORDS_BY_LANG: Record<DiffCodeLang, Set<string>> = {
  ts: new Set([
    "import", "from", "export", "default", "const", "let", "var", "function",
    "async", "await", "return", "if", "else", "for", "while", "switch", "case",
    "break", "continue", "try", "catch", "finally", "throw", "new", "class",
    "extends", "implements", "interface", "type", "enum", "true", "false",
    "null", "undefined", "void", "typeof", "keyof", "as", "in", "of",
  ]),
  rust: new Set([
    "use", "mod", "pub", "crate", "super", "self", "Self", "fn", "let", "mut",
    "const", "static", "struct", "enum", "trait", "impl", "for", "in", "while",
    "loop", "if", "else", "match", "return", "async", "await", "move", "ref",
    "where", "type", "as", "true", "false", "Some", "None", "Ok", "Err",
  ]),
  python: new Set([
    "import", "from", "as", "def", "class", "return", "if", "elif", "else",
    "for", "while", "break", "continue", "pass", "try", "except", "finally",
    "raise", "with", "yield", "async", "await", "lambda", "and", "or", "not",
    "in", "is", "True", "False", "None",
  ]),
  go: new Set([
    "package", "import", "func", "var", "const", "type", "struct", "interface",
    "map", "chan", "go", "defer", "return", "if", "else", "for", "range",
    "switch", "case", "default", "select", "break", "continue", "true", "false", "nil",
  ]),
  c_like: new Set([
    "import", "package", "using", "namespace", "public", "private", "protected",
    "static", "final", "const", "class", "interface", "struct", "enum", "void",
    "return", "if", "else", "for", "while", "switch", "case", "break", "continue",
    "try", "catch", "throw", "new", "true", "false", "null", "var", "val", "fun",
  ]),
  css: new Set([
    "important", "from", "to", "and", "or", "not", "only", "screen",
  ]),
  markup: new Set([]),
  json: new Set(["true", "false", "null"]),
  yaml: new Set(["true", "false", "null", "yes", "no"]),
  toml: new Set(["true", "false"]),
  shell: new Set([
    "if", "then", "else", "elif", "fi", "for", "in", "do", "done", "while",
    "case", "esac", "function", "return", "exit", "export", "local", "echo",
    "true", "false",
  ]),
  sql: new Set([
    "SELECT", "FROM", "WHERE", "INSERT", "INTO", "VALUES", "UPDATE", "SET",
    "DELETE", "CREATE", "ALTER", "DROP", "TABLE", "INDEX", "JOIN", "LEFT",
    "RIGHT", "INNER", "ON", "AS", "AND", "OR", "NOT", "NULL", "ORDER", "BY",
    "GROUP", "HAVING", "LIMIT", "DISTINCT", "select", "from", "where", "insert",
    "into", "values", "update", "set", "delete", "create", "table", "join",
    "on", "as", "and", "or", "not", "null", "order", "by", "group", "limit",
  ]),
  plain: new Set([]),
};

function pushToken(out: CodeToken[], text: string, kind: TokenKind) {
  if (!text) return;
  const last = out[out.length - 1];
  if (last && last.kind === kind) {
    last.text += text;
  } else {
    out.push({ text, kind });
  }
}

export function tokenizeCodeLine(line: string, lang: DiffCodeLang): CodeToken[] {
  if (!line || lang === "plain" || line.length > 600) {
    return [{ text: line, kind: "plain" }];
  }

  const keywords = KEYWORDS_BY_LANG[lang];
  const tokens: CodeToken[] = [];
  const len = line.length;
  let i = 0;

  const isIdentStart = (ch: string) => /[A-Za-z_$@]/.test(ch);
  const isIdentChar = (ch: string) => /[A-Za-z0-9_$-]/.test(ch);
  const isWordChar = (ch: string) => /[A-Za-z0-9_$]/.test(ch);

  while (i < len) {
    const ch = line[i];
    const next = line[i + 1] ?? "";

    // 单行注释
    if (
      ((lang === "ts" || lang === "rust" || lang === "go" || lang === "c_like" || lang === "json") &&
        ch === "/" &&
        next === "/") ||
      ((lang === "python" || lang === "yaml" || lang === "toml" || lang === "shell") &&
        ch === "#" &&
        (i === 0 || /\s/.test(line[i - 1]))) ||
      (lang === "sql" && ch === "-" && next === "-")
    ) {
      pushToken(tokens, line.slice(i), "comment");
      break;
    }

    // 块注释片段 /* ... */ 或 <!-- ... -->
    if (ch === "/" && next === "*" && (lang === "ts" || lang === "rust" || lang === "go" || lang === "c_like" || lang === "css")) {
      const end = line.indexOf("*/", i + 2);
      if (end >= 0) {
        pushToken(tokens, line.slice(i, end + 2), "comment");
        i = end + 2;
        continue;
      }
      pushToken(tokens, line.slice(i), "comment");
      break;
    }

    if (lang === "markup" && line.startsWith("<!--", i)) {
      const end = line.indexOf("-->", i + 4);
      if (end >= 0) {
        pushToken(tokens, line.slice(i, end + 3), "comment");
        i = end + 3;
        continue;
      }
      pushToken(tokens, line.slice(i), "comment");
      break;
    }

    // 字符串字面量
    if (ch === '"' || ch === "'" || (ch === "`" && lang === "ts")) {
      let j = i + 1;
      while (j < len) {
        if (line[j] === "\\" && j + 1 < len) {
          j += 2;
          continue;
        }
        if (line[j] === ch) {
          j++;
          break;
        }
        j++;
      }
      const literal = line.slice(i, j);
      // JSON key 识别
      if (lang === "json" && ch === '"') {
        const rest = line.slice(j).trimStart();
        pushToken(tokens, literal, rest.startsWith(":") ? "attr" : "string");
      } else {
        pushToken(tokens, literal, "string");
      }
      i = j;
      continue;
    }

    // HTML / JSX 标签名高亮
    if ((lang === "markup" || lang === "ts") && ch === "<" && /[A-Za-z/]/.test(next)) {
      let j = i + 1;
      if (line[j] === "/") j++;
      const nameStart = j;
      while (j < len && /[A-Za-z0-9_.-]/.test(line[j])) {
        j++;
      }
      if (j > nameStart) {
        pushToken(tokens, line.slice(i, nameStart), "plain");
        pushToken(tokens, line.slice(nameStart, j), "keyword");
        i = j;
        continue;
      }
    }

    // 数字字面量
    if (/[0-9]/.test(ch) && (i === 0 || !isWordChar(line[i - 1]))) {
      let j = i + 1;
      while (j < len && /[0-9a-fA-FxXoObB._]/.test(line[j])) {
        j++;
      }
      pushToken(tokens, line.slice(i, j), "number");
      i = j;
      continue;
    }

    // 标识符 / 关键字 / 类型 / CSS 属性
    if (isIdentStart(ch)) {
      let j = i + 1;
      const allowHyphen = lang === "css" || lang === "markup";
      while (j < len && (allowHyphen ? isIdentChar(line[j]) : isWordChar(line[j]))) {
        j++;
      }
      const word = line.slice(i, j);
      if (ch === "@" && (lang === "css" || lang === "c_like" || lang === "python")) {
        pushToken(tokens, word, "keyword");
      } else if (keywords.has(word)) {
        pushToken(tokens, word, "keyword");
      } else if (
        lang === "yaml" &&
        line.slice(j).startsWith(":")
      ) {
        pushToken(tokens, word, "attr");
      } else if (/^[A-Z][A-Za-z0-9_]*$/.test(word) && lang !== "sql") {
        pushToken(tokens, word, "type");
      } else {
        pushToken(tokens, word, "plain");
      }
      i = j;
      continue;
    }

    pushToken(tokens, ch, "plain");
    i++;
  }

  return tokens;
}
