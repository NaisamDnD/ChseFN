const DEFAULT_POLL_MS = 5000;

export function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = String(text);
  return node;
}

export function svgUse(id, className = 'fn-icon') {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', className);
  svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  use.setAttribute('href', `#${id}`);
  svg.appendChild(use);
  return svg;
}

export function appendDuoNames(container, names) {
  container.setAttribute('dir', 'auto');
  names.forEach((name, idx) => {
    if (idx > 0) container.append(' & ');
    const span = el('span', '', name);
    span.setAttribute('dir', 'auto');
    container.appendChild(span);
  });
  return container;
}

export function setStatus(node, text, kind = '') {
  node.replaceChildren();
  node.className = kind ? `status-msg ${kind}` : 'status-msg';
  if (text) node.appendChild(el('span', '', text));
}

export function createPoller({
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

function initMobileMenu() {
  const menuBtn = document.getElementById('menu-toggle');
  const menuSheet = document.getElementById('mobile-menu');
  const menuClose = document.getElementById('menu-close');
  if (!menuBtn || !menuSheet) return;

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
    // Match the 0.2s drawer fade-out transition before setting [hidden].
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

function initScrollSpy() {
  const spyTabs = [...document.querySelectorAll('.nav-tab[href^="#"]')]
    .map((tab) => ({ tab, target: document.querySelector(tab.getAttribute('href')) }))
    .filter(({ target }) => target);
  if (!spyTabs.length) return;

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

function initScrollReveals() {
  const reveals = [...document.querySelectorAll('[data-reveal]')];
  if (!reveals.length) return;

  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reduced || !('IntersectionObserver' in window)) {
    reveals.forEach((node) => node.classList.add('is-in'));
    return;
  }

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

  for (const node of reveals) {
    if (node.getBoundingClientRect().top < innerHeight * 0.96) {
      node.classList.add('is-in');
    } else {
      io.observe(node);
    }
  }
}

initMobileMenu();
initScrollSpy();
initScrollReveals();
