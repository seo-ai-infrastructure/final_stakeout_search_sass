import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { SessionAwareHeader } from '@/components/SessionAwareHeader';
import { staticArticle } from '@/lib/staticArticle';
import StaticArticleRuntime from './StaticArticleRuntime';

/** Repository-owned static pages retain their content while sharing verified account navigation. */
export default function StaticMarketingPage({ source, headerClass = 'site-header', allowInlineRuntime = false }: {
  source: 'intelligence/aio-position-zero/index.html' | 'intelligence/local-ai-visibility/index.html' | 'agency/index.html' | 'wall-of-shame/index.html';
  headerClass?: 'site-header' | 'gh';
  allowInlineRuntime?: boolean;
}) {
  const article = staticArticle(readFileSync(join(process.cwd(), 'public', source), 'utf8'), { headerClass, allowInlineRuntime });
  return (
    <div style={{ background: 'var(--bg, #0b1017)', color: 'var(--text, #f3f5f8)', fontFamily: 'var(--sans, Inter, system-ui, sans-serif)', minHeight: '100vh' }}>
      {article.styles.map((css, i) => <style key={i} dangerouslySetInnerHTML={{ __html: css }} />)}
      {article.stylesheets.map((href) => <link key={href} rel="stylesheet" href={href} />)}
      <style>{`.static-page-navigation{display:contents}body[data-view="evidence"] .static-page-navigation,body[data-view="offer"] .static-page-navigation,body[data-view="archive"] .static-page-navigation{display:none}@media print{.static-page-navigation{display:none}}`}</style>
      <div style={{ display: 'contents' }} dangerouslySetInnerHTML={{ __html: article.beforeHeader }} />
      <div className="static-page-navigation">
        <SessionAwareHeader>
          <div style={{ display: 'contents' }} dangerouslySetInnerHTML={{ __html: article.header }} />
        </SessionAwareHeader>
      </div>
      <div style={{ display: 'contents' }} dangerouslySetInnerHTML={{ __html: article.body }} />
      <StaticArticleRuntime scripts={article.scripts} />
    </div>
  );
}
