'use client';
import { useEffect, useState } from 'react';
import { WEBINAR_LIVE_UNTIL } from './globalHeaderCss';

/** "Webinar" with a "Live Thu" tag until the session is over, then "Webinars" on its own. */
export default function WebinarNavLabel() {
  const [over, setOver] = useState(false);
  useEffect(() => setOver(Date.now() > Date.parse(WEBINAR_LIVE_UNTIL)), []);
  return over ? <>Webinars</> : <>Webinar <span className="gh-tag">Live Thu</span></>;
}
