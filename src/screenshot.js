import puppeteer from '@cloudflare/puppeteer';

// Tall enough that #standings fits without scrolling; scrolling shifts the element clip under the sticky nav.
const VIEWPORT = { width: 1280, height: 3000, deviceScaleFactor: 1 };
const TIMEOUT_MS = 20000;

export async function captureStandingsScreenshot(browserBinding, siteUrl) {
  if (!browserBinding) {
    throw new Error('Browser Rendering binding (BROWSER) is not configured');
  }
  if (!siteUrl) {
    throw new Error('PUBLIC_SITE_URL is not configured');
  }

  const browser = await puppeteer.launch(browserBinding);
  try {
    const page = await browser.newPage();
    await page.setViewport(VIEWPORT);
    await page.emulateTimezone('Indian/Maldives');
    // Reduced motion disables scroll-reveal opacity transitions so #standings renders immediately.
    await page.emulateMediaFeatures([
      { name: 'prefers-reduced-motion', value: 'reduce' },
    ]);

    const targetUrl = `${String(siteUrl).replace(/\/+$/, '')}/`;
    await page.goto(targetUrl, { waitUntil: 'load', timeout: TIMEOUT_MS });
    await page.waitForSelector('#live-badge[data-state="live"]', { timeout: TIMEOUT_MS });
    await page.waitForSelector('#board-body td.col-rank', { timeout: TIMEOUT_MS });
    await page.evaluate(() => document.fonts.ready);

    const standings = await page.$('#standings');
    if (!standings) {
      throw new Error('Standings section (#standings) not found on page');
    }

    const screenshot = await standings.screenshot({ type: 'png' });
    return screenshot instanceof Uint8Array ? screenshot : new Uint8Array(screenshot);
  } finally {
    await browser.close();
  }
}
