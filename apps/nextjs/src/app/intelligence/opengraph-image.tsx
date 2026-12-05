import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ImageResponse } from 'next/og';

export const runtime = 'nodejs';
export const dynamic = 'force-static';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';
export const alt = 'Stakeout Intelligence. Search moves. We keep the receipts. Original research into mobile AI Overviews and local call-click forecasts.';

/**
 * A static cover for the research index. The fonts are bundled locally and all figures are
 * from the two published studies; rendering needs neither a database nor a remote asset.
 */
export default async function Image() {
  // The Next workspace is apps/nextjs; npm installs these existing font packages at
  // the repository root. Read bytes during static generation, without a webpack import.
  const fontRoot = join(process.cwd(), '../../node_modules/@fontsource');
  const [headlineFont, bodyFont] = await Promise.all([
    readFile(join(fontRoot, 'ibm-plex-sans-condensed/files/ibm-plex-sans-condensed-latin-700-normal.woff')),
    readFile(join(fontRoot, 'ibm-plex-sans/files/ibm-plex-sans-latin-400-normal.woff')),
  ]);

  const ink = '#f5f6f7';
  const paper = '#101214';
  const accent = '#DE2529';
  const muted = '#adb5bf';
  const headline = 'IBM Plex Sans Condensed';

  return new ImageResponse(
    (
      <div style={{ display: 'flex', flexDirection: 'column', width: '100%', height: '100%', background: paper, color: ink, fontFamily: 'IBM Plex Sans' }}>
        <div style={{ display: 'flex', flexDirection: 'column', height: 334, padding: '42px 60px 36px' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 16, letterSpacing: 2 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 13 }}>
              <div style={{ display: 'flex', width: 12, height: 12, background: accent }} />
              <span>STAKEOUT SEARCH / ORIGINAL RESEARCH</span>
            </div>
            <span style={{ fontSize: 13, letterSpacing: 1 }}>2 PUBLISHED STUDIES</span>
          </div>
          <div style={{ display: 'flex', marginTop: 24, fontFamily: headline, fontSize: 148, fontWeight: 700, letterSpacing: -5, lineHeight: 0.95 }}>
            <span>INTELLIGENCE</span><span style={{ color: accent }}>.</span>
          </div>
          <div style={{ display: 'flex', marginTop: 19, fontSize: 30, letterSpacing: -0.4 }}>
            Search moves. We keep the receipts.
          </div>
        </div>

        <div style={{ display: 'flex', flex: 1, background: '#1a1e22', color: ink, padding: '30px 60px 32px', borderTop: `5px solid ${accent}` }}>
          <div style={{ display: 'flex', flexDirection: 'column', width: 646, paddingRight: 42, borderRight: '1px solid #39414a' }}>
            <div style={{ display: 'flex', gap: 13, fontSize: 13, letterSpacing: 1.8 }}>
              <span style={{ color: '#f0cd5b' }}>SI-001</span>
              <span style={{ color: muted }}>AIO ARCHIVE</span>
            </div>
            <div style={{ display: 'flex', maxWidth: 570, marginTop: 13, fontFamily: headline, fontWeight: 700, fontSize: 42, lineHeight: 1.03 }}>
              Who gets named before the cards?
            </div>
            <div style={{ display: 'flex', marginTop: 24, gap: 40 }}>
              {[
                ['1,794', 'captures'],
                ['149', 'scans'],
                ['9', 'industries'],
              ].map(([value, label]) => (
                <div key={label} style={{ display: 'flex', flexDirection: 'column' }}>
                  <span style={{ fontFamily: headline, fontWeight: 700, fontSize: 37, lineHeight: 1 }}>{value}</span>
                  <span style={{ marginTop: 6, fontSize: 14, color: muted }}>{label}</span>
                </div>
              ))}
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', width: 434, paddingLeft: 40 }}>
            <div style={{ display: 'flex', gap: 13, fontSize: 13, letterSpacing: 1.8 }}>
              <span style={{ color: '#f0cd5b' }}>SI-004</span>
              <span style={{ color: muted }}>LOCAL CALL-CLICK FORECASTS</span>
            </div>
            <div style={{ display: 'flex', marginTop: 13, fontFamily: headline, fontWeight: 700, fontSize: 31, lineHeight: 1.08 }}>
              A close total hid large weekly misses.
            </div>
            <div style={{ display: 'flex', alignItems: 'baseline', marginTop: 19, gap: 15 }}>
              <span style={{ fontFamily: headline, fontWeight: 700, fontSize: 53, lineHeight: 1 }}>20.97</span>
              <span style={{ color: muted, fontSize: 19 }}>vs.</span>
              <span style={{ fontFamily: headline, fontWeight: 700, fontSize: 53, lineHeight: 1, color: '#f0cd5b' }}>21</span>
            </div>
            <div style={{ display: 'flex', marginTop: 7, fontSize: 13, color: muted }}>Forecast vs. recorded call clicks / 16 weeks</div>
          </div>
        </div>
      </div>
    ),
    {
      ...size,
      fonts: [
        { name: headline, data: new Uint8Array(headlineFont).buffer, style: 'normal', weight: 700 },
        { name: 'IBM Plex Sans', data: new Uint8Array(bodyFont).buffer, style: 'normal', weight: 400 },
      ],
    },
  );
}
