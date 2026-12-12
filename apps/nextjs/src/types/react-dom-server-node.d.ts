// React 18 exposes this explicit Node entry point; its API is the same as the default server export.
declare module 'react-dom/server.node' {
  export { renderToStaticMarkup } from 'react-dom/server';
}
