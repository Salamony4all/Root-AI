/**
 * Mīzān Deterministic Lexer, Recursive-Descent AST Parser & Document IR Compiler
 *
 * Replaces heuristic code regexes with a real token-stream lexer and typed AST builder
 * for TypeScript/JavaScript, SQL DDL, and structured JSON/CSV/Markdown tables.
 * Emits:
 *   - Typed AST declarations (functions, classes, interfaces, imports, SQL tables)
 *   - Exact syntax/bracket & security AST diagnostics (SQL injection, eval, any-type, unclosed blocks)
 *   - Bilingual Mīzān Semantic Claims + Classical Arabic Root mappings (ب-ن-ي · ع-ل-ق · ح-ف-ظ)
 */

import { canonicalStringify, sha256Hex } from './proof';

export type LexTokenKind =
  | 'KEYWORD'
  | 'IDENT'
  | 'STRING'
  | 'TEMPLATE_INTERP'
  | 'NUMBER'
  | 'OPERATOR'
  | 'PUNCT';

export interface LexToken {
  kind: LexTokenKind;
  value: string;
  line: number;
  col: number;
}

export interface AstParam {
  name: string;
  typeAnnotation?: string;
}

export interface AstFunctionDecl {
  kind: 'FunctionDecl';
  name: string;
  isAsync: boolean;
  exported: boolean;
  params: AstParam[];
  returnType?: string;
  calls: string[];
  line: number;
}

export interface AstClassDecl {
  kind: 'ClassDecl';
  name: string;
  extendsName?: string;
  methods: string[];
  line: number;
}

export interface AstTypeDecl {
  kind: 'TypeDecl';
  name: string;
  extendsName?: string;
  fields: Array<{ name: string; typeAnnotation: string }>;
  line: number;
}

export interface AstImportDecl {
  kind: 'ImportDecl';
  source: string;
  specifiers: string[];
  line: number;
}

export interface AstSqlTableDecl {
  kind: 'SqlTableDecl';
  tableName: string;
  columns: Array<{
    name: string;
    sqlType: string;
    primaryKey: boolean;
    referencesTable?: string;
  }>;
  line: number;
}

export interface AstSyntaxDiagnostic {
  code: string;
  severity: 'HIGH' | 'MEDIUM';
  message: string;
  line: number;
}

export interface AstSemanticClaim {
  subject: string;
  relation: 'IMPORTS' | 'DEFINES' | 'EXTENDS' | 'CALLS' | 'REFERENCES' | 'CONTAINS';
  object: string;
  arabicRoot: string;
  arabicClause: string;
  englishSentence: string;
}

export interface ParsedCodeAstResult {
  language: 'typescript' | 'sql' | 'python' | 'structured_data';
  tokenCount: number;
  lineCount: number;
  imports: AstImportDecl[];
  types: AstTypeDecl[];
  classes: AstClassDecl[];
  functions: AstFunctionDecl[];
  sqlTables: AstSqlTableDecl[];
  diagnostics: AstSyntaxDiagnostic[];
  claims: AstSemanticClaim[];
  structuredRecords: Array<Record<string, string | number>>;
  proofHash: string;
}

const TS_KEYWORDS = new Set([
  'import', 'export', 'from', 'function', 'async', 'await', 'const', 'let', 'var',
  'interface', 'type', 'class', 'extends', 'implements', 'return', 'if', 'else',
  'for', 'while', 'try', 'catch', 'throw', 'new', 'def', 'create', 'table', 'select',
]);

