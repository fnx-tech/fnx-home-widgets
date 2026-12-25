import { mkdirSync, writeFileSync } from 'node:fs';

mkdirSync('dist', { recursive: true });
writeFileSync('dist/widget.js', "export default () => 'built';\n");
writeFileSync('dist/extra.js', 'chunk\n');
