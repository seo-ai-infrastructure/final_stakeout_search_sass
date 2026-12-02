/**
 * The footer's logo: the animated Stakeout Search mark (a light sweeping across it), cut to the
 * logo band and faded into the page at its edges. A visitor who asked for reduced motion gets the
 * still first frame.
 */
export function FooterLogo({ width = 300 }: { width?: number }) {
  const fade = 'radial-gradient(ellipse 50% 50% at center, #000 62%, transparent 100%)';
  return (
    <a href="/" aria-label="Stakeout Search home" style={{ display: 'inline-block', lineHeight: 0, marginLeft: -Math.round(width * 0.05) }}>
      <picture>
        <source srcSet="/brand/stakeout-logo-still.webp" media="(prefers-reduced-motion: reduce)" />
        <img
          src="/brand/stakeout-logo-animated.webp"
          alt="Stakeout Search"
          width={width}
          height={Math.round((width * 160) / 580)}
          loading="lazy"
          style={{ width, maxWidth: '100%', height: 'auto', mixBlendMode: 'screen', WebkitMaskImage: fade, maskImage: fade }}
        />
      </picture>
    </a>
  );
}
