import { existsSync } from "node:fs";
import { chromium, type Browser } from "playwright-core";
import type { VisualAudit } from "./types";
import { publicFetch } from "./publicWeb";
import type { FetchedPage } from "./analyzers/websiteInfo";

export async function visualAudit(
  doc: FetchedPage,
): Promise<{ visual: VisualAudit; images: { desktop?: Buffer } }> {
  const images: { desktop?: Buffer } = {};
  const visual: VisualAudit = {
    views: [],
  };
  const executablePath = [
    process.env.CHROME_PATH,
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  ].find((p) => p && existsSync(p));
  if (!executablePath)
    return { images, visual: { views: [], note: "Set CHROME_PATH on the server to enable desktop capture." } };
  let browser: Browser | undefined;
  try {
    browser = await chromium.launch({
      executablePath,
      headless: true,
      chromiumSandbox: true,
      timeout: 9000,
      args: [
        "--disable-background-networking",
        "--disable-features=Prerender2",
        "--dns-prefetch-disable",
        "--host-resolver-rules=MAP * ~NOTFOUND",
      ],
    });
    const width = 1440,
      height = 900;
    const context = await browser.newContext({
      viewport: { width, height },
      javaScriptEnabled: false,
      serviceWorkers: "block",
      acceptDownloads: false,
    });
    try {
      const page = await context.newPage();
      let count = 0,
        bytes = 0;
      await context.route("**/*", async (route) => {
        const req = route.request();
        try {
          if (req.isNavigationRequest() && req.frame() === page.mainFrame() && req.url() === doc.finalUrl) {
            return await route.fulfill({
              status: 200,
              contentType: "text/html; charset=utf-8",
              body: doc.html,
              headers: {
                "content-security-policy":
                  "default-src 'none'; img-src https: http: data:; style-src https: http: 'unsafe-inline'; font-src https: http: data:; frame-src 'none'; base-uri 'self'; form-action 'none'",
              },
            });
          }
          if (!["image", "font", "stylesheet"].includes(req.resourceType()) || ++count > 45 || bytes > 8000000)
            return await route.abort();
          const asset = await publicFetch(req.url(), { signal: AbortSignal.timeout(3500) }, 1200000);
          bytes += asset.buffer.length;
          if (!asset.ok || bytes > 10000000) return await route.abort();
          await route.fulfill({
            body: asset.buffer,
            contentType: asset.headers.get("content-type") || "application/octet-stream",
            headers: { "access-control-allow-origin": "*" },
          });
        } catch {
          await route.abort().catch(() => {});
        }
      });
      await page.goto(doc.finalUrl, { waitUntil: "domcontentloaded", timeout: 10000 });
      await page.waitForLoadState("load", { timeout: 4500 }).catch(() => {});
      // Some TypeScript runners annotate named functions when serializing this evaluation.
      await page.evaluate("globalThis.__name ??= (fn) => fn");
      const view = await page.evaluate(
        ({ width, height }) => {
          const findings: string[] = [];
          function visible(el: Element) {
            const r = el.getBoundingClientRect();
            return (
              r.width > 0 &&
              r.height > 0 &&
              r.bottom > 0 &&
              r.top < height &&
              r.right > 0 &&
              r.left < width &&
              getComputedStyle(el).visibility !== "hidden"
            );
          }
          const heading = [...document.querySelectorAll("h1")].find(visible);
          const links = [...document.querySelectorAll("a,button")].filter(visible);
          const cta = links.find((el) =>
            /book|request|trial|quote|demo|contact|talk to|start|consult|rfq|get in touch/i.test(
              el.textContent || "",
            ),
          );
          const proof = [...document.querySelectorAll("p,h2,h3,small,blockquote")].find(
            (e) => visible(e) && /trusted by|customers|case stud|certified|testimonial/i.test(e.textContent || ""),
          );
          findings.push(
            heading ? "Main headline is visible." : "No visible primary heading.",
            cta
              ? "Action visible · " + cta.textContent?.trim().slice(0, 60)
              : "No recognized action above the fold.",
            proof ? "Trust language present." : "No visible proof text detected.",
          );
          return {
            device: "desktop" as const,
            width,
            height,
            heading: heading?.textContent?.trim().slice(0, 180) || "",
            findings,
          };
        },
        { width, height },
      );
      images.desktop = await page.screenshot({
        type: "jpeg",
        quality: 78,
        animations: "disabled",
        timeout: 5000,
      });
      visual.views.push(view);
    } catch {
      visual.note = "Desktop capture unavailable. Re-scan to try again.";
    } finally {
      await context.close();
    }
  } catch {
    visual.note = "The isolated browser could not start. Check CHROME_PATH and browser permissions.";
  } finally {
    await browser?.close();
  }
  return { images, visual };
}
