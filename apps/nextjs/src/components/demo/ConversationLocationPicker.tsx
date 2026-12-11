'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { Building2, ChevronRight, Link2, Loader2, MapPin, Search, X } from 'lucide-react';
import { parseConversationGoogleLink, validConversationCenter, type ConversationBusiness, type ConversationCenter, type ConversationLocationSelection } from '@/lib/conversationLocations';
import styles from './ConversationLocationPicker.module.css';

type Props = { signInHref?: string; center: ConversationCenter; label: string; onSelect: (selection: ConversationLocationSelection) => void };
type Place = { key: string; name: string; address: string; center: ConversationCenter };
type SavedBusiness = { id: string; name: string; centerLabel?: string; centerLat: number; centerLng: number; kgmid?: string | null };
type GoogleLocation = { id: string; profileId: string; profileName?: string; name: string; address?: string; placeId?: string | null; mapsUrl?: string | null };
type GoogleDetail = GoogleLocation & { lat: number | null; lng: number | null };
type Panel = 'saved' | 'gbp' | null;
type PhotonFeature = { properties?: Record<string, unknown>; geometry?: { coordinates?: unknown[] } };

const SIGN_IN = '/login?next=%2Fdemo%2Fai-conversation';
const isLinkLike = (value: string) => /^(?:https?:\/\/|www\.|maps\.app\.goo\.gl\/|goo\.gl\/|g\.co\/|g\.page\/|share\.google\/|(?:maps\.)?google\.[a-z.]+\/)/i.test(value.trim());
const asText = (value: unknown) => typeof value === 'string' || typeof value === 'number' ? String(value) : '';

function savedSelection(item: SavedBusiness): ConversationBusiness {
  const center = validConversationCenter(item.centerLat, item.centerLng);
  return { key: `saved:${item.id}`, name: item.name, address: item.centerLabel || '', source: 'saved', center, centerSource: center ? 'saved' : null, savedBusinessId: item.id, ...(item.kgmid ? { kgmid: item.kgmid } : {}) };
}

