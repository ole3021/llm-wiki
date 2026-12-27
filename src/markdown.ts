import { posix } from "node:path";
import { marked } from "marked";

export function references(path: string, content: string) {
  const targets = new Set<string>();
  const sources = new Set<string>();
  marked.walkTokens(marked.lexer(content), token => {
    if (token.type !== "link" && token.type !== "image") return;
    const url = token.href.split(/[?#]/)[0];
    if (!url) return;
    let target: string;
    try { target = decodeURIComponent(url); }
    catch { targets.add(url); return; }
    if (!/^(?:\/|[a-z]+:)/i.test(target)) target = posix.join(posix.dirname(path), target);
    targets.add(target);
    // Images can have broken targets, but a text file embedded as an image
    // is not a citation a reader can follow.
    if (token.type === "link" && token.text.trim() && target.startsWith("raw/")) sources.add(target);
  });
  return { targets: [...targets], sources: [...sources] };
}

export const links = (path: string, content: string) => references(path, content).targets;
