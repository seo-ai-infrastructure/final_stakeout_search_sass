/** Build-time adapter for trusted, repository-owned article HTML. Never use with user HTML. */
export type ArticleScript = ({ src: string; code?: never } | { src?: never; code: string }) & { id?: string; type?: 'module' };
export type StaticArticle = {
  styles: string[];
  stylesheets: string[];
  beforeHeader: string;
  header: string;
  body: string;
  scripts: ArticleScript[];
};

const attribute = (attributes: string, name: string) =>
  attributes.match(new RegExp('\\b' + name + '\\s*=\\s*["\']([^"\']*)["\']', 'i'))?.[1];

export function staticArticle(html: string, options: { headerClass?: 'site-header' | 'gh'; allowInlineRuntime?: boolean } = {}): StaticArticle {
  const bodyMatch = html.match(/<body\b[^>]*>([\s\S]*)<\/body>/i);
  if (!bodyMatch) throw new Error('The static article has no body.');
  const scripts: ArticleScript[] = [];
  const body = bodyMatch[1].replace(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi, (tag, attributes: string, code: string) => {
    const src = attribute(attributes, 'src');
    const id = attribute(attributes, 'id');
    const type = attribute(attributes, 'type');
    if (!src) {
      if (type === 'application/json' || type === 'text/template') return tag;
      if (!options.allowInlineRuntime) throw new Error('Inline executable article scripts must have an explicit runtime adapter.');
      scripts.push({ code, ...(id ? { id } : {}), ...(type === 'module' ? { type } : {}) });
      return '';
    }
    if (!src.startsWith('/intelligence/aio-position-zero/') || src.includes('..')) {
      throw new Error('Unexpected external article script.');
    }
    scripts.push({ src, ...(id ? { id } : {}), ...(type === 'module' ? { type } : {}) });
    return '';
  });
  const header = body.match(new RegExp('<header\\b[^>]*class=["\'][^"\']*\\b' + (options.headerClass ?? 'site-header') + '\\b[^"\']*["\'][^>]*>[\\s\\S]*?<\\/header>', 'i'));
  if (!header || header.index === undefined) throw new Error('The static article has no site header.');
  const head = html.match(/<head\b[^>]*>([\s\S]*?)<\/head>/i)?.[1] ?? '';
  return {
    styles: [...head.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)].map((match) => match[1]),
    stylesheets: [...head.matchAll(/<link\b([^>]*)>/gi)].flatMap((match) => {
      const href = attribute(match[1], 'href');
      return attribute(match[1], 'rel') === 'stylesheet' && href ? [href] : [];
    }),
    beforeHeader: body.slice(0, header.index),
    header: header[0],
    body: body.slice(header.index + header[0].length),
    scripts,
  };
}
