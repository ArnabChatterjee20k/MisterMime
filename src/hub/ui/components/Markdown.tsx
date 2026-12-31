import { Fragment, type ReactNode } from "react";

// The part of Markdown that agents use: code, lists, tables, quotes, headings, bold and links. It makes React
// elements, so nothing in a message can become HTML. Anything else stays as it was written.
export function Markdown({ text }: { text: string }) {
  return <div className="md">{blocks(text.split("\n"), 0)}</div>;
}

const FENCE = /^\s*(`{3,}|~{3,})([^`]*)$/;
// What can stand after an opening fence as the name of a language. Anything else there is code.
const LANGUAGE = /^[a-z][\w+#.-]*$/i;
const QUOTE = /^\s{0,3}> ?/;
const HEADING = /^#{1,6}\s+(.+)$/;
const ITEM = /^(\s*)([-*+]|\d{1,9}[.)])\s+(?=\S)/;
const TABLE_RULE = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;
// Lists and quotes inside each other, at most: a message can't nest without end.
const MAX_DEPTH = 5;

const startsTable = (lines: string[], at: number) =>
  lines[at]!.includes("|") && at + 1 < lines.length && lines[at + 1]!.includes("|") && TABLE_RULE.test(lines[at + 1]!);

function blocks(lines: string[], depth: number): ReactNode[] {
  const isItem = (line: string) => depth < MAX_DEPTH && ITEM.test(line);
  const isQuote = (line: string) => depth < MAX_DEPTH && QUOTE.test(line);
  const out: ReactNode[] = [];
  let at = 0;
  while (at < lines.length) {
    const line = lines[at]!;
    const key = at;
    const [, fence, rest = ""] = FENCE.exec(line) ?? [];

    if (!line.trim()) {
      at++;
    } else if (fence) {
      const closes = (other: string) => other.trim().startsWith(fence) && !other.trim().replaceAll(fence[0]!, "");
      const language = LANGUAGE.test(rest.trim()) ? rest.trim() : null;
      const code = language || !rest.trim() ? [] : [rest.trim()];
      for (at++; at < lines.length && !closes(lines[at]!); at++) code.push(lines[at]!);
      at++;
      out.push(
        <div key={key} className="md-code">
          {language && <span className="md-language">{language}</span>}
          {/* Focusable, so the keyboard can scroll it. */}
          {(code.length > 0 || !language) && (
            <pre tabIndex={0} role="group" aria-label="Code">
              <code>{code.join("\n")}</code>
            </pre>
          )}
        </div>,
      );
    } else if (HEADING.test(line)) {
      out.push(
        <p key={key} className="md-heading">
          {inline(HEADING.exec(line)![1]!)}
        </p>,
      );
      at++;
    } else if (isQuote(line)) {
      const quoted: string[] = [];
      for (; at < lines.length && isQuote(lines[at]!); at++) quoted.push(lines[at]!.replace(QUOTE, ""));
      out.push(<blockquote key={key}>{blocks(quoted, depth + 1)}</blockquote>);
    } else if (startsTable(lines, at)) {
      const head = cells(line);
      const rows: string[][] = [];
      for (at += 2; at < lines.length && lines[at]!.includes("|"); at++) rows.push(cells(lines[at]!));
      out.push(
        <div key={key} className="md-table" tabIndex={0} role="group" aria-label="Table">
          <table>
            <thead>
              <tr>{head.map((cell, index) => <th key={index}>{inline(cell)}</th>)}</tr>
            </thead>
            <tbody>
              {rows.map((row, index) => (
                <tr key={index}>{row.map((cell, column) => <td key={column}>{inline(cell)}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
    } else if (isItem(line)) {
      const [, indent, marker] = ITEM.exec(line)!;
      const numbered = /\d/.test(marker!);
      const items: ReactNode[] = [];
      while (at < lines.length) {
        const item = ITEM.exec(lines[at]!);
        if (!item || item[1]!.length !== indent!.length || /\d/.test(item[2]!) !== numbered) break;
        const own = [lines[at]!.slice(item[0].length)];
        // Deeper lines belong to this item, also after an empty line.
        const isDeeper = (index: number) => index < lines.length && /^\s*/.exec(lines[index]!)![0].length > indent!.length;
        for (at++; at < lines.length; at++) {
          if (lines[at]!.trim() ? !isDeeper(at) : !isDeeper(at + 1)) break;
          own.push(lines[at]!.slice(Math.min(item[0].length, lines[at]!.search(/\S|$/))));
        }
        items.push(
          <li key={at} value={numbered ? parseInt(item[2]!, 10) : undefined}>
            {blocks(own, depth + 1)}
          </li>,
        );
        // An empty line between two items doesn't end the list.
        if (at + 1 < lines.length && !lines[at]!.trim() && isItem(lines[at + 1]!)) at++;
      }
      out.push(
        numbered ? (
          <ol key={key}>{items}</ol>
        ) : (
          <ul key={key}>{items}</ul>
        ),
      );
    } else {
      const text = [line];
      for (at++; at < lines.length; at++) {
        const next = lines[at]!;
        if (!next.trim() || FENCE.test(next) || HEADING.test(next) || isQuote(next) || isItem(next) || startsTable(lines, at)) break;
        text.push(next);
      }
      out.push(<p key={key}>{inline(text.join("\n"))}</p>);
    }
  }
  return out;
}

const cells = (line: string) =>
  line
    .trim()
    .replace(/^\||(?<!\\)\|$/g, "")
    .split(/(?<!\\)\|/)
    .map((cell) => cell.trim().replaceAll("\\|", "|"));

// Double and single backticks, bold, a link with a label, a bare link. Only http and https links match.
const INLINE = /``(.+?)``|`([^`\n]+)`|\*\*([^*\n]+)\*\*|\[([^[\]\n]+)\]\((https?:\/\/[^\s()]+)\)|(https?:\/\/[^\s<>`]+)/gi;

// The same text without its marks, for where a message is one line of plain text. Only its beginning.
export function plainText(text: string) {
  const out: string[] = [];
  let quoted: string[] = [];
  const endQuote = () => {
    if (quoted.length) out.push(`“${quoted.join(" ")}”`);
    quoted = [];
  };
  for (const line of text.slice(0, 1000).split("\n")) {
    if (QUOTE.test(line)) {
      const words = line.replace(QUOTE, "").trim();
      if (words) quoted.push(unmarked(words));
      continue;
    }
    endQuote();
    if (!line.trim() || FENCE.test(line) || (line.includes("|") && TABLE_RULE.test(line))) continue;
    out.push(unmarked(line.replace(HEADING, "$1").replace(ITEM, "").trim()));
  }
  endQuote();
  return out.join(" ");
}

const unmarked = (text: string): string =>
  text.replace(INLINE, (whole, double, single, bold, label) => double ?? single ?? (bold && unmarked(bold)) ?? label ?? whole);

function inline(text: string): ReactNode[] {
  const out: ReactNode[] = [];
  let end = 0;
  for (const match of text.matchAll(INLINE)) {
    const [whole, double, single, bold, label, href, bare] = match;
    out.push(text.slice(end, match.index));
    end = match.index + whole.length;
    const code = double ?? single;
    if (code !== undefined) out.push(<code key={end}>{code}</code>);
    else if (bold !== undefined) out.push(<strong key={end}>{inline(bold)}</strong>);
    else if (href !== undefined) out.push(link(href, label!, end));
    else {
      // The full stop or bracket after a link isn't part of it. Neither is a link that was cut short.
      const url = bare!.replace(bare!.includes("(") ? /[.,;:!?'"*]+$/ : /[.,;:!?'"*)\]]+$/, "");
      out.push(url.endsWith("…") ? url : link(url, url, end), bare!.slice(url.length));
    }
  }
  out.push(text.slice(end));
  return out.map((part, index) => <Fragment key={index}>{part}</Fragment>);
}

const link = (href: string, label: string, key: number) => (
  <a key={key} href={href} title={href} target="_blank" rel="noopener noreferrer">
    {label}
  </a>
);
