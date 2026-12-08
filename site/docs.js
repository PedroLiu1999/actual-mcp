// 1. Dark Mode Toggle (shared storage key with landing page)
(() => {
  const STORAGE_KEY = 'color-scheme';
  const meta = document.querySelector('meta[name="color-scheme"]');
  const toggleBtn = document.getElementById('theme-toggle');
  if (!meta || !toggleBtn) return;

  const getStored = () => {
    try {
      const val = localStorage.getItem(STORAGE_KEY);
      return val === 'light' || val === 'dark' ? val : null;
    } catch {
      return null;
    }
  };

  const getSystemScheme = () =>
    window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';

  const applyScheme = (stored) => {
    meta.content = stored ?? 'light dark';
  };

  toggleBtn.addEventListener('click', () => {
    const system = getSystemScheme();
    const currentRendered = getStored() ?? system;
    const target = currentRendered === 'dark' ? 'light' : 'dark';

    try {
      if (target === system) {
        localStorage.removeItem(STORAGE_KEY);
        applyScheme(null);
      } else {
        localStorage.setItem(STORAGE_KEY, target);
        applyScheme(target);
      }
    } catch {
      applyScheme(target === system ? null : target);
    }
  });

  window.addEventListener('storage', (event) => {
    if (event.key === STORAGE_KEY) {
      applyScheme(event.newValue === 'light' || event.newValue === 'dark' ? event.newValue : null);
    }
  });
})();

// 2. Mobile docs menu collapse on narrow viewports
(() => {
  const details = document.querySelector('.docs-mobile-nav');
  if (!details) return;
  const mq = window.matchMedia('(min-width: 900px)');
  const sync = () => {
    details.open = mq.matches;
  };
  sync();
  mq.addEventListener('change', sync);
})();

// 3. Copy buttons for docs code blocks
(() => {
  const buttons = document.querySelectorAll('[data-copy-code]');
  for (const btn of buttons) {
    let timer;
    btn.addEventListener('click', async () => {
      const code = btn.closest('.docs-codeblock')?.querySelector('pre code')?.textContent ?? '';
      let ok = false;
      try {
        await navigator.clipboard.writeText(code);
        ok = true;
      } catch {
        ok = false;
      }
      clearTimeout(timer);
      btn.textContent = ok ? 'Copied' : 'Copy failed';
      timer = setTimeout(() => {
        btn.textContent = 'Copy';
      }, 1800);
    });
  }
})();
