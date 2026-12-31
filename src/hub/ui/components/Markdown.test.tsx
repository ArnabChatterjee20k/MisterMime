import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { Markdown, plainText } from "./Markdown";

const html = (text: string) => renderToStaticMarkup(<Markdown text={text} />);
const count = (words: string[]) => words.reduce((counts, word) => counts.set(word, (counts.get(word) ?? 0) + 1), new Map<string, number>());

test("shows what stands beside an opening fence", () => {
  expect(html("```git status\n```")).toContain("<code>git status</code>");
  expect(html("``` some words\nmore\n```")).toContain("<code>some words\nmore</code>");
  expect(html("```ts\nlet a;\n```")).toMatch(/>ts<\/span>.*<code>let a;<\/code>/);
  expect(html("```status")).toContain("status");
});

test("keeps the numbers of a list as written", () => {
  expect(html("3. a\n7. b")).toMatch(/<li value="3">.*<li value="7">/);
});

test("gives a message as one line of plain words", () => {
  expect(plainText("## Done\n\nIt went from **4.1 s to `1.9 s`**.\n- see [the trace](https://example.com/t)")).toBe("Done It went from 4.1 s to 1.9 s. see the trace");
  expect(plainText("> May I\n> use red?\n\nApproved.")).toBe("“May I use red?” Approved.");
  expect(plainText("```ts\nlet a;\n```")).toBe("let a;");
  expect(plainText("2 * 3 * 4 and snake_case_name")).toBe("2 * 3 * 4 and snake_case_name");
});

// Every word in a generated message is unique, so one that goes missing, or shows twice, is noticed.
test("never loses or repeats a word of a message", () => {
  let seed = 23;
  const random = (below: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor((seed / 2 ** 32) * below);
  };
  const GLUE = [
    " ", " ", " ", "\n", "\n", "\n\n", "\n  ", "\n    ", "```", "\n```", "\n``` ", "\n```\n", "~~~", "\n~~~", "\n````", "`", "``", "**", "*", "_", "# ", "\n## ",
    "\n> ", "\n>> ", "\n- ", "\n  - ", "\n* ", "\n1. ", "\n   2) ", "|", " | ", "\n|", "|\n", "\n|---|---|\n", "\n---\n", "\\|", "\\", "[", "](", ")", "](https://example.com/", "https://example.com/",
    "](javascript:", "<", ">", "</p>", "&amp;", "…", ".", "\t", "\r\n",
  ];
  for (let run = 0; run < 4000; run++) {
    const words: string[] = [];
    let text = "";
    for (let part = 0; part < 4 + random(16); part++) {
      const word = `w${run}x${part}w`;
      for (let glue = random(4); glue >= 0; glue--) text += GLUE[random(GLUE.length)];
      words.push(word);
      text += word;
    }
    const markup = html(text);
    // A link's address counts as shown when it is where the link goes. `title` only repeats it.
    const labelled = markup.replace(/ title="[^"]*"/g, "").replace(/<a href="([^"]*)"[^>]*>(.*?)<\/a>/g, (_, href, label) => (label === href ? label : `${href} ${label}`));
    const seen = count(labelled.replace(/<[^>]*>/g, " ").match(/w\d+x\d+w/g) ?? []);
    const wrong = words.filter((word) => seen.get(word) !== 1);
    if (wrong.length) throw new Error(`Lost or repeated ${wrong.join(", ")} in ${JSON.stringify(text)}\n${markup}`);
  }
});
