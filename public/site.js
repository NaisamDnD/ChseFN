/* Shared tournament site config and UI helpers */
const EVENT_DATE_TEXT = 'Date announced on Discord';
const DISCORD_INVITE_URL = 'https://discord.gg/A8E35Mv6HU';

window.CHSE_SITE = Object.freeze({
  EVENT_DATE_TEXT,
  DISCORD_INVITE_URL,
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
