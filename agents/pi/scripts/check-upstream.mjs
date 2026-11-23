import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const manifest = JSON.parse(readFileSync(new URL('../UPSTREAM-MANIFEST.json', import.meta.url), 'utf8'));
const upstream = new URL('../upstream/', import.meta.url);
const expected = new Set(manifest.files.map(file => file.path));
const errors = [];
for (const file of manifest.files) {
  const path = new URL(file.path, upstream);
  if (!existsSync(path) || !lstatSync(path).isFile()) {
    errors.push(`Missing upstream file: ${file.path}`);
    continue;
  }
  const digest = createHash('sha256').update(readFileSync(path)).digest('hex');
  if (digest !== file.sha256) errors.push(`Modified upstream file: ${file.path}`);
}
// Include new files as well as tracked ones. Generated outputs follow upstream's .gitignore.
const prefix = 'agents/pi/upstream/';
const actual = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z', '--', prefix], { cwd: root }).toString().split('\0');
for (const path of actual) {
  if (path && existsSync(new URL(path.slice(prefix.length), upstream)) && !expected.has(path.slice(prefix.length))) {
    errors.push(`Non-upstream file: ${path}`);
  }
}
if (errors.length) throw new Error(errors.join('\n'));
console.log(`Pi ${manifest.source.commit}: ${manifest.files.length} upstream files verified, no local patches.`);
