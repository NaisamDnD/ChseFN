/* Shared tournament site config and UI helpers */
const EVENT_DATE_TEXT = 'Fri 18 Dec 2026';
const DISCORD_INVITE_URL = 'https://discord.gg/A8E35Mv6HU';
const DEFAULT_POLL_MS = 5000;

function createPoller({
  url = '/api/leaderboard',
  fetcher,
  intervalMs = DEFAULT_POLL_MS,
  onData,
  onStatus,
  onError,
} = {}) {
  let timerId = null;
  let stopped = false;
  let inFlight = false;
  let queued = false;
  let currentPromise = null;

  function clearTimer() {
    if (timerId !== null) {
      clearTimeout(timerId);
      timerId = null;
    }
  }

  function scheduleNext() {
    clearTimer();
    if (stopped || document.hidden) return;
    timerId = setTimeout(() => {
      timerId = null;
      poll();
    }, intervalMs);
  }

  async function runFetch() {
    if (fetcher) return fetcher();
    const res = await fetch(url, { cache: 'no-store' });
    if (!res.ok) {
      const err = new Error(`Request failed (${res.status})`);
      err.status = res.status;
      throw err;
    }
    return res.json();
  }

  function poll() {
    if (stopped) return Promise.resolve();
    clearTimer();
    if (inFlight) {
      queued = true;
      return currentPromise;
    }
    inFlight = true;
    currentPromise = (async () => {
      try {
        const data = await runFetch();
        if (stopped) return;
        if (onStatus) onStatus(true);
        if (onData) onData(data);
      } catch (err) {
        if (stopped) return;
        if (onStatus) onStatus(false);
        if (onError) onError(err);
      } finally {
        inFlight = false;
        if (!stopped && queued) {
          queued = false;
          return poll();
        }
        scheduleNext();
      }
    })();
    return currentPromise;
  }

  function onVisibilityChange() {
    if (stopped) return;
    if (document.hidden) {
      clearTimer();
    } else {
      poll();
    }
  }

  document.addEventListener('visibilitychange', onVisibilityChange);

  if (!document.hidden) {
    poll();
  }

  return {
    refresh() {
      return poll();
    },
    stop() {
      stopped = true;
      clearTimer();
      document.removeEventListener('visibilitychange', onVisibilityChange);
    },
  };
}

window.CHSE_SITE = Object.freeze({
  EVENT_DATE_TEXT,
  DISCORD_INVITE_URL,
  createPoller,
});

(() => {
  // Populate shared event date text and Discord links
  document.querySelectorAll('[data-event-date]').forEach((node) => {
    node.textContent = EVENT_DATE_TEXT;
  });
  document.querySelectorAll('[data-discord-link]').forEach((link) => {
    link.setAttribute('href', DISCORD_INVITE_URL);
    if (!link.getAttribute('target')) {
      link.setAttribute('target', '_blank');
      link.setAttribute('rel', 'noopener noreferrer');
    }
  });

  // Mobile navigation drawer
  const menuBtn = document.getElementById('menu-toggle');
  const menuSheet = document.getElementById('mobile-menu');
  const menuClose = document.getElementById('menu-close');
  if (menuBtn && menuSheet) {
    const openMenu = () => {
      menuSheet.hidden = false;
      requestAnimationFrame(() => menuSheet.classList.add('is-open'));
      menuBtn.setAttribute('aria-expanded', 'true');
      document.body.style.overflow = 'hidden';
      if (menuClose) menuClose.focus();
    };
    const closeMenu = () => {
      menuSheet.classList.remove('is-open');
      menuBtn.setAttribute('aria-expanded', 'false');
      document.body.style.overflow = '';
      setTimeout(() => {
        if (!menuSheet.classList.contains('is-open')) menuSheet.hidden = true;
      }, 220);
      menuBtn.focus();
    };
    menuBtn.addEventListener('click', () => {
      if (menuBtn.getAttribute('aria-expanded') === 'true') closeMenu();
      else openMenu();
    });
    if (menuClose) menuClose.addEventListener('click', closeMenu);
    menuSheet.querySelectorAll('a').forEach((a) => {
      a.addEventListener('click', closeMenu);
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && menuBtn.getAttribute('aria-expanded') === 'true') {
        closeMenu();
      }
    });
  }

  // Highlight the nav tab for the section currently in view
  const spyTabs = [...document.querySelectorAll('.nav-tab[href^="#"]')]
    .map((tab) => ({ tab, target: document.querySelector(tab.getAttribute('href')) }))
    .filter(({ target }) => target);
  if (spyTabs.length) {
    const updateActiveTab = () => {
      const line = innerHeight * 0.3;
      let active = spyTabs[0];
      for (const entry of spyTabs) {
        if (entry.target.getBoundingClientRect().top <= line) active = entry;
      }
      for (const { tab } of spyTabs) {
        if (tab === active.tab) tab.setAttribute('aria-current', 'page');
        else tab.removeAttribute('aria-current');
      }
    };
    addEventListener('scroll', updateActiveTab, { passive: true });
    updateActiveTab();
  }

  // Subtle scroll reveals (honors prefers-reduced-motion)
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const reveals = [...document.querySelectorAll('[data-reveal]')];
  if (reveals.length) {
    if (reduced || !('IntersectionObserver' in window)) {
      reveals.forEach((el) => el.classList.add('is-in'));
    } else {
      const io = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            if (!entry.isIntersecting) continue;
            entry.target.classList.add('is-in');
            io.unobserve(entry.target);
          }
        },
        { rootMargin: '0px 0px -4% 0px', threshold: 0.04 }
      );
      for (const el of reveals) {
        const rect = el.getBoundingClientRect();
        if (rect.top < innerHeight * 0.96) {
          el.classList.add('is-in');
        } else {
          io.observe(el);
        }
      }
    }
  }
})();
