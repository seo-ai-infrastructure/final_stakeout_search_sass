/**
 * The two screenshots taken on the phones (public/proof), and how each is cropped in CSS: the
 * Android status bar is cut from both, and the root checker's own banner above "Result Check Root".
 */
export type ProofShot = {
  src: string;
  alt: string;
  /** The colour behind the screenshot, so nothing flashes before it loads. */
  bg: string;
  /** In a card: how far the picture is zoomed and shifted inside the frame (percentages of the frame). */
  thumb: { width: string; left: string; top: string };
  /** Enlarged: the frame's shape and the strip cut from the top. */
  full: { ratio: string; top: string };
};

/** Every screenshot sits in a frame of this shape in a card, so the two are the same size. */
export const SHOT_FRAME = '314 / 517';

export const SHOTS: { play: ProofShot; root: ProofShot } = {
  play: {
    src: '/proof/play-api.png',
    alt: 'Play Integrity API Checker on a Stakeout phone showing three green ticks: MEETS_BASIC_INTEGRITY, MEETS_DEVICE_INTEGRITY and MEETS_STRONG_INTEGRITY',
    bg: '#fff',
    // Zoomed onto the three ticks (a 200 px wide window of the 315 px screenshot), so the labels can be read.
    thumb: { width: '157.5%', left: '-29.25%', top: '-44.4%' },
    full: { ratio: '315 / 551', top: '-3.63%' },
  },
  root: {
    src: '/proof/root.png',
    alt: 'Root checker on a Stakeout phone showing Pass on all eleven checks, from Root Management Apps to SE linux Flag Is Enabled',
    bg: '#eff0f3',
    thumb: { width: '100%', left: '0', top: '-11.8%' },
    full: { ratio: SHOT_FRAME, top: '-11.8%' },
  },
};

/** A screenshot in its frame: the card's crop, or the whole screen when enlarged. */
export function Cropped({ shot, view, className }: { shot: ProofShot; view: 'thumb' | 'full'; className?: string }) {
  const at = view === 'thumb' ? shot.thumb : { width: '100%', left: '0', top: shot.full.top };
  return (
    <div className={'relative overflow-hidden ' + (className ?? '')} style={{ aspectRatio: view === 'thumb' ? SHOT_FRAME : shot.full.ratio, background: shot.bg }}>
      <img src={shot.src} alt={shot.alt} style={{ position: 'absolute', width: at.width, maxWidth: 'none', height: 'auto', left: at.left, top: at.top }} />
    </div>
  );
}