export function tokenizeCodeSource(source: string): {
  tokens: LexToken[];
  diagnostics: AstSyntaxDiagnostic[];
} {
  const tokens: LexToken[] = [];
  const diagnostics: AstSyntaxDiagnostic[] = [];
  const bracketStack: Array<{ ch: string; line: number }> = [];

  let i = 0;
  let line = 1;
  let col = 1;
  const n = source.length;

  const advance = (count = 1) => {
    for (let k = 0; k < count && i < n; k++) {
      if (source[i] === '\n') {
        line++;
        col = 1;
      } else {
        col++;
      }
      i++;
    }
  };

  while (i < n) {
    const ch = source[i];
    if (/\s/.test(ch)) {
      advance(1);
      continue;
    }

    // Line comments // or # or --
    if (
      (ch === '/' && source[i + 1] === '/') ||
      (ch === '-' && source[i + 1] === '-') ||
      ch === '#'
    ) {
      while (i < n && source[i] !== '\n') advance(1);
      continue;
    }

    // Block comment /* ... */
    if (ch === '/' && source[i + 1] === '*') {
      const startLine = line;
      advance(2);
      while (i < n && !(source[i] === '*' && source[i + 1] === '/')) {
        advance(1);
      }
      if (i >= n) {
        diagnostics.push({
          code: 'AST_UNCLOSED_COMMENT',
          severity: 'HIGH',
          message: `Unclosed block comment starting on line ${startLine}.`,
          line: startLine,
        });
      } else {
        advance(2);
      }
      continue;
    }

    // Strings & Template Literals
    if (ch === '"' || ch === "'" || ch === '`') {
      const quote = ch;
      const startLine = line;
      const startCol = col;
      advance(1);
      let buf = '';
      let hasInterp = false;
      while (i < n && source[i] !== quote) {
        if (source[i] === '\\' && i + 1 < n) {
          buf += source[i] + source[i + 1];
          advance(2);
          continue;
        }
        if (quote === '`' && source[i] === '$' && source[i + 1] === '{') {
          hasInterp = true;
        }
        buf += source[i];
        advance(1);
      }
      if (i >= n) {
        diagnostics.push({
          code: 'AST_UNTERMINATED_STRING',
          severity: 'HIGH',
          message: `Unterminated ${quote === '`' ? 'template literal' : 'string'} starting at line ${startLine}.`,
          line: startLine,
        });
      } else {
        advance(1);
      }
      tokens.push({
        kind: hasInterp ? 'TEMPLATE_INTERP' : 'STRING',
        value: buf,
        line: startLine,
        col: startCol,
      });
      continue;
    }

    // Numbers
    if (/[0-9]/.test(ch)) {
      const startLine = line;
      const startCol = col;
      let num = '';
      while (i < n && /[0-9._xXa-fA-Fn]/.test(source[i])) {
        num += source[i];
        advance(1);
      }
      tokens.push({ kind: 'NUMBER', value: num, line: startLine, col: startCol });
      continue;
    }

    // Identifiers / Keywords
    if (/[A-Za-z_$\u0600-\u06FF]/.test(ch)) {
      const startLine = line;
      const startCol = col;
      let ident = '';
      while (i < n && /[A-Za-z0-9_$\u0600-\u06FF]/.test(source[i])) {
        ident += source[i];
        advance(1);
      }
      const low = ident.toLowerCase();
      tokens.push({
        kind: TS_KEYWORDS.has(low) ? 'KEYWORD' : 'IDENT',
        value: ident,
        line: startLine,
        col: startCol,
      });
      continue;
    }

    // Brackets
    if (ch === '{' || ch === '(' || ch === '[') {
      bracketStack.push({ ch, line });
      tokens.push({ kind: 'PUNCT', value: ch, line, col });
      advance(1);
      continue;
    }
    if (ch === '}' || ch === ')' || ch === ']') {
      const expectedOpen = ch === '}' ? '{' : ch === ')' ? '(' : '[';
      const top = bracketStack[bracketStack.length - 1];
      if (!top || top.ch !== expectedOpen) {
        diagnostics.push({
          code: 'AST_BRACKET_MISMATCH',
          severity: 'HIGH',
          message: `Unexpected closing "${ch}" on line ${line}${top ? ` (expected match for "${top.ch}" from line ${top.line})` : ''}.`,
          line,
        });
      } else {
        bracketStack.pop();
      }
      tokens.push({ kind: 'PUNCT', value: ch, line, col });
      advance(1);
      continue;
    }

    // Multi-char operators
    const two = source.slice(i, i + 2);
    const three = source.slice(i, i + 3);
    if (three === '===' || three === '!==') {
      tokens.push({ kind: 'OPERATOR', value: three, line, col });
      advance(3);
      continue;
    }
    if (['=>', '==', '!=', '<=', '>=', '&&', '||', '??', '->'].includes(two)) {
      tokens.push({ kind: 'OPERATOR', value: two, line, col });
      advance(2);
      continue;
    }

    if (';:,.' .includes(ch)) {
      tokens.push({ kind: 'PUNCT', value: ch, line, col });
    } else {
      tokens.push({ kind: 'OPERATOR', value: ch, line, col });
    }
    advance(1);
  }

  for (const unclosed of bracketStack) {
    diagnostics.push({
      code: 'AST_UNCLOSED_BLOCK',
      severity: 'HIGH',
      message: `Unclosed "${unclosed.ch}" opened on line ${unclosed.line}.`,
      line: unclosed.line,
    });
  }

  return { tokens, diagnostics };
}

