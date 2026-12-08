import type { OfficeDeskId } from './types';

/** One presentation roster; availability never substitutes for a real worker status. */
export const OFFICE_ROSTER = [
  { id: 'visibility', number: '01', name: 'Visibility Analyst', shortName: 'Visibility', description: 'Turn completed scans into briefs with pin receipts.', availability: 'live' },
  { id: 'gbp', number: '02', name: 'GBP Specialist', shortName: 'GBP Specialist', description: 'Review listing health, reviews and drafts against saved sources.', availability: 'live' },
  { id: 'reporting', number: '03', name: 'Reporting Specialist', shortName: 'Reporting', description: 'Prepare client reports with verified metrics and source coverage.', availability: 'live' },
  { id: 'data-science', number: '04', name: 'Data Scientist', shortName: 'Data Scientist', description: 'Compare search, analytics and business-profile performance.', availability: 'live' },
  { id: 'conversion', number: '05', name: 'Conversion Optimization Specialist', shortName: 'Conversion', description: 'Find conversion opportunities in the connected evidence.', availability: 'live' },
  { id: 'ai-visibility', number: '06', name: 'AI Visibility Strategist', shortName: 'AI Visibility', description: 'Inspect observed AI visibility and its supporting receipts.', availability: 'live' },
  { id: 'maps-onebox', number: '07', name: 'Map & OneBox Specialist', shortName: 'Map & OneBox', description: 'Inspect local pack, map and OneBox observations by location.', availability: 'live' },
] as const satisfies readonly { id: OfficeDeskId; number: string; name: string; shortName: string; description: string; availability: 'live' }[];

export const OFFICE_DESK_IDS: readonly OfficeDeskId[] = OFFICE_ROSTER.map(role => role.id);
