import Image from 'next/image';
import Link from 'next/link';
import { AIO_COVER_CASE, AIO_COVER_POINTS } from './IntelligenceCoverEvidence.data';
import s from './IntelligenceCoverEvidence.module.css';

type IntelligenceCoverEvidenceProps = {
  className?: string;
  idPrefix?: string;
};

const WIDTH = 300;
const HEIGHT = 236;
const PADDING = 24;
const latitudes = AIO_COVER_POINTS.map((point) => point[1]);
const longitudes = AIO_COVER_POINTS.map((point) => point[2]);
const minLatitude = Math.min(...latitudes);
const maxLatitude = Math.max(...latitudes);
const minLongitude = Math.min(...longitudes);
const maxLongitude = Math.max(...longitudes);
const middleLatitude = (minLatitude + maxLatitude) / 2;
const middleLongitude = (minLongitude + maxLongitude) / 2;
const longitudeCorrection = Math.cos((middleLatitude * Math.PI) / 180);
const scale = Math.min(
  (WIDTH - PADDING * 2) / ((maxLongitude - minLongitude) * longitudeCorrection),
  (HEIGHT - PADDING * 2) / (maxLatitude - minLatitude),
);

// A local, north-up projection with equal geographic scale on both axes.
// Do not replace these actual coordinates with an evenly spaced grid.
const points = AIO_COVER_POINTS.map(([pin, latitude, longitude, outcome]) => ({
  pin,
  outcome,
  x: WIDTH / 2 + (longitude - middleLongitude) * longitudeCorrection * scale,
  y: HEIGHT / 2 - (latitude - middleLatitude) * scale,
}));

const selectedPoint = points.find((point) => point.pin === AIO_COVER_CASE.pin)!;
const targetCount = points.filter((point) => point.outcome === 'target').length;
const otherCount = points.filter((point) => point.outcome === 'other').length;
const genericCount = points.filter((point) => point.outcome === 'generic').length;
const outcomeLabels = {
  target: 'Stuart’s Plumbing named in the AI opening',
  other: 'Another business named; Stuart’s Plumbing absent',
  generic: 'Generic opening with no business named',
} as const;

/** Original evidence from one published Lakeland case, not archive-wide results. */
export function IntelligenceCoverEvidence({
  className,
  idPrefix = 'intelligence-cover-evidence',
}: IntelligenceCoverEvidenceProps) {
  const titleId = `${idPrefix}-title`;
  const descriptionId = `${idPrefix}-description`;

  return (
    <figure className={`${s.figure}${className ? ` ${className}` : ''}`}>
      <div className={s.body}>
        <div className={s.plotPanel}>
          <p className={s.eyebrow}>AI opening mentions</p>
          <div className={s.count}>
            <strong>{targetCount}</strong>
            <span>/ {points.length}</span>
          </div>
          <p className={s.countLabel}>named Stuart’s Plumbing</p>
          <svg
            className={s.plot}
            viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
            role="img"
            aria-labelledby={`${titleId} ${descriptionId}`}
          >
            <title id={titleId}>AI Overview openings at 64 recorded locations in Lakeland</title>
            <desc id={descriptionId}>
              This November 28, 2026 case contains 54 openings naming Stuart’s Plumbing,
              one naming another business only, and nine generic openings. Dots use the
              actual capture coordinates, with north up. Colors describe opening mentions,
              not map rankings. The orange ring marks R5C4, the original phone frame shown
              alongside the plot.
            </desc>
            <path
              className={s.plotGuides}
              d="M19 35V18H36 M264 18H281V35 M19 201V218H36 M264 218H281V201 M150 18V218 M19 118H281"
              fill="none"
            />
            <g className={s.north} aria-hidden="true">
              <path d="M278 67V45M274 50L278 45L282 50" fill="none" />
              <text x="278" y="81" textAnchor="middle">N</text>
            </g>
            {points.map((point) => (
              <circle
                key={point.pin}
                className={s[point.outcome]}
                cx={point.x}
                cy={point.y}
                r={4.2}
              >
                <title>{`${point.pin}: ${outcomeLabels[point.outcome]}`}</title>
              </circle>
            ))}
            <g className={s.selected} aria-hidden="true">
              <circle cx={selectedPoint.x} cy={selectedPoint.y} r={9.5} />
              <path
                d={`M${selectedPoint.x + 7} ${selectedPoint.y - 7}l10 -10h32`}
                fill="none"
              />
              <text x={selectedPoint.x + 20} y={selectedPoint.y - 22}>R5C4</text>
            </g>
          </svg>
          <p className={s.plotNote}>Actual capture locations · north up</p>
        </div>

        <Link
          className={s.capture}
          href={AIO_COVER_CASE.receiptHref}
          prefetch={false}
          aria-label="Inspect the original R5C4 phone capture and Lakeland case evidence"
        >
          <Image
            className={s.phoneFrame}
            src={AIO_COVER_CASE.frameSrc}
            width={360}
            height={800}
            sizes="(max-width: 600px) 112px, 136px"
            alt="Original R5C4 phone recording frame: Google’s AI Overview names Stuart’s Plumbing and 1-Tom-Plumber above the map and business cards."
            priority
          />
          <span className={s.captureLabel}>
            <span>R5C4 · Original frame</span>
            <svg className={s.captureIcon} width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M3 13 13 3M3 3h10v10" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" /></svg>
          </span>
        </Link>
      </div>

      <figcaption className={s.caption}>
        <div className={s.caseScope}>
          <span>Lakeland, FL</span>
          <span aria-hidden="true">·</span>
          <time dateTime={AIO_COVER_CASE.capturedAt}>Nov 28, 2026</time>
          <span aria-hidden="true">·</span>
          <span>{points.length} locations</span>
        </div>
        <div className={s.legend} aria-label="Opening mention outcomes in this case">
          <span><i className={s.targetKey} aria-hidden="true" />Stuart’s {targetCount}</span>
          <span><i className={s.otherKey} aria-hidden="true" />Other only {otherCount}</span>
          <span><i className={s.genericKey} aria-hidden="true" />Generic {genericCount}</span>
        </div>
      </figcaption>
    </figure>
  );
}
