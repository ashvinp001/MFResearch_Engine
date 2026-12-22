// The Goal Planner web page (the partner app built in planner-only mode), served from planner-web/ next to the site.
// Only the planner page and its own static files are answered here; everything else is the website as before.
// The team sign-in gate in app.js runs first, so the page needs the same login as the rest of the site.
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { MIME, ROOT } from "../config.js";
import { send, sendText } from "../lib/http.js";

export const PLANNER_WEB_DIR = path.join(ROOT, "planner-web");
const PAGE = /^\/plans\/prospect(\/.*)?$/;
const STATIC = /^\/(_expo|assets|videos)\//;

/** The file under `dir` for a URL path, or null when it would leave `dir`. */
function fileFor(dir, pathname) {
  let relative;
  try { relative = decodeURIComponent(pathname).replace(/^\/+/, ""); } catch { return null; }
  if (relative.includes("\0")) return null;
  const file = path.resolve(dir, relative);
  return file.startsWith(path.resolve(dir) + path.sep) ? file : null;
}

export async function handlePlannerWeb(ctx, dir = PLANNER_WEB_DIR) {
  const { req, res, pathname } = ctx;
  if (req.method !== "GET" && req.method !== "HEAD") return false;
  const isPage = PAGE.test(pathname);
  const isStatic = STATIC.test(pathname) || pathname === "/favicon.ico";
  if (!isPage && !isStatic) return false;

  const file = isPage ? path.join(dir, "index.html") : fileFor(dir, pathname);
  if (!file) { sendText(res, 404, "Not found"); return true; }
  try {
    if ((await stat(file)).isDirectory()) { sendText(res, 404, "Not found"); return true; }
    const body = await readFile(file);
    send(res, 200, MIME[path.extname(file).toLowerCase()] || "application/octet-stream", body);
  } catch {
    sendText(res, 404, "Not found");
  }
  return true;
}