/** Location planning only: searches and account-scoped reads never create scans or save businesses. */
export default function ConversationLocationPicker({ center, label, onSelect, signInHref = SIGN_IN }: Props) {
  const inputId = useId();
  const listId = `${inputId}-suggestions`;
  const [query, setQuery] = useState(label);
  const [editing, setEditing] = useState(false);
  const [places, setPlaces] = useState<Place[]>([]);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [searchTick, setSearchTick] = useState(0);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [signIn, setSignIn] = useState(false);
  const [panel, setPanel] = useState<Panel>(null);
  const [filter, setFilter] = useState('');
  const [saved, setSaved] = useState<SavedBusiness[] | null>(null);
  const [profiles, setProfiles] = useState<GoogleLocation[] | null>(null);
  const [profileNote, setProfileNote] = useState('');
  const [panelBusy, setPanelBusy] = useState(false);
  const [selecting, setSelecting] = useState('');
  const [panelNote, setPanelNote] = useState('');
  const [panelSignIn, setPanelSignIn] = useState(false);
  const action = useRef<AbortController | null>(null);
  const search = useRef<AbortController | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const latestCenter = useRef(center); latestCenter.current = center;

  useEffect(() => {
    action.current?.abort(); search.current?.abort();
    setQuery(label); setEditing(false); setPlaces([]); setActiveIndex(-1);
    setBusy(false); setPanelBusy(false); setSelecting(''); setPanel(null);
    setNote(''); setSignIn(false); setPanelNote(''); setPanelSignIn(false);
  }, [label, center.lat, center.lng]);

  useEffect(() => () => { action.current?.abort(); search.current?.abort(); }, []);

  useEffect(() => {
    const q = query.trim();
    search.current?.abort();
    setBusy(false);
    if (!editing || q.length < 3 || isLinkLike(q)) { setPlaces([]); setActiveIndex(-1); return; }
    const controller = new AbortController(); search.current = controller;
    const timer = window.setTimeout(async () => {
      setBusy(true); setNote(''); setSignIn(false);
      try {
        const position = latestCenter.current;
        const params = new URLSearchParams({ q, limit: '10', lang: 'en', lat: String(position.lat), lon: String(position.lng) });
        const response = await fetch(`https://photon.komoot.io/api/?${params}`, { signal: controller.signal });
        if (!response.ok) throw new Error('search');
        const data = await response.json() as { features?: PhotonFeature[] };
        const seen = new Set<string>();
        const found: Place[] = [];
        for (const feature of Array.isArray(data.features) ? data.features : []) {
          const p = feature.properties ?? {};
          if (asText(p.countrycode).toUpperCase() !== 'US') continue;
          const coordinates = feature.geometry?.coordinates;
          const point = validConversationCenter(coordinates?.[1], coordinates?.[0]);
          if (!point) continue;
          const street = [p.housenumber, p.street].map(asText).filter(Boolean).join(' ');
          const name = asText(p.name) || street || asText(p.city) || asText(p.postcode) || q;
          const address = [asText(p.name) && street, asText(p.city) || asText(p.county), [p.state, p.postcode].map(asText).filter(Boolean).join(' ')].filter(Boolean).join(', ');
          const key = `${point.lat}:${point.lng}:${name}`;
          if (!seen.has(key)) { seen.add(key); found.push({ key, name, address, center: point }); }
          if (found.length === 6) break;
        }
        if (controller.signal.aborted) return;
        setPlaces(found); setActiveIndex(-1);
        setNote(found.length ? '' : 'No matching place found. Try a street address, city, or ZIP, or move the red center point.');
      } catch {
        if (!controller.signal.aborted) { setPlaces([]); setNote('Location search is unavailable right now. You can still drag the red center point.'); }
      } finally { if (!controller.signal.aborted) setBusy(false); }
    }, searchTick ? 0 : 300);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [query, editing, searchTick]);

  function closePanel() {
    action.current?.abort(); setPanel(null); setPanelBusy(false); setSelecting(''); setPanelNote(''); setPanelSignIn(false);
  }

  function choosePlace(place: Place) {
    search.current?.abort(); action.current?.abort();
    setQuery(place.address ? `${place.name}, ${place.address}` : place.name);
    setEditing(false); setPlaces([]); setActiveIndex(-1); setNote(''); setBusy(false); setSignIn(false); closePanel();
    onSelect({ kind: 'area', label: place.address ? `${place.name}, ${place.address}` : place.name, center: place.center });
    input.current?.blur();
  }

  function chooseBusiness(business: ConversationBusiness) {
    const findAddress = !business.center && Boolean(business.address.trim());
    search.current?.abort(); setEditing(findAddress); setSearchTick(0); setPlaces([]); setActiveIndex(-1); setBusy(false); setNote(''); setSignIn(false);
    setQuery(business.center ? business.address || business.name : business.address || '');
    closePanel(); onSelect({ kind: 'business', business });
  }

  async function openPanel(next: Exclude<Panel, null>) {
    if (panel === next) { closePanel(); return; }
    action.current?.abort(); search.current?.abort(); setEditing(false); setPlaces([]); setBusy(false); setNote(''); setSignIn(false);
    setPanel(next); setFilter(''); setPanelNote(''); setPanelSignIn(false); setSelecting('');
    if (next === 'saved' && saved !== null || next === 'gbp' && profiles !== null) { setPanelBusy(false); if (next === 'gbp') setPanelNote(profileNote); return; }
    const controller = new AbortController(); action.current = controller; setPanelBusy(true);
    try {
      const response = await fetch(next === 'saved' ? '/api/businesses' : '/api/demo/conversation-locations', { signal: controller.signal, cache: 'no-store' });
      if (controller.signal.aborted) return;
      if (response.status === 401) { setPanelSignIn(true); setPanelNote(`Sign in to choose ${next === 'saved' ? 'one of your saved businesses' : 'a connected Google profile'}. Address search works without signing in.`); return; }
      if (response.status === 403) { setPanelNote('This account does not have access to these locations. You can still search for an address.'); return; }
      if (!response.ok) throw new Error('locations');
      const data = await response.json() as { businesses?: SavedBusiness[]; locations?: GoogleLocation[]; message?: string; ready?: boolean };
      if (controller.signal.aborted) return;
      if (next === 'saved') setSaved(Array.isArray(data.businesses) ? data.businesses.filter(item => typeof item.id === 'string' && typeof item.name === 'string') : []);
      else if (data.ready !== false) setProfiles(Array.isArray(data.locations) ? data.locations.filter(item => typeof item.id === 'string' && typeof item.profileId === 'string' && typeof item.name === 'string') : []);
      if (data.message) { setPanelNote(data.message.slice(0, 220)); if (next === 'gbp') setProfileNote(data.message.slice(0, 220)); }
    } catch { if (!controller.signal.aborted) setPanelNote('Your locations could not be loaded. Try again, or search for an address.'); }
    finally { if (!controller.signal.aborted) setPanelBusy(false); }
  }

  async function chooseGoogleLocation(item: GoogleLocation) {
    action.current?.abort(); const controller = new AbortController(); action.current = controller;
    setSelecting(`${item.profileId}:${item.id}`); setPanelNote(''); setPanelSignIn(false);
    try {
      const params = new URLSearchParams({ profileId: item.profileId, locationId: item.id });
      const response = await fetch(`/api/demo/conversation-locations?${params}`, { signal: controller.signal, cache: 'no-store' });
      if (controller.signal.aborted) return;
      if (response.status === 401) { setPanelSignIn(true); setPanelNote('Sign in again to choose this Google profile.'); return; }
      if (response.status === 403) { setPanelNote('This account does not have access to that Google profile.'); return; }
      if (!response.ok) throw new Error('location');
      const data = await response.json() as { location?: GoogleDetail };
      if (controller.signal.aborted) return;
      if (!data.location || data.location.id !== item.id || data.location.profileId !== item.profileId) throw new Error('location');
      const detail = data.location;
      const point = validConversationCenter(detail.lat, detail.lng);
      chooseBusiness({ key: `gbp:${item.profileId}:${item.id}`, name: detail.name || item.name, address: detail.address || item.address || '', source: 'gbp', center: point, centerSource: point ? 'profile' : null, profileId: item.profileId, googleLocationId: item.id, ...(detail.placeId ? { placeId: detail.placeId } : {}), ...(detail.mapsUrl ? { mapsUrl: detail.mapsUrl } : {}) });
    } catch { if (!controller.signal.aborted) setPanelNote('This profile could not be loaded. Try again, or use a saved business or address.'); }
    finally { if (!controller.signal.aborted) setSelecting(''); }
  }

  async function useGoogleLink(value: string) {
    const parsed = parseConversationGoogleLink(value);
    if (!parsed) { setNote('Use a Google Maps or Google business share link, or search for an address.'); return; }
    action.current?.abort(); search.current?.abort(); const controller = new AbortController(); action.current = controller;
    setBusy(true); setPlaces([]); setNote(''); setSignIn(false); setPanel(null);
    try {
      let kgmid = parsed.kgmid;
      if (!kgmid && !parsed.placeId && !parsed.center) {
        const response = await fetch('/api/google-id', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ input: value }), signal: controller.signal });
        if (controller.signal.aborted) return;
        if (response.status === 401) { setSignIn(true); setNote('Sign in to resolve this shared Google link. You can also search for its street address.'); return; }
        if (!response.ok) { setNote('That link could not identify a listing. Try the full Google Maps place link, or search for its address.'); return; }
        const data = await response.json() as { id?: string };
        if (!data.id) throw new Error('link');
        kgmid = data.id;
      }
      if (controller.signal.aborted) return;
      let known = saved;
      if (!parsed.center && kgmid && known === null) {
        const response = await fetch('/api/businesses', { signal: controller.signal, cache: 'no-store' });
        if (response.ok) {
          const data = await response.json() as { businesses?: SavedBusiness[] };
          known = Array.isArray(data.businesses) ? data.businesses.filter(item => typeof item.id === 'string' && typeof item.name === 'string') : [];
          if (!controller.signal.aborted) setSaved(known);
        }
      }
      if (controller.signal.aborted) return;
      const match = kgmid ? known?.find(item => item.kgmid === kgmid) : undefined;
      const savedPoint = match ? validConversationCenter(match.centerLat, match.centerLng) : null;
      const point = parsed.center || savedPoint;
      chooseBusiness({ key: `google-link:${kgmid || parsed.placeId || parsed.url}`, name: match?.name || parsed.name || 'Google listing', address: parsed.address || match?.centerLabel || '', source: 'google-link', center: point, centerSource: parsed.center ? 'link' : savedPoint ? 'saved' : null, mapsUrl: parsed.url, ...(kgmid ? { kgmid } : {}), ...(parsed.placeId ? { placeId: parsed.placeId } : {}), ...(match ? { savedBusinessId: match.id } : {}) });
    } catch { if (!controller.signal.aborted) setNote('The Google link could not be resolved right now. Try again, or search for an address.'); }
    finally { if (!controller.signal.aborted) setBusy(false); }
  }

  function submit() {
    const value = query.trim();
    if (!value) return;
    if (isLinkLike(value)) { void useGoogleLink(value); return; }
    if (activeIndex >= 0 && places[activeIndex]) { choosePlace(places[activeIndex]); return; }
    setEditing(true); setSearchTick(value => value + 1);
  }

  const needle = filter.trim().toLowerCase();
  const savedOptions = (saved ?? []).filter(item => `${item.name} ${item.centerLabel || ''}`.toLowerCase().includes(needle));
  const googleOptions = (profiles ?? []).filter(item => `${item.name} ${item.address || ''} ${item.profileName || ''}`.toLowerCase().includes(needle));
  const link = isLinkLike(query);
  return <div className={styles.root}>
    <label className={styles.label} htmlFor={inputId}>WHERE DO YOU WANT TO SCAN?</label>
    <div className={styles.searchBox}>
      <MapPin size={16} aria-hidden="true" />
      <input ref={input} id={inputId} type="text" role="combobox" aria-autocomplete="list" aria-expanded={places.length > 0} aria-controls={listId} aria-activedescendant={activeIndex >= 0 ? `${listId}-${activeIndex}` : undefined} aria-label="Search business, address, city, ZIP, or Google Maps link" autoComplete="off" spellCheck={false} maxLength={4000} value={query} placeholder="Business, address, city or ZIP" onChange={event => {
        action.current?.abort(); setQuery(event.target.value); setEditing(true); setPlaces([]); setActiveIndex(-1); setSearchTick(0); setPanel(null); setPanelBusy(false); setSelecting(''); setNote(''); setSignIn(false);
      }} onFocus={event => { if (!editing) event.currentTarget.select(); }} onKeyDown={event => {
        if (event.key === 'ArrowDown' && places.length) { event.preventDefault(); setActiveIndex(index => (index + 1) % places.length); }
        else if (event.key === 'ArrowUp' && places.length) { event.preventDefault(); setActiveIndex(index => index < 0 ? places.length - 1 : (index - 1 + places.length) % places.length); }
        else if (event.key === 'Enter') { event.preventDefault(); submit(); }
        else if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); setPlaces([]); setActiveIndex(-1); setEditing(false); closePanel(); }
      }} />
      <button type="button" aria-label={link ? 'Use Google Maps link' : 'Search location'} disabled={busy || !query.trim()} onClick={submit}>{busy ? <Loader2 size={16} className={styles.spin} /> : link ? <Link2 size={16} /> : <Search size={16} />}</button>
    </div>
    {places.length > 0 && <ul id={listId} role="listbox" aria-label="Matching locations" className={styles.suggestions}>{places.map((place, index) => <li key={place.key} id={`${listId}-${index}`} role="option" aria-selected={index === activeIndex} onMouseDown={event => event.preventDefault()} onMouseEnter={() => setActiveIndex(index)} onClick={() => choosePlace(place)}><MapPin size={15} aria-hidden="true" /><span><strong>{place.name}</strong>{place.address && <small>{place.address}</small>}</span><ChevronRight size={14} aria-hidden="true" /></li>)}</ul>}
    {busy && <p className={styles.note} role="status">{link ? 'Finding the Google listing…' : 'Finding matching locations…'}</p>}
    {note && <p className={styles.note} role="status">{note}{signIn && <> <a href={signInHref}>Sign in</a></>}</p>}
    {!note && !busy && !places.length && <p className={styles.hint}>{link && editing ? 'Press Enter to use this Google Maps link.' : 'Search a place or paste a Google Maps link.'}</p>}
    <div className={styles.shortcuts}>
      <button type="button" aria-expanded={panel === 'saved'} onClick={() => void openPanel('saved')}><Building2 size={13} aria-hidden="true" />Saved business</button>
      <button type="button" aria-expanded={panel === 'gbp'} onClick={() => void openPanel('gbp')}><MapPin size={13} aria-hidden="true" />Google profile</button>
    </div>
    {panel && <div className={styles.panel} role="region" aria-label={panel === 'saved' ? 'Saved businesses' : 'Connected Google profiles'}>
      <div className={styles.panelHeader}><strong>{panel === 'saved' ? 'Saved businesses' : 'Connected Google profiles'}</strong><button type="button" aria-label="Close business picker" onClick={closePanel}><X size={15} /></button></div>
      {panelBusy ? <p className={styles.panelStatus} role="status"><Loader2 size={14} className={styles.spin} />Loading your locations…</p> : <>
        {((panel === 'saved' && (saved?.length ?? 0) > 4) || (panel === 'gbp' && (profiles?.length ?? 0) > 4)) && <input className={styles.filter} type="search" aria-label="Filter business locations" placeholder="Find a business or address" value={filter} onChange={event => setFilter(event.target.value)} />}
        {panelNote && <p className={styles.panelStatus} role="status">{panelNote}{panelSignIn && <> <a href={signInHref}>Sign in</a></>}</p>}
        <div className={styles.options}>
          {panel === 'saved' && savedOptions.map(item => <button type="button" key={item.id} onClick={() => chooseBusiness(savedSelection(item))}><span><strong>{item.name}</strong><small>{item.centerLabel || 'Saved scan area'}</small><em>Use saved center</em></span><ChevronRight size={14} /></button>)}
          {panel === 'gbp' && googleOptions.map(item => <button type="button" key={`${item.profileId}:${item.id}`} disabled={Boolean(selecting)} onClick={() => void chooseGoogleLocation(item)}><span><strong>{item.name}</strong><small>{item.address || item.profileName || `Google location · ${item.id.slice(-6)}`}</small></span>{selecting === `${item.profileId}:${item.id}` ? <Loader2 size={14} className={styles.spin} /> : <ChevronRight size={14} />}</button>)}
        </div>
        {!panelNote && ((panel === 'saved' && saved !== null && !savedOptions.length) || (panel === 'gbp' && profiles !== null && !googleOptions.length)) && <p className={styles.panelStatus}>{needle ? 'No locations match that name or address.' : panel === 'saved' ? 'No saved businesses yet. Search for an address to preview an area.' : 'No eligible connected profiles are available. Use a saved business, Google Maps link, or address.'}</p>}
      </>}
    </div>}
  </div>;
}
