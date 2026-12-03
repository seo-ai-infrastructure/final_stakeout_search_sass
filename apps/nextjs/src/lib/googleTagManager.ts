/**
 * The site's Google tag (Tag Manager container). RULE: every page of the site carries it exactly once,
 * first thing in <head>. Pages rendered by the app get it from the root layout; a static page under
 * public/ carries Google's snippet itself (tests/googleTagManager.test.ts fails when a new one
 * forgets it, or carries it twice).
 *
 * The only pages without it are the ones whose address carries a private token or that are shown
 * under an agency's own name: shared reports and briefs, prospect pages, embeds, password links and
 * the sign-in an app sends its person through. On an agency's own domain nothing loads at all.
 */
export const GTM_ID = 'GTM-TMSKZHN8';
/** Paths the tag stays off (prefix match). Static pages listed here are exempt from the test too. */
export const GTM_OFF = ['/share', '/prospect', '/embed', '/set-password', '/oauth', '/reports/', '/report-inspection'];

/** Google's snippet as given, loaded only on our own address and off the private paths. */
export const gtmInline = () =>
  `(function(){var h=location.hostname,p=location.pathname,off=${JSON.stringify(GTM_OFF)};` +
  `if(!/(^|\\.)stakeoutsearch\\.com$/.test(h))return;for(var i=0;i<off.length;i++)if(p.indexOf(off[i])===0)return;` +
  `var s=document.createElement('script');s.async=true;s.src='https://www.googletagmanager.com/gtm.js?id=${GTM_ID}';document.head.appendChild(s);` +
  `window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}window.gtag=window.gtag||gtag;gtag('js',new Date());})();`;
