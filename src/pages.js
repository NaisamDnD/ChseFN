import { EVENT, LIMITS, RULES, placementPointsFor } from './event.js';

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function ordinal(n) {
  const mod100 = n % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${n}th`;
  const mod10 = n % 10;
  if (mod10 === 1) return `${n}st`;
  if (mod10 === 2) return `${n}nd`;
  if (mod10 === 3) return `${n}rd`;
  return `${n}th`;
}

const lastScoredPlace = RULES.placementPoints[RULES.placementPoints.length - 1].to;

const TEMPLATE_VALUES = Object.freeze({
  eventName: EVENT.name,
  dateText: EVENT.dateText,
  dateLong: EVENT.dateLong,
  discordInviteUrl: EVENT.discordInviteUrl,
  region: EVENT.region,
  regionShort: EVENT.regionShort,
  teamFormat: EVENT.teamFormat,
  gameMode: EVENT.gameMode,
  mode: RULES.mode,
  maxTeams: String(RULES.maxTeams),
  maxPlayers: String(RULES.maxTeams * 2),
  games: String(RULES.games),
  pointsPerKill: String(RULES.pointsPerKill),
  maxScoredKillsPerGame: String(RULES.maxScoredKillsPerGame),
  maxKillPointsPerGame: String(RULES.pointsPerKill * RULES.maxScoredKillsPerGame),
  victoryPoints: String(placementPointsFor(1)),
  lastScoredPlaceOrdinal: ordinal(lastScoredPlace),
  teamNameMin: String(LIMITS.teamNameMin),
  teamNameMax: String(LIMITS.teamNameMax),
  epicNameMin: String(LIMITS.epicNameMin),
  epicNameMax: String(LIMITS.epicNameMax),
  discordMin: String(LIMITS.discordMin),
  discordMax: String(LIMITS.discordMax),
  discordInputMax: String(LIMITS.discordInputMax),
  placementMin: String(LIMITS.placementMin),
  placementMax: String(LIMITS.placementMax),
});

const SITE_HEAD = `<script>document.documentElement.classList.add('js');</script>
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Barlow:wght@400;500;600;700&family=Luckiest+Guy&display=swap" rel="stylesheet">
  <link rel="icon" type="image/png" href="/img/brand/kaani-cup-logo.png">
  <link rel="stylesheet" href="/style.css">`;

const SITE_SPRITE = `<svg xmlns="http://www.w3.org/2000/svg" class="sr-only" aria-hidden="true">
    <symbol id="ico-crown" viewBox="0 0 24 24" fill="currentColor">
      <path d="M3 18h18l-1.5-10-4.7 4L12 5l-2.8 7-4.7-4L3 18zm1 2.5h16a1 1 0 0 0 0-2H4a1 1 0 0 0 0 2z"/>
    </symbol>
    <symbol id="ico-crosshair" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="square">
      <circle cx="12" cy="12" r="7"/>
      <path d="M12 2v4M12 18v4M2 12h4M18 12h4"/>
      <circle cx="12" cy="12" r="1.5" fill="currentColor" stroke="none"/>
    </symbol>
    <symbol id="ico-bolt" viewBox="0 0 24 24" fill="currentColor">
      <path d="M13.5 2L4 13.5h6.5L9.5 22 20 10.5h-6.5L13.5 2z"/>
    </symbol>
    <symbol id="ico-trophy" viewBox="0 0 24 24" fill="currentColor">
      <path d="M18 4V3H6v1H3v4c0 2.5 1.8 4.5 4.2 4.9.8 1.4 2.1 2.4 3.8 2.7V19H8v2h8v-2h-3v-3.4c1.7-.3 3-1.3 3.8-2.7C19.2 12.5 21 10.5 21 8V4h-3zM5 8V6h1v4.7C5.4 10.1 5 9.1 5 8zm14 0c0 1.1-.4 2.1-1 2.7V6h1v2z"/>
    </symbol>
    <symbol id="ico-shield" viewBox="0 0 24 24" fill="currentColor">
      <path d="M12 2L4 5.5v6c0 5 3.4 9.6 8 10.9 4.6-1.3 8-5.9 8-10.9v-6L12 2zm0 3.2l5 2.2v4.1c0 3.5-2.2 6.8-5 7.9V5.2z"/>
    </symbol>
    <symbol id="ico-controller" viewBox="0 0 24 24" fill="currentColor">
      <path d="M6.5 6C3.5 6 2 8.7 2 12.2c0 2.6.9 5.3 2.7 5.8 1.4.4 2.6-.7 3.7-2h7.2c1.1 1.3 2.3 2.4 3.7 2 1.8-.5 2.7-3.2 2.7-5.8C22 8.7 20.5 6 17.5 6h-11zM7 9.5h1.5V11H10v1.5H8.5V14H7v-1.5H5.5V11H7V9.5zm8.75.75a1.25 1.25 0 1 1 0 2.5 1.25 1.25 0 0 1 0-2.5zm2.5 2a1.25 1.25 0 1 1 0 2.5 1.25 1.25 0 0 1 0-2.5z"/>
    </symbol>
    <symbol id="ico-discord" viewBox="0 0 24 24" fill="currentColor">
      <path d="M19.8 5.2A16.4 16.4 0 0 0 15.7 4l-.5 1a15 15 0 0 0-6.4 0l-.5-1a16.4 16.4 0 0 0-4.1 1.2C1.6 9.1.9 12.9 1.2 16.7a16.6 16.6 0 0 0 5 2.5l1-1.6a10.6 10.6 0 0 1-1.7-.8l.4-.3a11.7 11.7 0 0 0 10.2 0l.4.3c-.5.3-1.1.6-1.7.8l1 1.6a16.6 16.6 0 0 0 5-2.5c.4-4.4-.7-8.2-3-11.5zM8.7 14.4c-1 0-1.8-.9-1.8-2s.8-2 1.8-2 1.8.9 1.8 2-.8 2-1.8 2zm6.6 0c-1 0-1.8-.9-1.8-2s.8-2 1.8-2 1.8.9 1.8 2-.8 2-1.8 2z"/>
    </symbol>
    <symbol id="ico-menu" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="square">
      <path d="M4 6h16M4 12h16M4 18h16"/>
    </symbol>
    <symbol id="ico-close" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="square">
      <path d="M6 6l12 12M18 6L6 18"/>
    </symbol>
  </svg>`;

function brandLink({ lazy = false } = {}) {
  const loading = lazy ? ' loading="lazy" decoding="async"' : '';
  return `<a class="brand-link" href="/">
        <span class="brand-emblem" aria-hidden="true">
          <img src="/img/brand/kaani-cup-logo.webp" width="48" height="48"${loading} alt="">
        </span>
        <span class="brand-text">
          <span class="brand-wordmark">KAANI</span>
          <span class="brand-sub">Cup</span>
        </span>
      </a>`;
}

function renderHeader(page) {
  const isHome = page === 'home';
  const prefix = isHome ? '' : '/';
  const homeHref = isHome ? '#top' : '/';
  const homeCurrent = isHome ? ' aria-current="page"' : '';
  const registerCurrent = page === 'register' ? ' aria-current="page"' : '';
  const desktopCta = isHome
    ? `<a class="fn-btn fn-btn-yellow fn-btn-sm nav-cta-desktop" href="/register.html">
          <svg class="fn-icon" aria-hidden="true"><use href="#ico-controller"/></svg>
          <span>Register</span>
        </a>`
    : `<a class="fn-btn fn-btn-blue fn-btn-sm nav-cta-desktop" href="/#standings">
          <svg class="fn-icon" aria-hidden="true"><use href="#ico-trophy"/></svg>
          <span>Standings</span>
        </a>`;

  return `<nav class="site-nav" aria-label="Primary">
    <div class="nav-inner">
      ${brandLink()}

      <div class="nav-tabs" role="menubar">
        <a class="nav-tab" href="${homeHref}"${homeCurrent}>Home</a>
        <a class="nav-tab" href="${prefix}#standings">Standings</a>
        <a class="nav-tab" href="/register.html"${registerCurrent}>Register</a>
        <a class="nav-tab" href="${prefix}#rules">Rules</a>
      </div>

      <div class="nav-actions">
        ${desktopCta}
        <button type="button" class="fn-btn fn-btn-blue fn-btn-sm fn-btn-icon menu-toggle-btn" id="menu-toggle" aria-expanded="false" aria-controls="mobile-menu" aria-label="Open menu">
          <svg class="fn-icon" aria-hidden="true"><use href="#ico-menu"/></svg>
        </button>
      </div>
    </div>
  </nav>

  <div class="mobile-menu" id="mobile-menu" hidden>
    <div class="mobile-menu-top">
      ${brandLink()}
      <button type="button" class="fn-btn fn-btn-ghost fn-btn-sm fn-btn-icon" id="menu-close" aria-label="Close menu">
        <svg class="fn-icon" aria-hidden="true"><use href="#ico-close"/></svg>
      </button>
    </div>
    <div class="mobile-menu-list">
      <a href="${homeHref}"><span>Home</span></a>
      <a href="${prefix}#standings"><span>Standings</span></a>
      <a href="${prefix}#rules"><span>Rules &amp; Format</span></a>
      <a href="${prefix}#points"><span>Points Table</span></a>
      <a href="${prefix}#faq"><span>FAQ</span></a>
      <a href="/register.html" class="is-highlight"><span>Register Your Duo</span></a>
    </div>
    <p class="small-copy muted">{{dateText}}</p>
  </div>`;
}

function renderFooter(page) {
  const prefix = page === 'home' ? '' : '/';
  return `<footer class="site-footer">
    <div class="wrap">
      <div class="footer-grid">
        <div class="footer-brand">
          ${brandLink({ lazy: true })}
          <p>Community Fortnite {{teamFormat}} {{gameMode}} tournament hosted on {{region}} servers. {{maxTeams}} duo teams, {{games}} matches, live FNPR scoring.</p>
        </div>

        <div class="footer-links">
          <div class="footer-col">
            <span class="footer-col-title">Tournament</span>
            <a href="${prefix}#standings">Live Standings</a>
            <a href="${prefix}#rules">How It Works</a>
            <a href="${prefix}#points">Points &amp; Scoring</a>
            <a href="${prefix}#faq">FAQ</a>
          </div>
          <div class="footer-col">
            <span class="footer-col-title">Lobby</span>
            <a href="/register.html">Register Your Duo</a>
            <a href="{{discordInviteUrl}}" target="_blank" rel="noopener noreferrer">Discord Server</a>
            <a href="/admin.html">Admin Console</a>
          </div>
          <div class="footer-col">
            <span class="footer-col-title">Legal</span>
            <a href="/terms">Terms of Service</a>
            <a href="/privacy">Privacy Policy</a>
          </div>
        </div>
      </div>

      <div class="footer-bottom">
        <span>Not affiliated with or endorsed by Epic Games. Fortnite is a trademark of Epic Games, Inc.</span>
        <span>{{dateText}}</span>
      </div>
    </div>
  </footer>`;
}

export function renderPage(html) {
  const withPartials = html
    .replace(/<site-head><\/site-head>/g, () => SITE_HEAD)
    .replace(/<site-sprite><\/site-sprite>/g, () => SITE_SPRITE)
    .replace(
      /<site-header(?:\s+page="([^"]*)")?><\/site-header>/g,
      (_, page = 'legal') => renderHeader(page)
    )
    .replace(
      /<site-footer(?:\s+page="([^"]*)")?><\/site-footer>/g,
      (_, page = 'other') => renderFooter(page)
    );

  return withPartials.replace(/\{\{([a-zA-Z0-9_]+)\}\}/g, (_, key) => {
    if (!Object.hasOwn(TEMPLATE_VALUES, key)) {
      throw new Error(`Unknown template token: {{${key}}}`);
    }
    return escapeHtml(TEMPLATE_VALUES[key]);
  });
}

export async function renderHtmlResponse(response) {
  const contentType = response.headers.get('content-type') || '';
  if (response.status !== 200 || !contentType.includes('text/html')) {
    return response;
  }
  const rendered = renderPage(await response.text());
  const headers = new Headers(response.headers);
  headers.delete('content-length');
  headers.delete('etag');
  return new Response(rendered, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}
