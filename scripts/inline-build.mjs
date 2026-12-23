import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

// Preserve the project's portable single-HTML deliverable without a bundler plugin.
const root = resolve('dist');
let html = readFileSync(resolve(root, 'index.html'), 'utf8');
html = html.replace(/<script\b[^>]*src="([^"]+)"[^>]*><\/script>/g, (_, src) => {
  const content = readFileSync(resolve(root, src.replace(/^\.\//, '')), 'utf8').replace(/<\/script/gi, '<\\/script');
  return `<script type="module">${content}</script>`;
});
html = html.replace(/<link\b[^>]*rel="stylesheet"[^>]*href="([^"]+)"[^>]*>/g, (_, href) => {
  const content = readFileSync(resolve(root, href.replace(/^\.\//, '')), 'utf8').replace(/<\/style/gi, '<\\/style');
  return `<style>${content}</style>`;
});
const licenses = ['@kobalab/majiang-core', 'react', 'react-dom', 'scheduler'].map(name =>
  `${name}\n${readFileSync(resolve('node_modules', name, 'LICENSE'), 'utf8')}`).join('\n\n');
const artwork = readFileSync(resolve('licenses/mahjong_graphic.txt'), 'utf8');
const project = readFileSync(resolve('LICENSE'), 'utf8');
const notices = [project, licenses, 'Tiles: lietxia/mahjong_graphic\n' + artwork,
  'The MIT license covers the project code only. See THIRD_PARTY_NOTICES.md for exercise data terms.'];
html = html.replace('</head>', `<!--\n${notices.join('\n\n').replace(/--/g, '—')}\n-->\n</head>`);
writeFileSync(resolve(root, 'index.html'), html);
console.log('Portable single-file build: dist/index.html');
