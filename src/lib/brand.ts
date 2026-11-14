// Everything that differs per edition (names, pictures, builders) is in editions.ts; the quotes are shared.
import type { EditionBrand } from "./editions";

// The chosen edition's brand, put in by vite.config.ts at build time. Only that edition's text ends up in the
// bundle, so the general edition carries no trace of the school. Code run outside Vite cannot import this file.
declare const __BWA_BRAND__: EditionBrand;

export const BRAND = __BWA_BRAND__;

/** One is picked at random each time the home page opens. */
export const QUOTES = [
  "Tulis dan wujudkan idemu!",
  "Satu kalimat cukup untuk memulai.",
  "Ide kecil hari ini, karya nyata esok hari.",
  "Belajar paling seru itu sambil membuat.",
  "Mulai dari yang sederhana, sisanya menyusul.",
];
