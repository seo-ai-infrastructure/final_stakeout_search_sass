import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const directory = path.dirname(fileURLToPath(import.meta.url));

// Keep JSX, React and ReactDOM on the same runtime. Next's React Server Components
// alias must never be mixed into this standalone HTML renderer.
await build({
  stdin: {
    contents: `import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ExecutiveReport } from '../../apps/nextjs/src/lib/private-reports/ExecutiveReport';
export function renderExecutiveMarkup(props) {
  return renderToStaticMarkup(React.createElement(ExecutiveReport, props));
}`,
    resolveDir: directory,
    sourcefile: 'report-renderer-entry.ts',
    loader: 'ts',
  },
  outfile: path.join(directory, 'dist/index.cjs'),
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node22',
  jsx: 'automatic',
  define: { 'process.env.NODE_ENV': '"production"' },
  minify: true,
  legalComments: 'eof',
});
