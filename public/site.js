/* Shared tournament site config and motion helpers */
const EVENT_DATE_TEXT = 'Date announced on Discord';
const DISCORD_INVITE_URL = 'https://discord.gg/chsefn';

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

  // Mobile navigation sheet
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
      }, 240);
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

  // Hero shutter & staggered scroll reveals
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const shutters = [...document.querySelectorAll('.shutter')];
  const reveals = [...document.querySelectorAll('[data-reveal]')];

  if (reduced || !('IntersectionObserver' in window)) {
    shutters.forEach((el) => el.classList.add('is-in'));
    reveals.forEach((el) => el.classList.add('is-in'));
  } else {
    // Trigger hero shutter shortly after first paint
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        shutters.forEach((el) => {
          const rect = el.getBoundingClientRect();
          if (rect.top < innerHeight * 1.1) el.classList.add('is-in');
        });
      });
    });

    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          entry.target.classList.add('is-in');
          io.unobserve(entry.target);
        }
      },
      { rootMargin: '0px 0px -6% 0px', threshold: 0.04 }
    );

    const observeAll = [...new Set([...shutters, ...reveals])];
    for (const el of observeAll) {
      const rect = el.getBoundingClientRect();
      if (rect.top < innerHeight * 0.96) {
        requestAnimationFrame(() => el.classList.add('is-in'));
      } else {
        io.observe(el);
      }
    }
  }

  // Ambient video playback: play only in view, pause and show poster under reduced motion
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const clips = [...document.querySelectorAll('video[data-ambient]')];
  if (clips.length) {
    const inView = new Set();
    const sync = (v) => {
      if (calm.matches) return;
      if (inView.has(v)) v.play().catch(() => {});
      else v.pause();
    };
    const settle = () => {
      for (const v of clips) {
        if (calm.matches) {
          v.removeAttribute('autoplay');
          v.pause();
          v.load();
        } else if (inView.has(v)) {
          v.play().catch(() => {});
        }
      }
    };
    if ('IntersectionObserver' in window) {
      const watch = new IntersectionObserver(
        (entries) => {
          for (const e of entries) {
            if (e.isIntersecting) inView.add(e.target);
            else inView.delete(e.target);
            sync(e.target);
          }
        },
        { threshold: 0.15 }
      );
      clips.forEach((v) => watch.observe(v));
    }
    settle();
    calm.addEventListener('change', settle);
  }
})();
