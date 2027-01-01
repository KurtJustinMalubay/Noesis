import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, "..");
const VITE_BIN = path.join(ROOT_DIR, "node_modules", "vite", "bin", "vite.js");

const CHROME_CANDIDATES = [
  process.env.NOESIS_CHROME_PATH,
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
].filter(Boolean);

const VIEWPORTS = [
  { name: "desktop-1280", width: 1280, height: 800, isMobile: false },
  { name: "tablet-760", width: 760, height: 900, isMobile: false },
  { name: "mobile-390", width: 390, height: 844, isMobile: true },
  { name: "mobile-320", width: 320, height: 640, isMobile: true },
];

const THEMES = [
  {
    id: "daylight",
    label: "Paper",
    appearanceMode: "light",
    expectedInk3: "#5f5f59",
  },
  {
    id: "mica-dark",
    label: "Graphite",
    appearanceMode: "dark",
    expectedInk3: "#8a8f9b",
  },
  {
    id: "amoled-obsidian",
    label: "Obsidian",
    appearanceMode: "dark",
    expectedInk3: "#8a8e9a",
  },
];

const CALM_MODES = [false, true];
const REQUIRED_FONTS = [
  "Inter Variable",
  "Newsreader Variable",
  "Atkinson Hyperlegible",
  "JetBrains Mono",
];

function findBrowserExecutable() {
  for (const candidate of CHROME_CANDIDATES) {
    if (candidate && fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}

async function getFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      server.close((err) => {
        if (err) reject(err);
        else resolve(port);
      });
    });
  });
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForHttpReady(url, timeoutMs = 20_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) return res;
    } catch {
      // retry until ready
    }
    await sleep(150);
  }
  throw new Error(`Timed out waiting for ${url}`);
}

async function waitForCdpTarget(cdpPort, timeoutMs = 15_000) {
  const deadline = Date.now() + timeoutMs;
  const listUrl = `http://127.0.0.1:${cdpPort}/json/list`;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(listUrl);
      if (res.ok) {
        const targets = await res.json();
        const pageTarget = targets.find(
          (t) => t.type === "page" && t.webSocketDebuggerUrl
        );
        if (pageTarget) return pageTarget.webSocketDebuggerUrl;
      }
    } catch {
      // retry
    }
    await sleep(150);
  }
  throw new Error(`Timed out waiting for Chrome/Edge CDP target on port ${cdpPort}`);
}

async function waitForProcessExit(proc, timeoutMs = 1500) {
  if (!proc || proc.exitCode !== null || proc.signalCode !== null) return true;
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      proc.off("exit", onExit);
      resolve(false);
    }, timeoutMs);
    const onExit = () => {
      clearTimeout(timer);
      resolve(true);
    };
    proc.once("exit", onExit);
  });
}

async function terminateProcessTree(proc, { gracefulClose } = {}) {
  if (!proc) return;
  if (gracefulClose) {
    try {
      await Promise.race([gracefulClose(), sleep(1200)]);
    } catch {
      // fall through to kill
    }
  }
  if (await waitForProcessExit(proc, 1200)) return;
  try {
    proc.kill("SIGTERM");
  } catch {
    // ignore
  }
  if (await waitForProcessExit(proc, 800)) return;
  if (process.platform === "win32" && proc.pid) {
    try {
      spawnSync("taskkill", ["/T", "/F", "/PID", String(proc.pid)], {
        stdio: "ignore",
      });
    } catch {
      // ignore
    }
  } else {
    try {
      proc.kill("SIGKILL");
    } catch {
      // ignore
    }
  }
  await waitForProcessExit(proc, 1000);
}

