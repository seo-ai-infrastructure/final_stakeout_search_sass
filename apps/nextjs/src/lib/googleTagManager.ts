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
/**
 * The Google Ads tag, loaded beside Tag Manager on the same pages. It sits in its own group
 * ("ads"), so it hears only the conversions sent to it by name (lib/ga.ts: purchase, sign_up,
 * generate_lead), never the analytics events, and a sale reaches it once with its bidding value.
 */
export const ADS_ID = 'GTM-K9MDGZ5L';
export const ADS_GROUP = 'ads';
/** The Purchase conversion in Google Ads (its tag ID and label): every paid checkout is sent to it once. Empty: not set up yet, nothing is sent. */
export const ADS_PURCHASE: string = '';
/** The Sign-up and Submit lead form conversions in Google Ads. */
export const ADS_SIGN_UP: string = '';
export const ADS_LEAD: string = '';
/** Paths the tag stays off (prefix match). Static pages listed here are exempt from the test too. */
export const GTM_OFF = ['/share', '/prospect', '/embed', '/set-password', '/oauth', '/reports/', '/report-inspection'];

/** Google's snippet as given, loaded only on our own address and off the private paths. */
export const gtmInline = () =>
  `(function(){var h=location.hostname,p=location.pathname,off=${JSON.stringify(GTM_OFF)};` +
  `if(/^\\/pocket-test\\/[A-Za-z0-9_-]{20,64}\\/?$/.test(p)||(p==='/pocket-test/audit'&&location.search.indexOf('paid=')>=0))return;` +
  `if(!/(^|\\.)stakeoutsearch\\.com$/.test(h))return;for(var i=0;i<off.length;i++)if(p.indexOf(off[i])===0)return;` +
  `window.dataLayer=window.dataLayer||[];(function(){dataLayer.push(arguments);})('set','allow_ad_personalization_signals',false);` +
  `var s=document.createElement('script');s.async=true;s.src='https://www.googletagmanager.com/gtm.js?id=${GTM_ID}';document.head.appendChild(s);` +
  `window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}window.gtag=window.gtag||gtag;gtag('js',new Date());` +
  `gtag('config','${ADS_ID}',{groups:'${ADS_GROUP}',allow_enhanced_conversions:true,allow_ad_personalization_signals:false});var a=document.createElement('script');a.async=true;a.src='https://www.googletagmanager.com/gtag/js?id=${ADS_ID}';document.head.appendChild(a);})();`;
