// The preview server: a second, tiny HTTP server that shows each project's website at its own address,
// http://p-<id>.localhost:<port>/, so links like /css/gaya.css work as on a real domain and projects never share
// storage. It has no /api, only reads, and every file goes through the checks in files.ts.
// Chromium and Firefox send *.localhost to this computer by themselves; nothing has to be set up in Windows.
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import type { AddressInfo } from "node:net";
import { getProject, ROOT_DIR } from "../store.ts";
import { HttpError } from "../util.ts";
import { kindOf, readBytes, readFile } from "./files.ts";
import { annotate } from "./markup.ts";

const HOST_PATTERN = /^p-([a-f0-9]+)\.localhost(?::\d+)?$/i;

const CONTENT_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".txt": "text/plain; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
};

let running: { port: number; close: () => Promise<void> } | null = null;

/** Project ids are p_<hex>; an underscore is not allowed in a host name, so the address uses p-<hex>. */
export function previewUrl(id: string): string | null {
  return running ? `http://${id.replace(/^p_/, "p-")}.localhost:${running.port}/` : null;
}

/**
 * The picker script lives in src/website/picker.js. The desktop build copies it next to its server bundle
 * (dist-electron/website/picker.js), so both places are tried. It is read on each request, so edits show at once.
 */
function pickerSource(): string | null {
  for (const file of [path.join(import.meta.dirname, "website", "picker.js"), path.join(ROOT_DIR, "src", "website", "picker.js")]) {
    try {
      return fs.readFileSync(file, "utf8");
    } catch {
      /* try the next place */
    }
  }
  return null;
}

const escapeAttr = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
const pickerTag = (rel: string) => `<script src="/__bwa/picker.js" data-bwa-file="${escapeAttr(rel)}" defer></script>\n`;

// ---------- reloading: one folder watcher per project, shared by its open previews ----------

const listeners = new Map<string, { watcher: fs.FSWatcher; clients: Set<http.ServerResponse>; timer?: NodeJS.Timeout }>();

function listen(id: string, folder: string, res: http.ServerResponse): boolean {
  let entry = listeners.get(id);
  if (!entry) {
    const clients = new Set<http.ServerResponse>();
    let watcher: fs.FSWatcher;
    try {
      // The folder is watched under its long name. Given a Windows 8.3 short name (C:\Users\HPVICT~1\…), libuv
      // compares it with the long names in the change events, fails an assertion and ends the whole process, which
      // in the desktop app is BWA itself. realpath turns the short name into the long one.
      // Saving one file can fire several events, so they are gathered into one reload.
      watcher = fs.watch(fs.realpathSync.native(folder), { recursive: true }, () => {
        const current = listeners.get(id);
        if (!current) return;
        clearTimeout(current.timer);
        current.timer = setTimeout(() => {
          for (const client of current.clients) client.write("event: reload\ndata: {}\n\n");
        }, 120);
      });
    } catch {
      return false;
    }
    watcher.on("error", () => stopListening(id));
    entry = { watcher, clients };
    listeners.set(id, entry);
  }
  const current = entry;
  current.clients.add(res);
  res.on("close", () => {
    current.clients.delete(res);
    if (!current.clients.size) stopListening(id);
  });
  return true;
}

function stopListening(id: string) {
  const entry = listeners.get(id);
  if (!entry) return;
  clearTimeout(entry.timer);
  entry.watcher.close();
  for (const client of entry.clients) client.end();
  listeners.delete(id);
}

// ---------- requests ----------

function send(res: http.ServerResponse, status: number, body: string | Buffer, type = "text/plain; charset=utf-8") {
  res.writeHead(status, { "Content-Type": type, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
  res.end(body);
}

function handle(req: http.IncomingMessage, res: http.ServerResponse) {
  // Only p-<id>.localhost: a page elsewhere that points its own name at 127.0.0.1 (DNS rebinding) gets nothing.
  const match = HOST_PATTERN.exec(req.headers.host ?? "");
  if (!match) return send(res, 403, "Alamat ini bukan alamat pratinjau BWA.");
  if (req.method !== "GET" && req.method !== "HEAD") return send(res, 405, "Pratinjau hanya bisa dibaca.");

  const id = `p_${match[1].toLowerCase()}`;
  let folder: string;
  try {
    const website = getProject(id).website;
    if (!website) throw new HttpError(404, "Proyek ini belum punya website.");
    folder = website.folder;
  } catch (err) {
    return send(res, (err as HttpError).status ?? 404, (err as Error).message);
  }

  let pathname: string;
  try {
    pathname = decodeURIComponent(new URL(req.url ?? "/", "http://pratinjau").pathname);
  } catch {
    return send(res, 400, "Alamat tidak bisa dibaca.");
  }

  if (pathname === "/__bwa/picker.js") {
    const source = pickerSource();
    return source === null ? send(res, 404, "Skrip pemilih tidak ditemukan.") : send(res, 200, source, CONTENT_TYPES[".js"]);
  }
  if (pathname === "/__bwa/events") {
    res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-store", Connection: "keep-alive" });
    // Without a folder to watch the page still loads; it just will not reload by itself.
    if (!listen(id, folder, res)) return res.end("event: gone\ndata: {}\n\n");
    res.write(": siap\n\n");
    return;
  }

  let rel = pathname.replace(/^\/+/, "");
  if (rel === "" || rel.endsWith("/")) rel += "index.html";
  const ext = path.extname(rel).toLowerCase();
  if (!kindOf(rel)) return send(res, 404, "Berkas tidak ditemukan.");
  try {
    if (ext === ".html") {
      const page = readFile(folder, rel).content ?? "";
      return send(res, 200, annotate(page, { inject: pickerTag(rel) }), CONTENT_TYPES[".html"]);
    }
    return send(res, 200, readBytes(folder, rel).bytes, CONTENT_TYPES[ext] ?? "application/octet-stream");
  } catch (err) {
    // A refused path is answered like a missing one, so the page learns nothing about what lies outside.
    const status = (err as HttpError).status;
    return send(res, status === 409 ? 409 : 404, status === 409 ? (err as Error).message : "Berkas tidak ditemukan.");
  }
}

/** Starts on a free port the system picks. The port changes each time BWA starts. */
export function startPreview(host = "127.0.0.1"): Promise<{ port: number; close: () => Promise<void> }> {
  return new Promise((resolve, reject) => {
    const server = http.createServer(handle);
    server.once("error", reject);
    server.listen(0, host, () => {
      server.off("error", reject);
      const port = (server.address() as AddressInfo).port;
      running = {
        port,
        close: () =>
          new Promise<void>((done) => {
            for (const id of [...listeners.keys()]) stopListening(id);
            running = null;
            server.close(() => done());
          }),
      };
      resolve(running);
    });
  });
}
