// Runs on the filesystem that owns the clicked path. Input and output are JSON.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

function resolveFile({ link, cwd, machine }) {
  const uri = /^file:/i.test(link.raw) ? new URL(link.raw) : null;
  const anchor = /#L([1-9]\d*)(?:C([1-9]\d*)|-(?:L)?[1-9]\d*)?\.?$/i;
  const colon = /:([1-9]\d*)(?::([1-9]\d*)|-[1-9]\d*)?\.?$/;
  function existing(name, line, column) {
    if (!name || name.includes("\0")) return;
    if (name.startsWith("$PWD/")) name = "./" + name.slice(5);
    if (name.startsWith("$HOME/")) name = "~/" + name.slice(6);
    if (name.startsWith("~/")) name = path.join(os.homedir(), name.slice(2));
    if (!path.isAbsolute(name) && !cwd) return;
    // On Windows, require an explicit drive or UNC prefix for rooted paths.
    if (process.platform === "win32" && /^[\\/](?![\\/])/.test(name)) return;
    const filename = path.resolve(cwd || ".", name);
    if (fs.statSync(filename, { throwIfNoEntry: false })?.isFile()) {
      return { path: fs.realpathSync.native(filename), line, column };
    }
  }

  if (!uri && !machine) {
    return link.path && existing(link.path, link.line, link.column);
  }
  if (uri?.hostname && !["localhost", os.hostname().toLowerCase(), machine?.toLowerCase()].includes(uri.hostname.toLowerCase())) return;
  const spelling = uri ? uri.pathname : link.raw;
  const fragment = uri && anchor.exec(uri.hash);
  const suffix = (!uri && anchor.exec(spelling)) || colon.exec(spelling);
  function decode(text) {
    if (!uri) return text;
    const decoded = decodeURIComponent(text);
    return process.platform === "win32" ? decoded.replace(/^\/(?=[A-Za-z]:\/)/, "") : decoded;
  }
  // A literal name such as "plan:42" takes precedence over the line suffix.
  const exact = existing(decode(spelling), fragment?.[1], fragment?.[2]);
  if (exact || !suffix) return exact;
  const position = fragment || suffix;
  return existing(decode(spelling.slice(0, suffix.index)), position[1], position[2]);
}

try {
  const result = resolveFile(JSON.parse(process.argv.at(-1)));
  if (result) process.stdout.write(JSON.stringify(result));
} catch (err) {
  if (!(err instanceof URIError) && err.code !== "ERR_INVALID_URL") throw err;
}