function skipBalanced(tokens: LexToken[], startIdx: number, openCh: string, closeCh: string): number {
  let depth = 0;
  let k = startIdx;
  while (k < tokens.length) {
    if (tokens[k].value === openCh) depth++;
    else if (tokens[k].value === closeCh) {
      depth--;
      if (depth <= 0) return k;
    }
    k++;
  }
  return tokens.length - 1;
}

export function parseStructuredDocument(
  rawText: string
): Array<Record<string, string | number>> {
  const trimmed = rawText.trim();
  const records: Array<Record<string, string | number>> = [];

  // 1. JSON array or object
  if (
    (trimmed.startsWith('{') && trimmed.endsWith('}')) ||
    (trimmed.startsWith('[') && trimmed.endsWith(']'))
  ) {
    try {
      const parsed = JSON.parse(trimmed);
      const arr = Array.isArray(parsed) ? parsed : [parsed];
      for (const item of arr) {
        if (item && typeof item === 'object' && !Array.isArray(item)) {
          const rec: Record<string, string | number> = {};
          for (const [k, v] of Object.entries(item as Record<string, unknown>)) {
            if (typeof v === 'number' || typeof v === 'string') {
              rec[k] = v;
            } else if (typeof v === 'boolean') {
              rec[k] = String(v);
            }
          }
          if (Object.keys(rec).length > 0) records.push(rec);
        }
      }
      if (records.length > 0) return records;
    } catch {
      // Not valid JSON; continue
    }
  }

  // 2. Markdown table (| Header1 | Header2 |)
  const lines = trimmed.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const tableLines = lines.filter((l) => l.startsWith('|') && l.endsWith('|'));
  if (tableLines.length >= 2) {
    const splitRow = (row: string) =>
      row
        .slice(1, -1)
        .split('|')
        .map((c) => c.trim());
    const headers = splitRow(tableLines[0]);
    for (const row of tableLines.slice(1)) {
      if (/^[\s|:-]+$/.test(row)) continue;
      const cells = splitRow(row);
      const rec: Record<string, string | number> = {};
      headers.forEach((h, idx) => {
        const val = cells[idx] ?? '';
        const num = Number(val);
        rec[h || `col_${idx + 1}`] = val !== '' && !Number.isNaN(num) ? num : val;
      });
      if (Object.keys(rec).length > 0) records.push(rec);
    }
    if (records.length > 0) return records;
  }

  // 3. CSV (header line + >=1 data lines with matching comma count)
  if (lines.length >= 2 && lines[0].includes(',') && !/[{}]/.test(lines[0])) {
    const headers = lines[0].split(',').map((h) => h.trim()).filter(Boolean);
    if (headers.length >= 2) {
      for (const row of lines.slice(1)) {
        const cells = row.split(',').map((c) => c.trim());
        if (cells.length === headers.length) {
          const rec: Record<string, string | number> = {};
          headers.forEach((h, idx) => {
            const val = cells[idx];
            const num = Number(val);
            rec[h] = val !== '' && !Number.isNaN(num) ? num : val;
          });
          records.push(rec);
        }
      }
      if (records.length > 0) return records;
    }
  }

  return records;
}

