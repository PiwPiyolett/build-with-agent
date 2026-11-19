// Lucide icons as SVG markup, for a screen drawn outside the canvas (design_screenshot, and the website in D-7): the
// same icon set the canvas draws with lucide-react, rendered once to plain SVG.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { icons } from "lucide-react";

const cache = new Map<string, string>();

/** "shopping-cart" -> the SVG of Lucide's ShoppingCart (a plain square when the name is unknown), sized to its box. */
export function iconSvg(name: string): string {
  const hit = cache.get(name);
  if (hit) return hit;
  const pascal = name
    .split("-")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join("");
  const Icon = (icons as Record<string, (typeof icons)[keyof typeof icons]>)[pascal] ?? icons.Square;
  const svg = renderToStaticMarkup(createElement(Icon, { width: "100%", height: "100%", strokeWidth: 2 }));
  cache.set(name, svg);
  return svg;
}
