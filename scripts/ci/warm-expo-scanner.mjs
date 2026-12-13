// Run the Expo modules scanner once, with no timeout, over the expo packages.
// The autolinking build step gives the scanner 5 s; on a fresh CI runner the
// first exec of the prebuilt binary (quarantine/signature check, cold disk)
// can exceed that. Paying that cost here makes the real scan a warm one.
import { createRequire } from 'node:module';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';

const require = createRequire(import.meta.url);
const scanner = require('expo-modules-macros');
const modulesDir = join(process.cwd(), 'node_modules');
const roots = readdirSync(modulesDir)
  .filter((name) => name === 'expo' || name.startsWith('expo-'))
  .map((name) => join(modulesDir, name));

const started = Date.now();
const output = await scanner.scanModules(roots);
console.log(`expo scanner warm-up: ${output.modules.length} modules in ${roots.length} packages, ${Date.now() - started} ms`);
