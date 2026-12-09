import { appHome, exec, hc, readTextFile } from "herdr";
import { nodeBin, zedBin } from "./runtime.js";
import { openFileLink } from "./route.js";

export function handleLink(click) {
  return openFileLink(click, {
    exec, hc, readTextFile, nodeBin, zedBin,
    resolver: appHome() + "/mods/hc-zed-links/resolve.cjs",
  });
}