export async function parseCodeAndStructuredIr(
  source: string,
  languageHint?: 'typescript' | 'sql' | 'python' | 'structured_data'
): Promise<ParsedCodeAstResult> {
  const structuredRecords = parseStructuredDocument(source);
  const { tokens, diagnostics: lexDiagnostics } = tokenizeCodeSource(source);
  const diagnostics: AstSyntaxDiagnostic[] = [...lexDiagnostics];

  const isSql =
    languageHint === 'sql' ||
    (/\bCREATE\s+TABLE\b/i.test(source) && !/\b(?:function|const|interface|import)\b/.test(source));
  const isPython =
    languageHint === 'python' ||
    (/^\s*def\s+[A-Za-z_]/m.test(source) && !/[{};]/.test(source));

  const language: ParsedCodeAstResult['language'] =
    structuredRecords.length > 0 && !/\b(?:function|class|interface|CREATE\s+TABLE)\b/i.test(source)
      ? 'structured_data'
      : isSql
        ? 'sql'
        : isPython
          ? 'python'
          : 'typescript';

  const imports: AstImportDecl[] = [];
  const types: AstTypeDecl[] = [];
  const classes: AstClassDecl[] = [];
  const functions: AstFunctionDecl[] = [];
  const sqlTables: AstSqlTableDecl[] = [];
  const claims: AstSemanticClaim[] = [];

  // Security / Quality AST checks over token stream
  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    const next = tokens[i + 1];

    // 1. Dynamic code execution (eval / Function)
    if (tok.kind === 'IDENT' && tok.value === 'eval' && next?.value === '(') {
      diagnostics.push({
        code: 'AST_UNSAFE_EVAL',
        severity: 'HIGH',
        message: `Unsafe eval() invocation at line ${tok.line}.`,
        line: tok.line,
      });
    }

    // 2. Template literal SQL injection / string concatenation inside SQL verbs
    if (
      tok.kind === 'TEMPLATE_INTERP' &&
      /\b(?:SELECT|INSERT|UPDATE|DELETE)\b/i.test(tok.value)
    ) {
      diagnostics.push({
        code: 'AST_SQL_INTERPOLATION',
        severity: 'HIGH',
        message: `Unparameterized SQL template interpolation detected at line ${tok.line}.`,
        line: tok.line,
      });
    }

    // 3. Import declaration
    if (tok.value === 'import') {
      const specifiers: string[] = [];
      let j = i + 1;
      while (j < tokens.length && tokens[j].value !== 'from' && tokens[j].value !== ';' && tokens[j].line === tok.line) {
        if (tokens[j].kind === 'IDENT' || tokens[j].kind === 'KEYWORD') {
          if (tokens[j].value !== 'type' && tokens[j].value !== 'as') {
            specifiers.push(tokens[j].value);
          }
        }
        j++;
      }
      if (tokens[j]?.value === 'from' && tokens[j + 1]?.kind === 'STRING') {
        const modSrc = tokens[j + 1].value;
        imports.push({ kind: 'ImportDecl', source: modSrc, specifiers, line: tok.line });
        claims.push({
          subject: 'module',
          relation: 'IMPORTS',
          object: modSrc,
          arabicRoot: 'ع-ل-ق',
          arabicClause: `الْوَحْدَةُ تَعْتَمِدُ عَلَى ${modSrc}`,
          englishSentence: `Module imports "${modSrc}" (${specifiers.join(', ') || 'side-effect'}).`,
        });
      }
    }

    // 4. Interface / Type declaration
    if (tok.value === 'interface' && next && (next.kind === 'IDENT' || next.kind === 'KEYWORD')) {
      const name = next.value;
      const fields: Array<{ name: string; typeAnnotation: string }> = [];
      let extendsName: string | undefined;
      let k = i + 2;
      if (tokens[k]?.value === 'extends' && tokens[k + 1]) {
        extendsName = tokens[k + 1].value;
        k += 2;
      }
      while (k < tokens.length && tokens[k].value !== '{') k++;
      if (tokens[k]?.value === '{') {
        const closeIdx = skipBalanced(tokens, k, '{', '}');
        for (let f = k + 1; f < closeIdx - 2; f++) {
          if (tokens[f].kind === 'IDENT' && tokens[f + 1]?.value === ':') {
            const typeTok = tokens[f + 2];
            const typeStr = typeTok?.value ?? 'unknown';
            fields.push({ name: tokens[f].value, typeAnnotation: typeStr });
            if (typeStr === 'any') {
              diagnostics.push({
                code: 'AST_EXPLICIT_ANY',
                severity: 'MEDIUM',
                message: `Field "${tokens[f].value}" on interface "${name}" uses untyped "any" at line ${typeTok.line}.`,
                line: typeTok.line,
              });
            }
          }
        }
      }
      types.push({ kind: 'TypeDecl', name, extendsName, fields, line: tok.line });
      claims.push({
        subject: name,
        relation: extendsName ? 'EXTENDS' : 'DEFINES',
        object: extendsName ?? `${fields.length} field(s)`,
        arabicRoot: 'ب-ن-ي',
        arabicClause: `يُعَرِّفُ النَّوْعُ ${name} بِنْيَتَهُ`,
        englishSentence: `Interface ${name}${extendsName ? ` extends ${extendsName}` : ''} defines ${fields.length} typed field(s).`,
      });
    }

    // 5. Class declaration
    if (tok.value === 'class' && next?.kind === 'IDENT') {
      const name = next.value;
      let extendsName: string | undefined;
      let k = i + 2;
      if (tokens[k]?.value === 'extends' && tokens[k + 1]) {
        extendsName = tokens[k + 1].value;
        k += 2;
      }
      const methods: string[] = [];
      while (k < tokens.length && tokens[k].value !== '{') k++;
      if (tokens[k]?.value === '{') {
        const closeIdx = skipBalanced(tokens, k, '{', '}');
        for (let m = k + 1; m < closeIdx - 1; m++) {
          if (tokens[m].kind === 'IDENT' && tokens[m + 1]?.value === '(') {
            if (!['if', 'for', 'while', 'catch', 'switch'].includes(tokens[m].value)) {
              methods.push(tokens[m].value);
            }
          }
        }
      }
      classes.push({ kind: 'ClassDecl', name, extendsName, methods, line: tok.line });
      claims.push({
        subject: name,
        relation: extendsName ? 'EXTENDS' : 'DEFINES',
        object: extendsName ?? `${methods.length} method(s)`,
        arabicRoot: 'ب-ن-ي',
        arabicClause: extendsName ? `${name} يَرِثُ مِن ${extendsName}` : `تُبْنَى الْفِئَةُ ${name}`,
        englishSentence: `Class ${name}${extendsName ? ` extends ${extendsName}` : ''} (${methods.length} method(s)).`,
      });
    }

    // 6. Function / def / arrow function declaration
    if (
      (tok.value === 'function' || tok.value === 'def') &&
      next &&
      (next.kind === 'IDENT' || next.kind === 'KEYWORD')
    ) {
      const isAsync = tokens[i - 1]?.value === 'async';
      const exported = tokens[i - 1]?.value === 'export' || tokens[i - 2]?.value === 'export';
      const name = next.value;
      const params: AstParam[] = [];
      let returnType: string | undefined;
      const calls: string[] = [];

      let k = i + 2;
      while (k < tokens.length && tokens[k].value !== '(') k++;
      if (tokens[k]?.value === '(') {
        const closeParen = skipBalanced(tokens, k, '(', ')');
        let p = k + 1;
        while (p < closeParen) {
          if (tokens[p].kind === 'IDENT') {
            const pName = tokens[p].value;
            let pType: string | undefined;
            if (tokens[p + 1]?.value === ':' && tokens[p + 2]) {
              let tIdx = p + 2;
              const typeParts: string[] = [];
              let depth = 0;
              while (tIdx < closeParen) {
                const v = tokens[tIdx].value;
                if (v === '<' || v === '(' || v === '[' || v === '{') depth++;
                else if (v === '>' || v === ')' || v === ']' || v === '}') depth = Math.max(0, depth - 1);
                else if (v === ',' && depth === 0) break;
                else if (v === '=' && depth === 0) break;
                if (v === 'any') {
                  diagnostics.push({
                    code: 'AST_EXPLICIT_ANY',
                    severity: 'MEDIUM',
                    message: `Parameter "${pName}" of ${name}() uses untyped "any" at line ${tokens[tIdx].line}.`,
                    line: tokens[tIdx].line,
                  });
                }
                typeParts.push(v);
                tIdx++;
              }
              pType = typeParts.join('');
              // Advance to comma or closeParen (skipping optional default initializer too)
              while (tIdx < closeParen && tokens[tIdx].value !== ',') tIdx++;
              params.push({ name: pName, typeAnnotation: pType });
              p = tIdx + 1;
              continue;
            }
            params.push({ name: pName, typeAnnotation: pType });
          }
          p++;
        }
        let after = closeParen + 1;
        if (tokens[after]?.value === ':') {
          returnType = tokens[after + 1]?.value;
          if (returnType === 'any') {
            diagnostics.push({
              code: 'AST_EXPLICIT_ANY',
              severity: 'MEDIUM',
              message: `Return type of ${name}() uses untyped "any" at line ${tokens[after + 1].line}.`,
              line: tokens[after + 1].line,
            });
          }
        }
        while (after < tokens.length && tokens[after].value !== '{') after++;
        if (tokens[after]?.value === '{') {
          const closeBody = skipBalanced(tokens, after, '{', '}');
          for (let b = after + 1; b < closeBody - 1; b++) {
            if (tokens[b].kind === 'IDENT' && tokens[b + 1]?.value === '(') {
              calls.push(tokens[b].value);
            }
          }
        }
      }

      functions.push({
        kind: 'FunctionDecl',
        name,
        isAsync,
        exported,
        params,
        returnType,
        calls: Array.from(new Set(calls)),
        line: tok.line,
      });
      claims.push({
        subject: name,
        relation: 'DEFINES',
        object: `${params.length} param(s)`,
        arabicRoot: 'ع-م-ل',
        arabicClause: `الدَّالَّةُ ${name} تَعْمَلُ بِـ ${params.length} مُدْخَلَاتٍ`,
        englishSentence: `Function ${name}(${params.map((p) => p.typeAnnotation ? `${p.name}: ${p.typeAnnotation}` : p.name).join(', ')})${returnType ? `: ${returnType}` : ''} defined.`,
      });
    }

    // 7. SQL CREATE TABLE parser
    if (
      tok.value.toUpperCase() === 'CREATE' &&
      next?.value.toUpperCase() === 'TABLE' &&
      tokens[i + 2]
    ) {
      const tableName = tokens[i + 2].value;
      const columns: AstSqlTableDecl['columns'] = [];
      let k = i + 3;
      while (k < tokens.length && tokens[k].value !== '(') k++;
      if (tokens[k]?.value === '(') {
        const closeIdx = skipBalanced(tokens, k, '(', ')');
        let c = k + 1;
        while (c < closeIdx) {
          if (tokens[c].kind === 'IDENT' || tokens[c].kind === 'KEYWORD') {
            const colName = tokens[c].value;
            if (!/^(?:PRIMARY|FOREIGN|UNIQUE|CONSTRAINT|CHECK)$/i.test(colName) && tokens[c + 1]) {
              const sqlType = tokens[c + 1].value;
              let primaryKey = false;
              let referencesTable: string | undefined;
              let scan = c + 2;
              while (scan < closeIdx && tokens[scan].value !== ',') {
                if (tokens[scan].value.toUpperCase() === 'PRIMARY') primaryKey = true;
                if (tokens[scan].value.toUpperCase() === 'REFERENCES' && tokens[scan + 1]) {
                  referencesTable = tokens[scan + 1].value;
                }
                scan++;
              }
              columns.push({ name: colName, sqlType, primaryKey, referencesTable });
              if (referencesTable) {
                claims.push({
                  subject: tableName,
                  relation: 'REFERENCES',
                  object: referencesTable,
                  arabicRoot: 'ع-ل-ق',
                  arabicClause: `جَدْوَلُ ${tableName} يَرْتَبِطُ بِجَدْوَلِ ${referencesTable}`,
                  englishSentence: `SQL table ${tableName}.${colName} references ${referencesTable}.`,
                });
              }
              c = scan;
            }
          }
          c++;
        }
      }
      sqlTables.push({ kind: 'SqlTableDecl', tableName, columns, line: tok.line });
      claims.push({
        subject: tableName,
        relation: 'DEFINES',
        object: `${columns.length} column(s)`,
        arabicRoot: 'ب-ن-ي',
        arabicClause: `جَدْوَلُ ${tableName} يَحْوِي ${columns.length} أَعْمِدَةٍ`,
        englishSentence: `SQL table ${tableName} defines ${columns.length} column(s).`,
      });
    }
  }

  for (let rIdx = 0; rIdx < structuredRecords.length; rIdx++) {
    const rec = structuredRecords[rIdx];
    const keys = Object.keys(rec);
    claims.push({
      subject: `record_${rIdx + 1}`,
      relation: 'CONTAINS',
      object: keys.map((k) => `${k}=${rec[k]}`).join(', '),
      arabicRoot: 'ح-ف-ظ',
      arabicClause: `السِّجِلُّ ${rIdx + 1} يَحْفَظُ ${keys.length} حُقُولٍ`,
      englishSentence: `Structured record #${rIdx + 1}: ${keys.map((k) => `${k}=${rec[k]}`).join(', ')}.`,
    });
  }

  const lineCount = source ? source.split(/\r?\n/).length : 0;
  const proofHash = await sha256Hex(
    canonicalStringify({
      language,
      tokenCount: tokens.length,
      functions: functions.map((f) => f.name),
      classes: classes.map((c) => c.name),
      types: types.map((t) => t.name),
      sqlTables: sqlTables.map((t) => t.tableName),
      diagnostics: diagnostics.map((d) => `${d.code}@${d.line}`),
      structuredRecords: structuredRecords.length,
    })
  );

  return {
    language,
    tokenCount: tokens.length,
    lineCount,
    imports,
    types,
    classes,
    functions,
    sqlTables,
    diagnostics,
    claims,
    structuredRecords,
    proofHash,
  };
}

export function parseAstCommandRequest(rawInput: string): { code: string; languageHint?: 'typescript' | 'sql' | 'python' } | null {
  const trimmed = rawInput.trim();
  const slashMatch = trimmed.match(/^\/(?:parse-ast|ast|parse-ir)(?:\s+(ts|typescript|sql|py|python))?\s+([\s\S]+)$/i);
  if (slashMatch) {
    const rawHint = slashMatch[1]?.toLowerCase();
    const languageHint =
      rawHint === 'sql'
        ? 'sql'
        : rawHint === 'py' || rawHint === 'python'
          ? 'python'
          : rawHint === 'ts' || rawHint === 'typescript'
            ? 'typescript'
            : undefined;
    return { code: slashMatch[2].trim(), languageHint };
  }
  const natMatch = trimmed.match(/^(?:parse\s+(?:this\s+)?(?:code|ast|table|json|csv)\s*(?:to\s+ir)?\s*[:\-]\s*)([\s\S]+)$/i);
  if (natMatch) {
    return { code: natMatch[1].trim() };
  }
  return null;
}
