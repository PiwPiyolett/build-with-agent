// Photo credits. Openverse photos come with licenses that ask for credit, so BWA writes it itself instead of hoping the
// AI remembers: one block, between marker comments, in the footer of every page that shows a credited photo, naming
// only the photos on that page. The AI is told to leave the block alone; whatever it writes, BWA puts it right again.
import type { PhotoCredit } from "../../shared/types.ts";

const START = "<!-- bwa:kredit-foto -->";
const END = "<!-- /bwa:kredit-foto -->";
/** The block, with the indent before it and the line break after it, so taking it out restores the page exactly. */
const BLOCK = /[ \t]*<!-- bwa:kredit-foto -->[\s\S]*?<!-- \/bwa:kredit-foto -->\n?/g;

const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Text from the internet, as a link only when the address is a plain web address. */
function link(label: string, url: string): string {
  const text = escapeHtml(label);
  return /^https?:\/\//i.test(url) ? `<a href="${escapeHtml(url)}" target="_blank" rel="noopener">${text}</a>` : text;
}

function render(credits: PhotoCredit[]): string {
  const items = credits.map((c) => `${link(`“${c.title}”`, c.sourceUrl)} oleh ${link(c.creator, c.creatorUrl)}, ${link(c.license, c.licenseUrl)}`);
  // Inline style: small and quiet whatever the site's own CSS says, and it takes the footer's text colour.
  return [START, `<p class="bwa-kredit-foto" style="margin:12px 0 0;font-size:12px;line-height:1.5;opacity:.8">Kredit foto: ${items.join("; ")}.</p>`, END].join("\n");
}

/**
 * The page with exactly the credit block it needs: the photos it shows (in its HTML or in `cssText`, the CSS it
 * links) and no others, inside its last <footer>, or before </body> when it has none. No credited photo, no block.
 * Running it again gives the same page.
 */
export function applyCredits(html: string, credits: PhotoCredit[], cssText = ""): string {
  const page = html.replace(BLOCK, "");
  const used = credits.filter((c) => page.includes(c.file) || cssText.includes(c.file));
  if (!used.length) return page;
  const block = `${render(used)}\n`;
  const lower = page.toLowerCase();
  const footerEnd = lower.lastIndexOf("</footer>");
  let at = footerEnd >= 0 ? footerEnd : lower.lastIndexOf("</body>");
  if (at < 0) return `${page}\n${block}`;
  // When only an indent stands before the closing tag on its line, the block goes before that indent, so the tag
  // keeps it and taking the block out later gives back the page exactly.
  const lineStart = page.lastIndexOf("\n", at - 1) + 1;
  if (/^[ \t]*$/.test(page.slice(lineStart, at))) at = lineStart;
  return page.slice(0, at) + block + page.slice(at);
}
