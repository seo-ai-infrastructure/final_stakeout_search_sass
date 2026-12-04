/**
 * The one header every public page wears. Its styles live here as plain CSS, under their own
 * `gh-` names, so the same header can be dropped into the static pages in public/ (the Wall of
 * Shame, the webinar page, the agency page) without Tailwind or any page's own stylesheet.
 */
export const GLOBAL_HEADER_CSS = `
html{scroll-padding-top:76px}
.gh{position:sticky;top:0;z-index:40;background:rgba(6,8,12,.92);-webkit-backdrop-filter:blur(10px);backdrop-filter:blur(10px);border-bottom:1px solid #1b2431;font-family:Inter,system-ui,-apple-system,"Segoe UI",sans-serif;line-height:1.4;text-align:left}
.gh *{box-sizing:border-box}
.gh a{text-decoration:none}
.gh-in{max-width:1280px;margin:0 auto;padding:8px 32px;display:flex;align-items:center;justify-content:space-between;gap:16px}
.gh-logo{display:flex;align-items:center;gap:10px;color:#eef2f7}
.gh-logo img{width:40px;height:40px;display:block}
.gh-logo span{font-family:"IBM Plex Sans Condensed","IBM Plex Sans",Inter,system-ui,sans-serif;font-size:18px;font-weight:600;letter-spacing:.01em;white-space:nowrap;color:#eef2f7}
.gh-nav,.gh-side{display:flex;align-items:center;gap:4px}
.gh-l{display:inline-flex;align-items:center;gap:8px;min-height:44px;padding:0 12px;border-radius:8px;font-size:14px;font-weight:400;color:#9aa7b8;white-space:nowrap}
.gh-l:hover,.gh-l[aria-current="page"]{color:#fff}
.gh-s{display:inline-flex;align-items:center;min-height:44px;padding:0 12px;border-radius:8px;font-size:14px;font-weight:500;color:#eef2f7;white-space:nowrap}
.gh-s:hover{background:#111823;color:#fff}
.gh-tag{font-size:11px;font-weight:700;line-height:1;padding:4px 7px;border-radius:999px;background:#facc15;color:#1a1400;white-space:nowrap}
.gh-cta{display:inline-flex;align-items:center;justify-content:center;min-height:44px;padding:0 18px;border-radius:10px;font-size:14px;font-weight:700;background:#FF6A28;color:#1a0d05;white-space:nowrap}
.gh-cta:hover{background:#ff7b40;color:#1a0d05}
.gh a:focus-visible,.gh summary:focus-visible{outline:2px solid #ffb08a;outline-offset:2px}
.gh-m{display:none}
.gh-m>summary{list-style:none;width:44px;height:44px;display:inline-flex;align-items:center;justify-content:center;border-radius:10px;border:1px solid #1b2431;background:#0c1118;color:#eef2f7;cursor:pointer}
.gh-m>summary::-webkit-details-marker{display:none}
.gh-m[open] .gh-open,.gh-m:not([open]) .gh-close{display:none}
.gh-menu{position:absolute;left:0;right:0;top:100%;background:#0a0e14;border-top:1px solid #1b2431;border-bottom:1px solid #1b2431;box-shadow:0 18px 30px rgba(0,0,0,.5);max-height:calc(100vh - 64px);overflow-y:auto}
.gh-row{display:flex;align-items:center;justify-content:space-between;gap:10px;min-height:52px;padding:0 16px;border-bottom:1px solid #141c27;font-size:16px;font-weight:500;color:#eef2f7}
.gh-row>span{display:inline-flex;align-items:center;gap:10px}
.gh-row.gh-q{color:#9aa7b8}
.gh-foot{padding:14px 16px 16px;display:flex;flex-direction:column}
.gh-foot .gh-cta{min-height:48px;border-radius:12px;font-size:16px}
.gh-foot>*{width:100%;justify-content:center;text-align:center;min-height:48px}
@media (max-width:1020px){.gh-in{padding:8px 12px 8px 16px}.gh-wide{display:none!important}.gh-m{display:block}.gh-logo img{width:36px;height:36px}.gh-logo span{font-size:16px}}
`;

/** Where the header's links go, in order. `quiet` ones show only in the phone menu. */
export const GLOBAL_HEADER_LINKS: { href: string; label: string; key: string; quiet?: boolean }[] = [
  { key: 'webinar', href: '/webinars', label: 'Webinar' },
  { key: 'wall', href: '/wall-of-shame', label: 'Wall of Shame' },
  { key: 'integrity', href: '/device-integrity', label: 'Device Integrity' },
  { key: 'pricing', href: '/pricing', label: 'Pricing' },
  { key: 'intelligence', href: '/intelligence', label: 'Intelligence' },
  { key: 'lab', href: '/lab', label: 'Test Lab' },
  { key: 'demo', href: '/demo', label: 'Live demo', quiet: true },
  { key: 'truth', href: '/truth', label: 'The truth about grids', quiet: true },
];
/** When the first webinar is over: the "Live Thu" tag comes off and the link reads "Webinars". */
export const WEBINAR_LIVE_UNTIL = '2026-12-03T15:30:00-05:00';
