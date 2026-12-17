import { Fragment, type ReactNode } from "react";

const SUP: Record<string, string> = { "0": "⁰", "1": "¹", "2": "²", "3": "³", "4": "⁴", "5": "⁵", "6": "⁶", "7": "⁷", "8": "⁸", "9": "⁹", "n": "ⁿ", "-": "⁻" };
// Turns leftover LaTeX-style maths into readable plain text.
function cleanMath(text: string): string {
  return text
    .replace(/\\\(|\\\)|\\\[|\\\]/g, "")
    .replace(/\$\$?([^$\n]+)\$\$?/g, "$1")
    .replace(/\\frac\{([^{}]+)\}\{([^{}]+)\}/g, "($1)/($2)")
    .replace(/\\sqrt\{([^{}]+)\}/g, "√($1)")
    .replace(/\\(times|cdot)/g, "×").replace(/\\div/g, "÷").replace(/\\pm/g, "±").replace(/\\pi/g, "π")
    .replace(/\\(leq?|le)\b/g, "≤").replace(/\\(geq?|ge)\b/g, "≥").replace(/\\neq?/g, "≠").replace(/\\approx/g, "≈")
    .replace(/\\(theta)/g, "θ").replace(/\\Delta/g, "Δ").replace(/\\infty/g, "∞").replace(/\\(left|right)/g, "")
    .replace(/\^\{?(-?\d+|n)\}?/g, (_m, p: string) => p.split("").map((c) => SUP[c] ?? c).join(""));
}

// Small, safe Markdown renderer for tutor replies (no HTML is ever injected).
function inline(text: string, keyBase: string): ReactNode[] {
  const out: ReactNode[] = [];
  const pattern = /(`[^`\n]+`|\*\*[^*\n]+\*\*|__[^_\n]+__|\*[^*\s][^*\n]*\*|_[^_\s][^_\n]*_)/g;
  let last = 0, match: RegExpExecArray | null, i = 0;
  while ((match = pattern.exec(text))) {
    if (match.index > last) out.push(text.slice(last, match.index));
    const token = match[0], key = `${keyBase}-${i++}`;
    if (token.startsWith("`")) out.push(<code key={key}>{token.slice(1, -1)}</code>);
    else if (token.startsWith("**") || token.startsWith("__")) out.push(<strong key={key}>{token.slice(2, -2)}</strong>);
    else out.push(<em key={key}>{token.slice(1, -1)}</em>);
    last = match.index + token.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

export function Markdown({ text }: { text: string }) {
  let inFence = false;
  const lines = String(text || "").replace(/\r\n/g, "\n").split("\n").map((l) => { if (/^```/.test(l)) { inFence = !inFence; return l; } return inFence ? l : cleanMath(l); });
  const blocks: ReactNode[] = [];
  let i = 0, n = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { i++; continue; }
    const fence = line.match(/^```(\w*)/);
    if (fence) {
      const code: string[] = []; i++;
      while (i < lines.length && !lines[i].startsWith("```")) code.push(lines[i++]);
      i++;
      blocks.push(<pre key={n++} className="md-code"><code>{code.join("\n")}</code></pre>);
      continue;
    }
    const heading = line.match(/^(#{1,4})\s+(.*)$/);
    if (heading) { blocks.push(<p key={n++} className="md-heading">{inline(heading[2], `h${n}`)}</p>); i++; continue; }
    if (/^\s*[-*•]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*[-*•]\s+/.test(lines[i])) items.push(lines[i++].replace(/^\s*[-*•]\s+/, ""));
      blocks.push(<ul key={n++}>{items.map((item, k) => <li key={k}>{inline(item, `u${n}-${k}`)}</li>)}</ul>);
      continue;
    }
    if (/^\s*\d+[.)]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*\d+[.)]\s+/.test(lines[i])) items.push(lines[i++].replace(/^\s*\d+[.)]\s+/, ""));
      blocks.push(<ol key={n++}>{items.map((item, k) => <li key={k}>{inline(item, `o${n}-${k}`)}</li>)}</ol>);
      continue;
    }
    const para: string[] = [];
    while (i < lines.length && lines[i].trim() && !/^```/.test(lines[i]) && !/^#{1,4}\s/.test(lines[i]) && !/^\s*([-*•]|\d+[.)])\s+/.test(lines[i])) para.push(lines[i++]);
    blocks.push(<p key={n++}>{para.map((p, k) => <Fragment key={k}>{k > 0 && <br />}{inline(p, `p${n}-${k}`)}</Fragment>)}</p>);
  }
  return <div className="md">{blocks}</div>;
}