class CdpClient {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.ws = null;
    this.nextId = 1;
    this.pending = new Map();
    this.exceptions = [];
    this.consoleErrors = [];
  }

  rejectAllPending(reason) {
    for (const { reject, timer } of this.pending.values()) {
      clearTimeout(timer);
      reject(new Error(reason));
    }
    this.pending.clear();
  }

  async connect() {
    await new Promise((resolve, reject) => {
      const ws = new WebSocket(this.wsUrl);
      this.ws = ws;
      let settled = false;

      ws.addEventListener("open", () => {
        settled = true;
        resolve();
      });

      ws.addEventListener("error", (err) => {
        const msg = err instanceof Error ? err.message : "CDP WebSocket error";
        this.rejectAllPending(msg);
        if (!settled) {
          settled = true;
          reject(err instanceof Error ? err : new Error(msg));
        }
      });

      ws.addEventListener("close", (event) => {
        const reason = `CDP WebSocket closed (code=${event?.code ?? "unknown"})`;
        this.rejectAllPending(reason);
        if (!settled) {
          settled = true;
          reject(new Error(reason));
        }
      });

      ws.addEventListener("message", (event) => {
        const msg = JSON.parse(String(event.data));
        if (msg.id && this.pending.has(msg.id)) {
          const { resolve: res, reject: rej, timer } = this.pending.get(msg.id);
          clearTimeout(timer);
          this.pending.delete(msg.id);
          if (msg.error) {
            rej(new Error(`CDP ${msg.error.code}: ${msg.error.message}`));
          } else {
            res(msg.result);
          }
          return;
        }
        if (msg.method === "Runtime.exceptionThrown") {
          const details = msg.params?.exceptionDetails;
          this.exceptions.push(
            details?.exception?.description ||
              details?.text ||
              "Unknown Runtime.exceptionThrown"
          );
        } else if (
          msg.method === "Runtime.consoleAPICalled" &&
          msg.params?.type === "error"
        ) {
          const text = (msg.params.args || [])
            .map((a) => a.value ?? a.description ?? "")
            .join(" ");
          this.consoleErrors.push(text);
        }
      });
    });
  }

  send(method, params = {}, timeoutMs = 15_000) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      return Promise.reject(new Error(`CDP WebSocket not open for ${method}`));
    }
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`CDP timeout after ${timeoutMs}ms on ${method}`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      try {
        this.ws.send(JSON.stringify({ id, method, params }));
      } catch (err) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(err);
      }
    });
  }

  async evaluate(expression) {
    const result = await this.send("Runtime.evaluate", {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (result.exceptionDetails) {
      throw new Error(
        result.exceptionDetails.exception?.description ||
          result.exceptionDetails.text ||
          "Evaluation threw exception"
      );
    }
    return result.result?.value;
  }

  close() {
    this.rejectAllPending("CDP closed");
    try {
      this.ws?.close();
    } catch {
      // ignore
    }
  }
}

function buildSeedScript({ theme, appearanceMode, calmMode }) {
  const prefs = {
    theme,
    appearanceMode,
    lastDarkThemeId: "mica-dark",
    lastLightThemeId: "daylight",
    fontFamily: "system",
    readingScale: 100,
    highContrastText: false,
    reduceMotion: false,
    quickSetupCompleted: true,
    profilePromptSeen: true,
    privacyAcknowledged: true,
    termsAcceptedVersion: "2026-12-10",
    showAppTutorial: false,
    guideCompleted: true,
    profileName: "E2E Scholar",
    profileFocus: "Constitutional & Maritime Law",
  };
  const plugins = ["excalidraw", "flashcards", "ai-usage", "study-calendar"];
  return `(() => {
    try {
      window.localStorage.setItem("noesis.preferences.v1", ${JSON.stringify(JSON.stringify(prefs))});
      window.localStorage.setItem("noesis.calmMode", ${JSON.stringify(calmMode ? "true" : "false")});
      window.localStorage.setItem("noesis.plugins.v4", ${JSON.stringify(JSON.stringify(plugins))});
    } catch {}
  })();`;
}

async function waitForAppBoot(cdp, timeoutMs = 15_000) {
  const deadline = Date.now() + timeoutMs;
  let lastEvalError = null;
  while (Date.now() < deadline) {
    let state = null;
    try {
      state = await cdp.evaluate(`(() => {
        const splash = document.querySelector(".boot-splash");
        const shell = document.querySelector(".app-shell");
        const dbErr = document.body?.innerText?.includes("Database Initialization Failed");
        const mainReady = Boolean(document.querySelector(".dashboard-content, main, [data-guide='dashboard-tab']"));
        return {
          hasSplash: Boolean(splash),
          hasShell: Boolean(shell),
          dbErr: Boolean(dbErr),
          mainReady,
        };
      })()`);
      lastEvalError = null;
    } catch (err) {
      // Transient execution context destruction during navigation: retry until deadline
      lastEvalError = err instanceof Error ? err.message : String(err);
      await sleep(150);
      continue;
    }

    if (state?.dbErr) {
      throw new Error(
        "Noesis rendered 'Database Initialization Failed' — ensure Vite dev mode is running (import.meta.env.DEV === true)."
      );
    }
    if (state?.hasShell && !state.hasSplash && state.mainReady) {
      return;
    }
    await sleep(150);
  }
  throw new Error(
    `Timed out waiting for .boot-splash to unmount and .app-shell to become ready${
      lastEvalError ? ` (last eval error: ${lastEvalError})` : ""
    }`
  );
}

async function runDryRun() {
  const browser = findBrowserExecutable();
  assert.ok(fs.existsSync(VITE_BIN), `Vite entry not found at ${VITE_BIN}`);
  assert.ok(browser, "Chrome or Edge executable not found on system");
  const vitePort = await getFreePort();
  const cdpPort = await getFreePort();
  assert.ok(vitePort > 0 && cdpPort > 0 && vitePort !== cdpPort);

  console.log("[DRY-RUN] Browser:", browser);
  console.log("[DRY-RUN] Vite entry:", VITE_BIN);
  console.log("[DRY-RUN] Free ports verified:", { vitePort, cdpPort });
  console.log(
    `[DRY-RUN] Matrix size: ${VIEWPORTS.length} viewports × ${THEMES.length} themes × ${CALM_MODES.length} calm modes = ${
      VIEWPORTS.length * THEMES.length * CALM_MODES.length
    } cells`
  );
  console.log("[DRY-RUN] Preflight checks passed.");
}

async function runFullE2E() {
  const browser = findBrowserExecutable();
  assert.ok(fs.existsSync(VITE_BIN), `Vite entry not found at ${VITE_BIN}`);
  assert.ok(browser, "Chrome or Edge executable not found in standard paths");

  const screenshotDir =
    process.env.NOESIS_E2E_SCREENSHOT_DIR ||
    path.join(os.tmpdir(), `noesis-redesign-e2e-${Date.now()}`);
  fs.mkdirSync(screenshotDir, { recursive: true });
  const tempProfileDir = fs.mkdtempSync(path.join(os.tmpdir(), "noesis-cdp-profile-"));

  const vitePort = await getFreePort();
  const cdpPort = await getFreePort();
  const baseUrl = `http://127.0.0.1:${vitePort}/`;

  let viteProc = null;
  let browserProc = null;
  let cdp = null;
  const assertions = [];

  function record(name, fn) {
    return Promise.resolve()
      .then(fn)
      .then(() => {
        assertions.push({ name, passed: true });
        console.log(`[PASS] ${name}`);
      })
      .catch((err) => {
        const msg = err instanceof Error ? err.message : String(err);
        assertions.push({ name, passed: false, detail: msg });
        console.log(`[FAIL] ${name} — ${msg}`);
      });
  }

  async function openDrawerAndClick(selector) {
    const res = await cdp.evaluate(`(async () => {
      const isVisible = (el) => {
        if (!el) return false;
        if (el.closest("[inert], [aria-hidden='true']")) return false;
        const cs = getComputedStyle(el);
        const r = el.getBoundingClientRect();
        return (
          cs.display !== "none" &&
          cs.visibility !== "hidden" &&
          r.width > 0 &&
          r.height > 0
        );
      };

      const trigger = document.querySelector("button[data-mobile-nav-trigger='true']");
      if (!trigger) return { ok: false, reason: "Missing button[data-mobile-nav-trigger='true']" };
      if (!isVisible(trigger)) return { ok: false, reason: "Mobile nav trigger is not visible" };

      trigger.click();

      const deadline = Date.now() + 1200;
      let drawerOpen = false;
      while (Date.now() < deadline) {
        const shellOpen = Boolean(document.querySelector(".app-shell[data-mobile-menu-open='true']"));
        const sidebar = document.querySelector("#app-sidebar-navigation");
        const sidebarVisible = Boolean(
          sidebar &&
          getComputedStyle(sidebar).visibility !== "hidden" &&
          sidebar.getBoundingClientRect().width > 0
        );
        if (shellOpen && sidebarVisible) {
          drawerOpen = true;
          break;
        }
        await new Promise((r) => setTimeout(r, 40));
      }
      if (!drawerOpen) {
        return { ok: false, reason: "Mobile drawer (.app-shell[data-mobile-menu-open='true'] / #app-sidebar-navigation) did not open" };
      }

      const sidebar = document.querySelector("#app-sidebar-navigation");
      const target = sidebar ? sidebar.querySelector(${JSON.stringify(selector)}) : null;
      if (!target) {
        return { ok: false, reason: "Target not found inside #app-sidebar-navigation: " + ${JSON.stringify(selector)} };
      }
      target.click();
      await new Promise((r) => setTimeout(r, 240));
      return { ok: true };
    })()`);
    assert.equal(res?.ok, true, res?.reason || `Failed to open drawer and click ${selector}`);
    const overflow = await cdp.evaluate(
      `document.documentElement.scrollWidth > window.innerWidth + 1`
    );
    assert.equal(overflow, false, `Horizontal overflow after clicking ${selector}`);
  }

  async function verifyMobileTapTargets(vpLabel) {
    const metrics = await cdp.evaluate(`(async () => {
      const measure = (el) => {
        const r = el.getBoundingClientRect();
        return {
          label: el.getAttribute("aria-label") || el.textContent?.trim() || el.tagName,
          width: Math.round(r.width),
          height: Math.round(r.height),
        };
      };

      const navTrigger = document.querySelector("button[data-mobile-nav-trigger='true']");
      const tutorBtn = document.querySelector("header.mobile-app-header button[data-guide='tutor']");
      if (!navTrigger) return { error: "Missing button[data-mobile-nav-trigger='true']" };
      const navTriggerRect = measure(navTrigger);
      const tutorBtnRect = tutorBtn ? measure(tutorBtn) : null;

      navTrigger.click();
      const deadline = Date.now() + 1200;
      while (Date.now() < deadline) {
        if (document.querySelector(".app-shell[data-mobile-menu-open='true']")) break;
        await new Promise((r) => setTimeout(r, 40));
      }
      await new Promise((r) => setTimeout(r, 120));

      const sidebarNavBtns = Array.from(
        document.querySelectorAll("#app-sidebar-navigation nav button")
      )
        .filter((el) => {
          const r = el.getBoundingClientRect();
          const cs = getComputedStyle(el);
          return cs.display !== "none" && cs.visibility !== "hidden" && r.width > 0 && r.height > 0;
        })
        .map(measure);

      const closeMenuBtn = document.querySelector("#app-sidebar-navigation [aria-label='Close navigation menu']");
      if (closeMenuBtn) closeMenuBtn.click();
      await new Promise((r) => setTimeout(r, 200));

      return { navTriggerRect, tutorBtnRect, sidebarNavBtns };
    })()`);

    assert.equal(metrics.error ?? null, null, metrics.error || "");
    assert.ok(
      metrics.navTriggerRect.width >= 44 && metrics.navTriggerRect.height >= 44,
      `[${vpLabel}] Mobile nav trigger tap target < 44px: ${metrics.navTriggerRect.width}x${metrics.navTriggerRect.height}`
    );
    assert.ok(metrics.tutorBtnRect, `[${vpLabel}] MobileAppHeader Tutor button (button[data-guide='tutor']) must exist`);
    assert.ok(
      metrics.tutorBtnRect.width >= 44 && metrics.tutorBtnRect.height >= 44,
      `[${vpLabel}] MobileAppHeader Tutor tap target < 44px: ${metrics.tutorBtnRect.width}x${metrics.tutorBtnRect.height}`
    );
    assert.ok(
      metrics.sidebarNavBtns.length >= 3,
      `[${vpLabel}] Expected >= 3 visible #app-sidebar-navigation nav buttons, got ${metrics.sidebarNavBtns.length}`
    );
    for (const btn of metrics.sidebarNavBtns) {
      assert.ok(
        btn.width >= 44 && btn.height >= 44,
        `[${vpLabel}] Sidebar nav button "${btn.label}" tap target < 44px: ${btn.width}x${btn.height}`
      );
    }
  }

  try {
    // Spawn Vite dev server directly via node (avoids cmd.exe orphan processes on Windows)
    viteProc = spawn(
      process.execPath,
      [VITE_BIN, "--host", "127.0.0.1", "--port", String(vitePort), "--strictPort"],
      {
        cwd: ROOT_DIR,
        stdio: ["ignore", "pipe", "pipe"],
        env: { ...process.env, BROWSER: "none" },
      }
    );

    await waitForHttpReady(baseUrl, 25_000);

    browserProc = spawn(
      browser,
      [
        "--headless=new",
        "--disable-gpu",
        "--no-first-run",
        "--no-default-browser-check",
        `--remote-debugging-port=${cdpPort}`,
        `--user-data-dir=${tempProfileDir}`,
        "about:blank",
      ],
      { stdio: ["ignore", "pipe", "pipe"] }
    );

    const wsUrl = await waitForCdpTarget(cdpPort, 20_000);
    cdp = new CdpClient(wsUrl);
    await cdp.connect();
    await cdp.send("Page.enable");
    await cdp.send("Runtime.enable");

    let seedScriptId = null;

    // ========================================================================
    // 1. 4 Viewports × 3 Themes × 2 Calm Mode Matrix (24 cells)
    // ========================================================================
    for (const vp of VIEWPORTS) {
      await cdp.send("Emulation.setDeviceMetricsOverride", {
        width: vp.width,
        height: vp.height,
        deviceScaleFactor: vp.isMobile ? 2 : 1,
        mobile: vp.isMobile,
      });

      for (const theme of THEMES) {
        for (const calmMode of CALM_MODES) {
          const cellLabel = `${vp.name} | ${theme.id} | calm=${calmMode}`;
          if (seedScriptId) {
            await cdp
              .send("Page.removeScriptToEvaluateOnNewDocument", {
                identifier: seedScriptId,
              })
              .catch(() => {});
          }
          const added = await cdp.send("Page.addScriptToEvaluateOnNewDocument", {
            source: buildSeedScript({
              theme: theme.id,
              appearanceMode: theme.appearanceMode,
              calmMode,
            }),
          });
          seedScriptId = added.identifier;

          cdp.exceptions.length = 0;
          await cdp.send("Page.navigate", { url: `${baseUrl}?t=${Date.now()}` });
          await waitForAppBoot(cdp);
          await sleep(200);

          await record(`Matrix [${cellLabel}] boot, overflow, tokens & anti-slop`, async () => {
            assert.equal(
              cdp.exceptions.length,
              0,
              `Fatal JS exceptions: ${cdp.exceptions.join(" | ")}`
            );

            const audit = await cdp.evaluate(`(async () => {
              const docEl = document.documentElement;
              const shell = document.querySelector(".app-shell");
              const cs = getComputedStyle(shell || docEl);
              const overflow = docEl.scrollWidth > window.innerWidth + 1;
              const bottomNav = document.querySelector("[data-mobile-bottom-nav], nav.mobile-bottom-nav");
              const borderL4 = document.querySelectorAll(".border-l-4").length;
              const robotFab = document.querySelector("[data-robot-fab], .robot-fab");
              // Check 3-deep nested .rounded-card inside .rounded-card inside .rounded-card
              let nestedCard3 = 0;
              for (const el of document.querySelectorAll(".rounded-card")) {
                if (el.closest(".rounded-card")?.parentElement?.closest(".rounded-card")?.parentElement?.closest(".rounded-card")) {
                  nestedCard3 += 1;
                }
              }
              const bodyText = document.body.innerText || "";
              const hasTodaysGoals = bodyText.includes("Today's goals") || bodyText.includes("Today’s goals");
              const hasXpText = /\\b\\d+\\s*\\/\\s*\\d+\\s*XP\\b|(?:^|\\s)\\+20\\s*XP\\b/.test(bodyText);
              const hasStreakChip = Boolean(document.querySelector("[aria-label*='day streak']"));
              return {
                dataTheme: shell?.getAttribute("data-theme") || docEl.getAttribute("data-theme"),
                shadowCard: cs.getPropertyValue("--shadow-card").trim(),
                colorStreak: cs.getPropertyValue("--color-streak").trim(),
                radiusCard: cs.getPropertyValue("--radius-card").trim(),
                ink3: cs.getPropertyValue("--ink-3").trim().toLowerCase(),
                overflow,
                scrollWidth: docEl.scrollWidth,
                innerWidth: window.innerWidth,
                hasBottomNav: Boolean(bottomNav),
                borderL4,
                hasRobotFab: Boolean(robotFab),
                nestedCard3,
                hasTodaysGoals,
                hasXpText,
                hasStreakChip,
              };
            })()`);

            assert.equal(audit.dataTheme, theme.id);
            assert.equal(audit.overflow, false, `Horizontal overflow: ${audit.scrollWidth} > ${audit.innerWidth}`);
            assert.equal(audit.hasBottomNav, false, "MobileBottomNav must not exist (R1)");
            assert.equal(audit.borderL4, 0, "Zero .border-l-4 elements allowed (R3)");
            assert.equal(audit.hasRobotFab, false, "Zero floating robot FAB allowed (R3)");
            assert.equal(audit.nestedCard3, 0, "Zero 3-deep nested cards allowed (R3)");
            assert.notEqual(audit.shadowCard, "none", "--shadow-card must not be 'none'");
            assert.ok(audit.colorStreak.length > 0, "--color-streak must be defined");
            assert.equal(audit.radiusCard, "10px", "--radius-card must be 10px");
            assert.equal(audit.ink3, theme.expectedInk3.toLowerCase(), "--ink-3 contrast lift mismatch");

            if (calmMode) {
              assert.equal(audit.hasTodaysGoals, false, "Calm Mode ON must hide Today's goals");
              assert.equal(audit.hasXpText, false, "Calm Mode ON must hide XP counters");
              assert.equal(audit.hasStreakChip, false, "Calm Mode ON must hide streak chips");
            } else {
              assert.equal(audit.hasTodaysGoals, true, "Calm Mode OFF must show Today's goals");
              assert.equal(audit.hasXpText, true, "Calm Mode OFF must show XP counters");
            }
          });

          // Capture PNG screenshot for ALL 4 viewports across all 24 matrix cells
          const shot = await cdp.send("Page.captureScreenshot", { format: "png" });
          const fileName = `${vp.name}_${theme.id}_calm-${calmMode}.png`;
          fs.writeFileSync(path.join(screenshotDir, fileName), Buffer.from(shot.data, "base64"));
        }
      }
    }

    // ========================================================================
    // 2. Offline Fonts Verification (document.fonts)
    // ========================================================================
    await cdp.send("Emulation.setDeviceMetricsOverride", {
      width: 1280,
      height: 800,
      deviceScaleFactor: 1,
      mobile: false,
    });

    await record("Offline fonts loaded via document.fonts (Inter, Newsreader, Atkinson, JetBrains)", async () => {
      const fontStatus = await cdp.evaluate(`(async () => {
        const families = ${JSON.stringify(REQUIRED_FONTS)};
        const out = {};
        for (const fam of families) {
          await document.fonts.load('400 16px "' + fam + '"');
          const matches = Array.from(document.fonts).filter((f) => f.family.replace(/["']/g, "") === fam);
          out[fam] = matches.some((f) => f.status === "loaded");
        }
        return out;
      })()`);
      for (const fam of REQUIRED_FONTS) {
        assert.equal(fontStatus[fam], true, `Offline font "${fam}" failed to load via document.fonts`);
      }
    });

    // ========================================================================
    // 3. Mobile 320x640 Tap Targets Check (Scenario 1)
    // ========================================================================
    await cdp.send("Emulation.setDeviceMetricsOverride", {
      width: 320,
      height: 640,
      deviceScaleFactor: 2,
      mobile: true,
    });
    if (seedScriptId) {
      await cdp
        .send("Page.removeScriptToEvaluateOnNewDocument", { identifier: seedScriptId })
        .catch(() => {});
    }
    const seed320 = await cdp.send("Page.addScriptToEvaluateOnNewDocument", {
      source: buildSeedScript({ theme: "daylight", appearanceMode: "light", calmMode: false }),
    });
    seedScriptId = seed320.identifier;
    await cdp.send("Page.navigate", { url: `${baseUrl}?vp320=${Date.now()}` });
    await waitForAppBoot(cdp);

    await record("Mobile 320x640 >=44px tap targets (Header trigger, Tutor, Sidebar nav)", async () => {
      await verifyMobileTapTargets("320x640");
    });

    // ========================================================================
    // 4. Interactive Mobile Drawer Navigation, Scenario 5/6 & Calm Mode (390x844)
    // ========================================================================
    for (const calmMode of [false, true]) {
      await cdp.send("Emulation.setDeviceMetricsOverride", {
        width: 390,
        height: 844,
        deviceScaleFactor: 2,
        mobile: true,
      });
      if (seedScriptId) {
        await cdp
          .send("Page.removeScriptToEvaluateOnNewDocument", { identifier: seedScriptId })
          .catch(() => {});
      }
      const added = await cdp.send("Page.addScriptToEvaluateOnNewDocument", {
        source: buildSeedScript({ theme: "daylight", appearanceMode: "light", calmMode }),
      });
      seedScriptId = added.identifier;
      cdp.exceptions.length = 0;
      await cdp.send("Page.navigate", { url: `${baseUrl}?nav=${Date.now()}` });
      await waitForAppBoot(cdp);

      await record(`Mobile 390x844 drawer navigation & Calm Mode (${calmMode}) across views & modals`, async () => {
        await verifyMobileTapTargets(`390x844 calm=${calmMode}`);

        await openDrawerAndClick("button[data-guide='workspace-tab']");
        await openDrawerAndClick("button[data-guide='curriculum-tab']");

        // Scenario 5: Calendar & Mobile Agenda Ordering
        await openDrawerAndClick("button[data-guide='calendar-tab']");
        const calendarCheck = await cdp.evaluate(`(() => {
          const headings = Array.from(document.querySelectorAll("p, h2, h3"));
          const findTop = (label) => {
            const el = headings.find((n) => n.textContent?.trim() === label);
            return el ? el.getBoundingClientRect().top : null;
          };
          const agendaTop = findTop("Agenda");
          const spacesTop = findTop("Study spaces");
          const examsTop = findTop("Upcoming exams");
          return {
            hasAgenda: agendaTop !== null,
            agendaTop,
            spacesTop,
            examsTop,
            overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
          };
        })()`);
        assert.equal(calendarCheck.hasAgenda, true, "Scenario 5: StudyCalendarView Agenda panel did not mount");
        assert.equal(calendarCheck.overflow, false, "Scenario 5: Calendar caused horizontal overflow at 390px");
        if (calendarCheck.spacesTop !== null) {
          assert.ok(
            calendarCheck.agendaTop < calendarCheck.spacesTop,
            `Scenario 5: <lg Agenda (top=${calendarCheck.agendaTop}) must render above Study spaces (top=${calendarCheck.spacesTop})`
          );
        }
        if (calendarCheck.examsTop !== null) {
          assert.ok(
            calendarCheck.agendaTop < calendarCheck.examsTop,
            `Scenario 5: <lg Agenda (top=${calendarCheck.agendaTop}) must render above Upcoming exams (top=${calendarCheck.examsTop})`
          );
        }

        // Scenario 6: Excalidraw Workspace Mounts Cleanly
        await openDrawerAndClick("button[data-guide='excalidraw-tab']");
        const excalidrawCheck = await cdp.evaluate(`(() => {
          const txt = document.body.innerText || "";
          const hasEmptyWorkspaceGuard = txt.includes("Select or create a study space before opening Excalidraw boards.");
          const hasWorkspace = Boolean(document.querySelector(".excalidraw-workspace"));
          const hasCrash = txt.includes("Something went wrong") || txt.includes("Couldn't open this board");
          return {
            rendered: hasEmptyWorkspaceGuard || hasWorkspace,
            hasCrash,
            overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
          };
        })()`);
        assert.equal(excalidrawCheck.rendered, true, "Scenario 6: Excalidraw view failed to mount");
        assert.equal(excalidrawCheck.hasCrash, false, "Scenario 6: Excalidraw rendered an error state");
        assert.equal(excalidrawCheck.overflow, false, "Scenario 6: Excalidraw caused horizontal overflow");

        // Open Review modal via sidebar drawer, close it, and assert [role='dialog'] unmounts
        const reviewResult = await cdp.evaluate(`(async () => {
          const trigger = document.querySelector("button[data-mobile-nav-trigger='true']");
          if (!trigger) return { opened: false, unmounted: false, reason: "Missing mobile nav trigger" };
          trigger.click();
          await new Promise((r) => setTimeout(r, 150));
          const navBtns = Array.from(document.querySelectorAll("#app-sidebar-navigation nav button"));
          const revBtn = navBtns.find((b) => b.textContent?.trim().startsWith("Review"));
          if (!revBtn) return { opened: false, unmounted: false, reason: "Review nav button missing" };
          revBtn.click();
          await new Promise((r) => setTimeout(r, 250));
          const dialog = document.querySelector("[role='dialog']");
          if (!dialog) return { opened: false, unmounted: false, reason: "ReviewQueueModal dialog missing" };
          const closeBtn = Array.from(dialog.querySelectorAll("[aria-label*='Close'], button")).find(
            (b) => !b.closest("[inert], [aria-hidden='true']")
          );
          if (!closeBtn) return { opened: true, unmounted: false, reason: "ReviewQueueModal close button missing" };
          closeBtn.click();
          const deadline = Date.now() + 1000;
          let unmounted = false;
          while (Date.now() < deadline) {
            if (!document.querySelector("[role='dialog']")) {
              unmounted = true;
              break;
            }
            await new Promise((r) => setTimeout(r, 40));
          }
          return { opened: true, unmounted };
        })()`);
        assert.equal(reviewResult.opened, true, reviewResult.reason || "ReviewQueueModal failed to open");
        assert.equal(reviewResult.unmounted, true, "ReviewQueueModal [role='dialog'] did not unmount after close");

        await openDrawerAndClick("button[data-guide='dashboard-tab']");

        // Open Settings -> Profile, verify Calm Mode fix, navigate Back & Close without inert click, verify unmount
        await openDrawerAndClick("button[data-guide='settings']");
        const settingsProfile = await cdp.evaluate(`(async () => {
          const isActiveEl = (el) => !el.closest("[inert], [aria-hidden='true']");
          const btns = Array.from(document.querySelectorAll("[role='dialog'] button")).filter(isActiveEl);
          const profileTab = btns.find((b) => b.textContent?.trim().startsWith("Profile"));
          if (!profileTab) return { error: "Active Profile section button not found in SettingsModal" };
          profileTab.click();
          await new Promise((r) => setTimeout(r, 200));

          const dialog = document.querySelector("[role='dialog']");
          if (!dialog) return { error: "SettingsModal dialog disappeared after selecting Profile" };
          const txt = dialog.innerText || "";

          // Click visible non-inert Back to settings sections button if in mobile section view
          const backBtn = Array.from(
            dialog.querySelectorAll("button[aria-label='Back to settings sections']")
          ).find((b) => {
            if (!isActiveEl(b)) return false;
            const r = b.getBoundingClientRect();
            return r.width > 0 && r.height > 0;
          });
          if (backBtn) {
            backBtn.click();
            await new Promise((r) => setTimeout(r, 180));
          }

          const closeBtn =
            Array.from(dialog.querySelectorAll("button[aria-label='Close settings']")).find((b) => {
              if (!isActiveEl(b)) return false;
              const r = b.getBoundingClientRect();
              return r.width > 0 && r.height > 0;
            }) ||
            Array.from(dialog.querySelectorAll("button[aria-label*='Close']")).find((b) => {
              if (!isActiveEl(b)) return false;
              const r = b.getBoundingClientRect();
              return r.width > 0 && r.height > 0;
            }) ||
            Array.from(dialog.querySelectorAll("button")).find(
              (b) => isActiveEl(b) && /^(Close|Cancel)$/i.test(b.textContent?.trim() || "")
            );
          if (!closeBtn) return { error: "Visible Close settings button not found" };
          closeBtn.click();

          const deadline = Date.now() + 1000;
          let unmounted = false;
          while (Date.now() < deadline) {
            if (!document.querySelector("[role='dialog']")) {
              unmounted = true;
              break;
            }
            await new Promise((r) => setTimeout(r, 40));
          }

          return {
            error: null,
            hasStudyProgress: txt.includes("Study progress"),
            hasCalmHiddenNotice: txt.includes("Calm mode is active"),
            unmounted,
          };
        })()`);
        assert.equal(settingsProfile.error, null, settingsProfile.error || "");
        assert.equal(settingsProfile.unmounted, true, "SettingsModal [role='dialog'] did not unmount after close");
        if (calmMode) {
          assert.equal(settingsProfile.hasStudyProgress, false, "Settings -> Profile leaked Study progress in Calm Mode");
          assert.equal(settingsProfile.hasCalmHiddenNotice, true, "Settings -> Profile should show Calm mode notice");
        } else {
          assert.equal(settingsProfile.hasStudyProgress, true, "Settings -> Profile should show Study progress when Calm Mode is OFF");
        }

        // Open QuickProfileModal and verify Calm Mode R2 leak fix + unmount
        await openDrawerAndClick("button[data-guide='profile']");
        const quickProfile = await cdp.evaluate(`(async () => {
          await new Promise((r) => setTimeout(r, 180));
          const dialog = document.querySelector("[role='dialog'][aria-labelledby='quick-profile-title']");
          if (!dialog) return { found: false, hasXpOrStreak: false, unmounted: false };
          const txt = dialog.innerText || "";
          const closeBtn =
            dialog.querySelector("button[aria-label*='Close']") ||
            Array.from(dialog.querySelectorAll("button")).find((b) => /Cancel|Skip/i.test(b.textContent || ""));
          if (closeBtn) closeBtn.click();
          const deadline = Date.now() + 1000;
          let unmounted = false;
          while (Date.now() < deadline) {
            if (!document.querySelector("[role='dialog']")) {
              unmounted = true;
              break;
            }
            await new Promise((r) => setTimeout(r, 40));
          }
          return {
            found: true,
            hasXpOrStreak: /\\bLv\\.?\\s*\\d+|(?:\\d+\\s*\\/\\s*\\d+|\\b\\d+)\\s*XP\\b|\\bstreak\\b|Daily XP goal/i.test(txt),
            unmounted,
          };
        })()`);
        assert.equal(quickProfile.found, true, "QuickProfileModal did not open");
        assert.equal(quickProfile.unmounted, true, "QuickProfileModal [role='dialog'] did not unmount after close");
        if (calmMode) {
          assert.equal(
            quickProfile.hasXpOrStreak,
            false,
            "QuickProfileModal must hide XP/streak stats AND Daily XP goal in Calm Mode (R2)"
          );
        } else {
          assert.equal(quickProfile.hasXpOrStreak, true, "QuickProfileModal should show XP/streak when Calm Mode is OFF");
        }

        assert.equal(cdp.exceptions.length, 0, `JS exceptions during mobile nav: ${cdp.exceptions.join(" | ")}`);
      });
    }

    console.log(`\nScreenshots saved to: ${screenshotDir}`);
  } finally {
    await terminateProcessTree(browserProc, {
      gracefulClose: async () => {
        if (cdp?.ws?.readyState === WebSocket.OPEN) {
          await cdp.send("Browser.close").catch(() => {});
        }
      },
    });
    if (cdp) cdp.close();
    await terminateProcessTree(viteProc);
    if (process.platform === "win32") {
      await sleep(200);
    }
    try {
      fs.rmSync(tempProfileDir, {
        recursive: true,
        force: true,
        maxRetries: 10,
        retryDelay: 100,
      });
    } catch (cleanupErr) {
      console.warn(
        `[CLEANUP WARN] Could not remove temp profile dir ${tempProfileDir}: ${
          cleanupErr instanceof Error ? cleanupErr.message : String(cleanupErr)
        }`
      );
    }
  }

  const passed = assertions.filter((a) => a.passed).length;
  const failed = assertions.filter((a) => !a.passed);
  console.log(`\nverify_redesign_e2e.mjs summary: ${passed}/${assertions.length} passed, ${failed.length} failed.`);
  if (failed.length > 0) {
    process.exit(1);
  }
}

if (process.argv.includes("--dry-run")) {
  runDryRun().catch((err) => {
    console.error(err);
    process.exit(1);
  });
} else {
  runFullE2E().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
