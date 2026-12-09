function output(result, operation) {
  if (result.code !== 0) throw new Error(result.stderr.trim() || operation + " failed");
  return result.stdout;
}

export async function openFileLink({ link, source }, api) {
  if (link.kind !== "file") return "pass";

  const machine = source.machine;
  const payload = JSON.stringify({ link, cwd: source.cwd, machine });
  let sshTarget;
  let probe;
  if (machine) {
    const list = output(await api.hc(["machine", "ls", "--json"]), "Listing Herdr machines");
    const entry = JSON.parse(list).machines.find(item => item.name === machine);
    // A --via command can address containers or WSL with no matching SSH host.
    if (!entry || entry.via || !entry.target) return "pass";
    sshTarget = entry.target;
    const script = await api.readTextFile(api.resolver);
    if (!script) throw new Error("Missing file resolver. Run hc-zed install-links again.");
    probe = await api.exec("node", ["--input-type=commonjs", "-e", script, "--", payload], { on: machine });
  } else {
    probe = await api.exec(api.nodeBin, [api.resolver, payload]);
  }

  const resolved = output(probe, "Resolving the file").trim();
  if (!resolved) return "pass";
  const { path, line, column } = JSON.parse(resolved);
  let target = path;
  if (machine) {
    const urlPath = /^[A-Za-z]:[\\/]/.test(path) ? "/" + path.replace(/\\/g, "/") : path;
    if (!urlPath.startsWith("/")) return "pass";
    target = "ssh://" + sshTarget + urlPath.split("/").map(encodeURIComponent).join("/");
  }
  if (line) target += ":" + line + (column ? ":" + column : "");
  output(await api.exec(api.zedBin, ["--", target]), "Opening Zed");
  return "handled";
}
