// Use playwright-core with local Chrome and skip browser downloads. Lookup order:
// CHROME_PATH, cached Playwright chrome-headless-shell, then system Chrome. Prefer system Chrome with --headed.
import { existsSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { chromium, firefox } from "playwright-core";

const SYSTEM_CHROME = ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/usr/bin/google-chrome", "/usr/bin/chromium"];

function findChrome({ headed = false } = {}) {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH;
  if (headed) {
    const found = SYSTEM_CHROME.find((p) => existsSync(p));
    if (found) return found;
  }
  for (const dir of [join(homedir(), "Library/Caches/ms-playwright"), join(homedir(), ".cache/ms-playwright")]) {
    if (!existsSync(dir)) continue;
    for (const name of readdirSync(dir).filter((n) => n.startsWith("chromium_headless_shell-")).sort().reverse()) {
      for (const sub of readdirSync(join(dir, name))) {
        const bin = join(dir, name, sub, "chrome-headless-shell");
        if (existsSync(bin)) return bin;
      }
    }
  }
  const found = SYSTEM_CHROME.find((p) => existsSync(p));
  if (found) return found;
  throw new Error("Chrome not found. Set CHROME_PATH, or run: npx playwright install chromium-headless-shell");
}

export async function openBrowser({ headed = false } = {}) {
  if (process.env.WAKA_E2E_BROWSER === "firefox") return firefox.launch({ headless: !headed });
  return chromium.launch({ executablePath: findChrome({ headed }), headless: !headed });
}
