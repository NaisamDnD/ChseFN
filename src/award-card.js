function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function awardCardHtml({ title, kicker, name, subtitle, skins, siteUrl }) {
  const base = String(siteUrl ?? '').replace(/\/+$/, '');
  const logoUrl = escapeHtml(`${base}/img/brand/kaani-cup-logo.png`);
  const fontWoff2 = escapeHtml(`${base}/fonts/BurbankBigCondensed-Black.woff2`);
  const fontOtf = escapeHtml(`${base}/fonts/BurbankBigCondensed-Black.otf`);

  const safeTitle = escapeHtml(title);
  const safeKicker = escapeHtml(kicker);
  const safeName = escapeHtml(name);

  const subtitleItems = (Array.isArray(subtitle) ? subtitle : [subtitle]).filter(
    (item) => item !== undefined && item !== null && String(item).length > 0
  );
  const subtitleHtml = subtitleItems
    .map((item) => `<span class="subtitle-item" dir="auto">${escapeHtml(item)}</span>`)
    .join('\n            <span class="subtitle-sep">&amp;</span>\n            ');

  const skinsHtml = (skins ?? [])
    .map(
      (skin) => `        <div class="skin-slot">
          <img class="skin-img" src="${escapeHtml(skin?.image ?? '')}" alt="${escapeHtml(skin?.name ?? '')}">
        </div>`
    )
    .join('\n');

  const nameLen = String(name ?? '').length;
  const nameFontSize = nameLen > 24 ? 46 : nameLen > 16 ? 56 : 66;

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Barlow:wght@500;600;700;800&family=Luckiest+Guy&display=swap" rel="stylesheet">
<style>
  @font-face {
    font-family: 'Burbank Big Condensed';
    src:
      url('${fontWoff2}') format('woff2'),
      url('${fontOtf}') format('opentype');
    font-weight: 900;
    font-style: normal;
    font-display: block;
  }

  * {
    box-sizing: border-box;
    margin: 0;
    padding: 0;
  }

  html, body {
    width: 1200px;
    height: 675px;
    overflow: hidden;
    background: #05060a;
    color: #ffffff;
    font-family: 'Barlow', system-ui, -apple-system, 'Segoe UI', sans-serif;
    -webkit-font-smoothing: antialiased;
  }

  .card {
    position: relative;
    width: 1200px;
    height: 675px;
    overflow: hidden;
    background:
      radial-gradient(ellipse 50% 28% at 50% 10%, rgba(255, 210, 31, 0.22) 0%, rgba(255, 210, 31, 0) 70%),
      radial-gradient(ellipse 62% 56% at 50% 50%, rgba(43, 107, 255, 0.44) 0%, rgba(22, 56, 156, 0.16) 46%, rgba(5, 6, 10, 0) 76%),
      radial-gradient(ellipse 86% 36% at 50% 96%, rgba(16, 36, 98, 0.36) 0%, rgba(5, 6, 10, 0) 70%),
      linear-gradient(180deg, #07080c 0%, #05060a 100%);
  }

  .beams {
    position: absolute;
    inset: 0;
    background:
      linear-gradient(
        118deg,
        transparent 0%,
        transparent 13%,
        rgba(43, 107, 255, 0.14) 13.2%,
        rgba(43, 107, 255, 0.02) 21%,
        transparent 21.2%,
        transparent 44%,
        rgba(72, 220, 255, 0.11) 44.2%,
        rgba(43, 107, 255, 0.03) 51%,
        transparent 51.2%,
        transparent 74%,
        rgba(43, 107, 255, 0.16) 74.2%,
        rgba(43, 107, 255, 0.03) 83%,
        transparent 83.2%,
        transparent 100%
      ),
      repeating-linear-gradient(
        90deg,
        rgba(255, 255, 255, 0.018) 0 1px,
        transparent 1px 60px
      );
    pointer-events: none;
  }

  .frame {
    position: absolute;
    inset: 16px;
    border: 1px solid rgba(92, 150, 255, 0.24);
    pointer-events: none;
    z-index: 8;
  }

  .frame::before,
  .frame::after {
    content: '';
    position: absolute;
    left: 0;
    right: 0;
    height: 2px;
    background: linear-gradient(
      90deg,
      transparent 0%,
      rgba(43, 107, 255, 0.78) 22%,
      rgba(255, 210, 31, 0.92) 50%,
      rgba(43, 107, 255, 0.78) 78%,
      transparent 100%
    );
  }

  .frame::before { top: -1px; }
  .frame::after { bottom: -1px; }

  .corner {
    position: absolute;
    width: 18px;
    height: 18px;
    border-color: #ffd21f;
    border-style: solid;
    pointer-events: none;
    z-index: 9;
  }

  .corner-tl { top: 15px; left: 15px; border-width: 3px 0 0 3px; }
  .corner-tr { top: 15px; right: 15px; border-width: 3px 3px 0 0; }
  .corner-bl { bottom: 15px; left: 15px; border-width: 0 0 3px 3px; }
  .corner-br { bottom: 15px; right: 15px; border-width: 0 3px 3px 0; }

  .brand-corner {
    position: absolute;
    top: 34px;
    left: 38px;
    z-index: 6;
  }

  .brand-logo {
    width: 92px;
    height: 92px;
    object-fit: contain;
    filter:
      drop-shadow(0 0 18px rgba(43, 107, 255, 0.5))
      drop-shadow(0 6px 14px rgba(0, 0, 0, 0.8));
  }

  .event-pill {
    position: absolute;
    top: 40px;
    right: 40px;
    z-index: 6;
    padding: 8px 18px;
    background: rgba(11, 13, 20, 0.88);
    border: 1px solid rgba(43, 107, 255, 0.55);
    border-left: 3px solid #ffd21f;
    transform: skewX(-11deg);
    box-shadow: 0 8px 20px rgba(0, 0, 0, 0.55);
  }

  .event-pill span {
    display: block;
    transform: skewX(11deg);
    font-family: 'Burbank Big Condensed', 'Luckiest Guy', Impact, 'Arial Narrow', sans-serif;
    font-weight: 900;
    font-size: 20px;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: #d5ddf0;
  }

  .event-pill strong {
    color: #ffd21f;
  }

  .header {
    position: absolute;
    top: 32px;
    left: 0;
    right: 0;
    z-index: 5;
    display: flex;
    flex-direction: column;
    align-items: center;
    text-align: center;
  }

  .kicker {
    display: inline-flex;
    align-items: center;
    gap: 12px;
    font-family: 'Barlow', sans-serif;
    font-weight: 800;
    font-size: 13px;
    letter-spacing: 0.28em;
    text-transform: uppercase;
    color: #8fb8ff;
    margin-bottom: 3px;
  }

  .kicker::before,
  .kicker::after {
    content: '';
    width: 48px;
    height: 1.5px;
    background: linear-gradient(90deg, transparent, rgba(255, 210, 31, 0.85));
  }

  .kicker::after {
    background: linear-gradient(90deg, rgba(255, 210, 31, 0.85), transparent);
  }

  .award-title {
    font-family: 'Burbank Big Condensed', 'Luckiest Guy', Impact, 'Arial Narrow', sans-serif;
    font-weight: 900;
    font-style: italic;
    font-size: 98px;
    line-height: 0.92;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    background: linear-gradient(180deg, #fff6c2 0%, #ffd21f 48%, #d98c00 100%);
    -webkit-background-clip: text;
    background-clip: text;
    -webkit-text-fill-color: transparent;
    filter:
      drop-shadow(0 5px 0 #4d2e00)
      drop-shadow(0 12px 26px rgba(0, 0, 0, 0.85))
      drop-shadow(0 0 34px rgba(255, 210, 31, 0.36));
    padding: 0 20px;
  }

  .stage {
    position: absolute;
    top: 130px;
    left: 0;
    right: 0;
    height: 396px;
    z-index: 3;
    display: flex;
    align-items: flex-end;
    justify-content: center;
  }

  .stage-aura {
    position: absolute;
    left: 50%;
    top: 50%;
    transform: translate(-50%, -50%);
    width: 680px;
    height: 320px;
    border-radius: 50%;
    background:
      radial-gradient(ellipse at center, rgba(255, 210, 31, 0.14) 0%, rgba(72, 220, 255, 0.22) 26%, rgba(43, 107, 255, 0.24) 48%, transparent 74%);
    filter: blur(8px);
    pointer-events: none;
  }

  .stage-diamond {
    position: absolute;
    left: 50%;
    top: 56%;
    width: 276px;
    height: 276px;
    transform: translate(-50%, -50%) rotate(45deg);
    border: 1.5px solid rgba(255, 210, 31, 0.24);
    box-shadow:
      inset 0 0 42px rgba(43, 107, 255, 0.24),
      0 0 42px rgba(43, 107, 255, 0.18);
    background: linear-gradient(135deg, rgba(43, 107, 255, 0.12) 0%, rgba(255, 210, 31, 0.06) 100%);
    pointer-events: none;
  }

  .skin-lineup {
    position: relative;
    z-index: 2;
    display: flex;
    align-items: flex-end;
    justify-content: center;
  }

  .skin-slot {
    position: relative;
    width: 356px;
    height: 392px;
    margin: 0 -32px;
    display: flex;
    align-items: flex-end;
    justify-content: center;
  }

  .skin-slot:only-child {
    width: 380px;
    height: 368px;
    margin: 0 0 12px;
  }

  .skin-img {
    position: relative;
    z-index: 2;
    width: 100%;
    height: 100%;
    object-fit: contain;
    object-position: center bottom;
    filter:
      drop-shadow(0 18px 28px rgba(0, 0, 0, 0.92))
      drop-shadow(0 0 24px rgba(43, 107, 255, 0.3));
    -webkit-mask-image: linear-gradient(to bottom, #000000 0%, #000000 84%, transparent 100%);
    mask-image: linear-gradient(to bottom, #000000 0%, #000000 84%, transparent 100%);
  }

  .nameplate-wrap {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 34px;
    z-index: 7;
    display: flex;
    justify-content: center;
  }

  .nameplate {
    position: relative;
    min-width: 740px;
    max-width: 1040px;
    padding: 16px 56px 18px;
    background: linear-gradient(180deg, rgba(16, 21, 36, 0.95) 0%, rgba(7, 9, 15, 0.99) 100%);
    border: 1.5px solid rgba(92, 150, 255, 0.5);
    border-top: 3px solid #ffd21f;
    border-radius: 2px;
    transform: skewX(-9deg);
    box-shadow:
      0 20px 48px rgba(0, 0, 0, 0.88),
      0 0 36px rgba(43, 107, 255, 0.26),
      inset 0 1px 0 rgba(255, 245, 196, 0.35);
    text-align: center;
  }

  .nameplate-inner {
    transform: skewX(9deg);
  }

  .award-name {
    font-family: 'Burbank Big Condensed', 'Luckiest Guy', Impact, 'Arial Narrow', sans-serif;
    font-weight: 900;
    font-style: italic;
    font-size: ${nameFontSize}px;
    line-height: 1.02;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    color: #ffffff;
    text-shadow:
      0 4px 0 #05060a,
      0 0 28px rgba(43, 107, 255, 0.38);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .subtitle-row {
    margin-top: 7px;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 18px;
    font-family: 'Barlow', sans-serif;
    font-weight: 700;
    font-size: 23px;
    letter-spacing: 0.09em;
    text-transform: uppercase;
    color: #d5ddf0;
  }

  .subtitle-item {
    color: #f4f7ff;
    text-shadow: 0 2px 8px rgba(0, 0, 0, 0.8);
  }

  .subtitle-sep {
    color: #ffd21f;
    font-weight: 800;
    font-size: 20px;
  }
</style>
</head>
<body>
  <div class="card">
    <div class="beams"></div>
    <div class="frame"></div>
    <div class="corner corner-tl"></div>
    <div class="corner corner-tr"></div>
    <div class="corner corner-bl"></div>
    <div class="corner corner-br"></div>

    <div class="brand-corner">
      <img class="brand-logo" src="${logoUrl}" alt="Kaani Cup">
    </div>

    <div class="event-pill">
      <span><strong>KAANI CUP</strong> · DUOS RELOAD</span>
    </div>

    <header class="header">
      <div class="kicker">${safeKicker}</div>
      <h1 class="award-title">${safeTitle}</h1>
    </header>

    <section class="stage" aria-label="${safeTitle} outfits">
      <div class="stage-aura"></div>
      <div class="stage-diamond"></div>
      <div class="skin-lineup">
${skinsHtml}
      </div>
    </section>

    <div class="nameplate-wrap">
      <div class="nameplate">
        <div class="nameplate-inner">
          <div class="award-name" dir="auto">${safeName}</div>
          <div class="subtitle-row">
            ${subtitleHtml}
          </div>
        </div>
      </div>
    </div>
  </div>
</body>
</html>`;
}
