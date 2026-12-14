// Shared attribution cookie for the main application (crazyrouter.com).
// Mintlify loads root-level custom JS on every page once per document.
//
// Visitors often reach the docs from Google, GitHub or an AI assistant and only
// then click through to the main site. The main app reads cr_attribution
// (Domain=.crazyrouter.com) to learn that original source; without it, and with
// links tagged utm_source=docs, the source was lost or replaced by "docs".
//
// - first_touch is written only when the cookie has none (or has one without
//   any source), so acquisition recorded elsewhere is never overwritten;
// - last_touch moves only on a real arrival (external referrer or tagged URL);
// - docs itself is recorded as entry_host/entry_tool, never as a source;
// - links to the main site carry entry_host/entry_tool/entry_path instead of
//   utm_* so the main app treats docs as the entry, not the source.
//
// Same cookie format as web/default/src/lib/tracking.js and
// image-nextjs/lib/media-attribution.ts. Never copy prompts, keys or arbitrary
// query parameters into it.
(() => {
  const COOKIE_NAME = 'cr_attribution';
  const COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24 * 90;
  const DOCS_HOST = 'docs.crazyrouter.com';
  const MAIN_HOST = 'crazyrouter.com';
  const ENTRY_TOOL = 'docs';
  const MAX_VALUE_LENGTH = 256;
  const QUERY_KEYS = [
    'utm_source',
    'utm_medium',
    'utm_campaign',
    'utm_content',
    'utm_term',
    'gclid',
    'gbraid',
    'wbraid',
    'msclkid',
  ];
  const SOURCE_KEYS = ['ref_source', 'landing_referrer', ...QUERY_KEYS];

  if (window.location.hostname.toLowerCase() !== DOCS_HOST) {
    return;
  }

  function bounded(value) {
    return String(value || '').trim().slice(0, MAX_VALUE_LENGTH);
  }

  function hasSource(touch) {
    return Boolean(touch) && SOURCE_KEYS.some((key) => touch[key]);
  }

  function hasAny(touch) {
    return Boolean(touch) && Object.keys(touch).length > 0;
  }

  function isOwnHost(host) {
    return host === MAIN_HOST || host.endsWith(`.${MAIN_HOST}`);
  }

  function buildCurrentTouch() {
    const touch = {
      landing_page: bounded(window.location.origin + window.location.pathname),
      entry_host: DOCS_HOST,
      entry_path: bounded(window.location.pathname),
      entry_tool: ENTRY_TOOL,
    };
    const params = new URLSearchParams(window.location.search);
    QUERY_KEYS.forEach((key) => {
      const value = bounded(params.get(key));
      if (value) {
        touch[key] = value;
      }
    });
    try {
      const referrer = document.referrer ? new URL(document.referrer) : null;
      if (referrer && !isOwnHost(referrer.hostname.toLowerCase())) {
        touch.landing_referrer = bounded(referrer.origin + referrer.pathname);
      }
    } catch {
      // an unparsable referrer carries no source
    }
    return touch;
  }

  function readCookie() {
    const prefix = `${COOKIE_NAME}=`;
    const raw = document.cookie
      .split('; ')
      .find((part) => part.startsWith(prefix));
    if (!raw) {
      return {};
    }
    try {
      const parsed = JSON.parse(decodeURIComponent(raw.slice(prefix.length)));
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  }

  function writeCookie(payload) {
    const secure = window.location.protocol === 'https:' ? '; Secure' : '';
    document.cookie = `${COOKIE_NAME}=${encodeURIComponent(
      JSON.stringify(payload)
    )}; Max-Age=${COOKIE_MAX_AGE_SECONDS}; Path=/; Domain=.${MAIN_HOST}; SameSite=Lax${secure}`;
  }

  function captureAttribution() {
    const current = buildCurrentTouch();
    const existing = readCookie();
    const existingFirst = existing.first_touch;
    const existingLast = existing.last_touch;

    let firstTouch = existingFirst;
    if (!hasSource(existingFirst) && (hasSource(current) || !hasAny(existingFirst))) {
      firstTouch = current;
    }
    const lastTouch =
      hasSource(current) || !hasAny(existingLast) ? current : existingLast;

    writeCookie({
      first_touch: firstTouch,
      last_touch: lastTouch,
      source_site: 'crazyrouter_docs',
      updated_at: new Date().toISOString(),
    });
  }

  // Links to the main site: docs is the entry, not the source.
  function retagMainSiteLink(anchor) {
    if (!anchor || !anchor.href) {
      return;
    }
    let url;
    try {
      url = new URL(anchor.href, window.location.href);
    } catch {
      return;
    }
    if (url.hostname.toLowerCase() !== MAIN_HOST) {
      return;
    }
    if (url.searchParams.get('utm_source') === ENTRY_TOOL) {
      url.searchParams.delete('utm_source');
      url.searchParams.delete('utm_medium');
    }
    url.searchParams.set('entry_host', DOCS_HOST);
    url.searchParams.set('entry_tool', ENTRY_TOOL);
    url.searchParams.set('entry_path', bounded(window.location.pathname));
    if (anchor.href !== url.toString()) {
      anchor.href = url.toString();
    }
  }

  function onNavigateIntent(event) {
    const target = event.target;
    const anchor =
      target && typeof target.closest === 'function' ? target.closest('a[href]') : null;
    retagMainSiteLink(anchor);
  }

  try {
    captureAttribution();
  } catch {
    // attribution must never break the docs
  }
  // Rewrite at the moment of navigation: Mintlify re-renders links on
  // client-side page changes, so a one-off pass over the DOM would miss them.
  ['mousedown', 'auxclick', 'keydown', 'touchstart'].forEach((type) => {
    document.addEventListener(type, onNavigateIntent, { capture: true, passive: true });
  });

  window.__crDocsAttribution = { captureAttribution, retagMainSiteLink };
})();
