import { execFileSync } from 'node:child_process';
import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const skip = new Set(['node_modules', '.git', 'functions']);
const files = [];
const walk = (dir) => readdirSync(dir).forEach((name) => {
  const path = join(dir, name);
  if (skip.has(name)) return;
  if (statSync(path).isDirectory()) walk(path);
  else if (/\.(js|mjs)$/.test(name)) files.push(path);
});
walk('.');

let failed = 0;
for (const file of files) {
  try {
    execFileSync(process.execPath, ['--check', file], { stdio: 'pipe' });
  } catch (error) {
    failed++;
    console.error(`✗ ${file}\n${error.stderr}`);
  }
}
console.log(`${files.length - failed}/${files.length} scripts OK`);
process.exit(failed ? 1 : 0);
