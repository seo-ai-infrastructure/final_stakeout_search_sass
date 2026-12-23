'use client';
import { useEffect, useRef, useState } from 'react';
import { Building2, Check, MapPin, Search, X } from 'lucide-react';
import { coordinatePair, googleIdHelp, keywordsForSetup, type Place } from './businessRules';
import type { Site } from './plan';
import 'leaflet/dist/leaflet.css';
import s from './builder.module.css';

export async function businessRequest(
  workspaceKey: string,
  payload: Record<string, unknown>,
  signal?: AbortSignal,
) {
  const res = await fetch('/api/map-builder/business', {
    method: 'POST',
    headers: { 'X-Scan-Workspace': workspaceKey, 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    redirect: 'error',
    signal,
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Unable to complete this request.');
  return data;
}

function PinPicker({ place, change }: { place: Place; change: (p: Place) => void }) {
  const node = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  const pin = useRef(place);
  pin.current = place;
  useEffect(() => {
    let closed = false;
    let cleanup = () => {};
    import('leaflet')
      .then((L) => {
        if (closed || !node.current) return;
        const center = pin.current;
        const map = L.map(node.current, {
          preferCanvas: true,
          attributionControl: false,
          scrollWheelZoom: false,
        }).setView(
          [center.lat, center.lng],
          ['city', 'postcode', 'state', 'county'].includes(center.kind) ? 12 : 17,
        );
        L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19 })
          .on('tileerror', () => setFailed(true))
          .on('tileload', () => setFailed(false))
          .addTo(map);
        const marker = L.circleMarker([center.lat, center.lng], {
          radius: 9,
          weight: 3,
          color: 'white',
          fillColor: '#de2529',
          fillOpacity: 1,
          interactive: false,
        }).addTo(map);
        map.on('click', ({ latlng }) => {
          const { lat, lng } = latlng.wrap();
          marker.setLatLng([lat, lng]);
          change({ ...pin.current, lat: +lat.toFixed(6), lng: +lng.toFixed(6), kind: 'Adjusted pin' });
        });
        const resize = new ResizeObserver(() => map.invalidateSize());
        resize.observe(node.current);
        cleanup = () => {
          resize.disconnect();
          map.remove();
        };
      })
      .catch(() => setFailed(true));
    return () => {
      closed = true;
      cleanup();
    };
  }, [change]);
  return (
    <>
      <div className={s.pinPicker} ref={node} aria-label="Tap map to move the business pin" />
      <div className={s.pinCredit}>
        <span>
          {place.lat.toFixed(6)}, {place.lng.toFixed(6)}
        </span>
        <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">
          © OpenStreetMap
        </a>
      </div>
      <p>
        {failed
          ? 'Street map unavailable. Confirm the coordinates or try a new search.'
          : 'Tap the map to move the pin to the business entrance.'}
      </p>
    </>
  );
}

export function NewBusiness({
  workspaceKey,
  close,
  saved,
}: {
  workspaceKey: string;
  close: () => void;
  saved: (site: Site) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState(''),
    [domain, setDomain] = useState(''),
    [kgmid, setId] = useState(''),
    [keywords, setKeywords] = useState('');
  const [query, setQuery] = useState(''),
    [places, results] = useState<Place[]>([]),
    [place, select] = useState<Place | null>(null);
  const [busy, setBusy] = useState<'search' | 'save' | null>(null),
    [error, report] = useState('');
  const lock = useRef(false);
  useEffect(() => {
    const d = ref.current!;
    d.showModal();
    return () => d.close();
  }, []);
  async function search() {
    if (lock.current || !query.trim()) return;
    report('');
    results([]);
    select(null);
    const pair = coordinatePair(query);
    if (pair) {
      select(pair);
      return;
    }
    lock.current = true;
    setBusy('search');
    try {
      const { places } = await businessRequest(workspaceKey, { action: 'search', query });
      if (!places?.length)
        report('No matches. Try a full street address with city and state, or enter coordinates.');
      else results(places);
    } catch (e) {
      report(e instanceof Error ? e.message : 'Address search unavailable.');
    } finally {
      lock.current = false;
      setBusy(null);
    }
  }
  async function save() {
    if (lock.current) return;
    report('');
    if (!place) {
      report('Choose an address or coordinates first.');
      return;
    }
    const list = keywordsForSetup(keywords);
    if (!name.trim() || !list.length) {
      report('Enter a business name and at least one keyword.');
      return;
    }
    if (list.length > 50 || list.some((t) => t.length > 120)) {
      report('Save up to 50 keywords of 120 characters each.');
      return;
    }
    lock.current = true;
    setBusy('save');
    try {
      const { business } = await businessRequest(workspaceKey, {
        action: 'create',
        name: name.trim(),
        domain: domain.trim(),
        kgmid: kgmid.trim(),
        keywords: list,
        centerLat: place.lat,
        centerLng: place.lng,
        centerLabel: place.label,
      });
      if (!business?.id) throw Error('Save could not be confirmed. Check your saved locations.');
      saved(business);
    } catch (e) {
      report(e instanceof Error ? e.message : 'Check your saved locations and try again.');
    } finally {
      lock.current = false;
      setBusy(null);
    }
  }
  return (
    <dialog
      className={s.dialog + ' ' + s.newDialog}
      aria-labelledby="new-business-title"
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
    >
      <h2 id="new-business-title">
        <span>
          <Building2 /> New business
        </span>
        <button type="button" aria-label="Close new business" disabled={!!busy} onClick={close}>
          <X />
        </button>
      </h2>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <div className={s.fields}>
          <fieldset disabled={!!busy}>
            <label>
              Business name
              <input
                autoFocus
                required
                maxLength={120}
                autoComplete="off"
                placeholder="Name as it appears on Google"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <label>
              Website or domain <small>Optional</small>
              <input
                type="text"
                maxLength={300}
                inputMode="url"
                autoCapitalize="none"
                spellCheck={false}
                placeholder="example.com"
                value={domain}
                onChange={(e) => setDomain(e.target.value)}
              />
            </label>
            <label>
              Google ID (KGMID)
              <input
                required
                type="text"
                autoCapitalize="none"
                maxLength={4000}
                spellCheck={false}
                placeholder="Google Maps share link or /g/…"
                aria-describedby="google-id-help"
                value={kgmid}
                onChange={(e) => setId(e.target.value)}
              />
            </label>
            <p id="google-id-help" className={s.fieldHelp}>
              {googleIdHelp}
            </p>
            <label>
              Keywords
              <textarea
                required
                rows={3}
                placeholder="One per line or comma-separated"
                value={keywords}
                onChange={(e) => setKeywords(e.target.value)}
              />
            </label>
            <p>The first keyword is selected for your scan. You can add the others in the builder.</p>
          </fieldset>
          <fieldset disabled={!!busy}>
            <label htmlFor="find-address">Business location</label>
            <div className={s.locate}>
              <input
                id="find-address"
                autoComplete="off"
                value={query}
                maxLength={250}
                placeholder="Address, city, ZIP or lat, lng"
                onChange={(e) => {
                  setQuery(e.target.value);
                  select(null);
                  results([]);
                  report('');
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void search();
                  }
                }}
              />
              <button type="button" disabled={!query.trim()} aria-label="Find location" onClick={search}>
                <Search />
              </button>
            </div>
            {place ? (
              <>
                <div className={s.selectedAddress}>
                  <MapPin />
                  <span>{place.label}</span>
                  <button type="button" onClick={() => select(null)}>
                    Change
                  </button>
                </div>
                <PinPicker place={place} change={select} />
              </>
            ) : places.length ? (
              <div className={s.matches}>
                {places.map((p, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={() => {
                      select(p);
                      report('');
                    }}
                  >
                    <MapPin />
                    {p.label}
                  </button>
                ))}
              </div>
            ) : (
              <div className={s.noAddress}>
                <MapPin />
                <span>
                  {busy === 'search' ? 'Finding locations…' : 'Find a location and confirm the pin before saving.'}
                </span>
              </div>
            )}
            <div className={s.provider}>
              <a href="https://www.geoapify.com/" target="_blank" rel="noopener">
                Powered by Geoapify
              </a>{' '}
              · © OpenAddresses
            </div>
          </fieldset>
        </div>
        {error && (
          <p className={s.warning} role="alert">
            {error}
          </p>
        )}
        <div className={s.saveRow}>
          <small>Save to this workspace without using phone sessions.</small>
          <button type="submit" className={s.cta} disabled={!!busy || !place}>
            <Check />
            {busy === 'save' ? 'Saving…' : 'Save and select'}
          </button>
        </div>
      </form>
    </dialog>
  );
}
