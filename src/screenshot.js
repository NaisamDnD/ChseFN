import puppeteer from '@cloudflare/puppeteer';

// Tall enough that #standings fits without scrolling; scrolling shifts the element clip under the sticky nav.
const STANDINGS_VIEWPORT = { width: 1280, height: 3000, deviceScaleFactor: 1 };
const CARD_VIEWPORT = { width: 1200, height: 675, deviceScaleFactor: 1 };
const TIMEOUT_MS = 20000;

export async function captureGameScreenshots(
  browserBinding,
  siteUrl,
  { cards = [] } = {}
) {
  if (!browserBinding) {
    throw new Error('Browser Rendering binding (BROWSER) is not configured');
  }
  if (!siteUrl) {
    throw new Error('PUBLIC_SITE_URL is not configured');
  }

  // Launch once per save so final-game standings + award cards avoid Cloudflare's rapid-launch rate limit.
  const browser = await puppeteer.launch(browserBinding);
  try {
    const page = await browser.newPage();
    await page.setViewport(STANDINGS_VIEWPORT);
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

    const standingsEl = await page.$('#standings');
    if (!standingsEl) {
      throw new Error('Standings section (#standings) not found on page');
    }

    const standingsBuf = await standingsEl.screenshot({ type: 'png' });
    const standings =
      standingsBuf instanceof Uint8Array ? standingsBuf : new Uint8Array(standingsBuf);

    const cardPngs = [];
    for (const cardHtml of cards) {
      const cardPage = await browser.newPage();
      try {
        await cardPage.setViewport(CARD_VIEWPORT);
        await cardPage.setContent(cardHtml, { waitUntil: 'load', timeout: TIMEOUT_MS });
        await cardPage.evaluate(async () => {
          await Promise.all(
            Array.from(document.images).map((img) =>
              img.complete
                ? Promise.resolve()
                : new Promise((resolve) => {
                    img.addEventListener('load', resolve, { once: true });
                    img.addEventListener('error', resolve, { once: true });
                  })
            )
          );
          await document.fonts.ready;
        });
        const cardBuf = await cardPage.screenshot({ type: 'png' });
        cardPngs.push(cardBuf instanceof Uint8Array ? cardBuf : new Uint8Array(cardBuf));
      } finally {
        await cardPage.close();
      }
    }

    return { standings, cards: cardPngs };
  } finally {
    await browser.close();
  }
}
