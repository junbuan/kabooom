// Runs the browser tests in several parts side by side, for a computer with cores to spare: it builds once, then gives each part
// its own server, port, database and mail folder (tests/e2e/e2e-env.mjs). Anything after the command goes to Playwright, and
// --parts=2 says how many: `npm run test:e2e:parallel -- --parts=2 --project=phone`. The default leaves a core or so free.
import { spawn, spawnSync } from 'node:child_process';
import { availableParallelism } from 'node:os';
import { createInterface } from 'node:readline';

// npm and npx are scripts on Windows, which only a shell can start.
const shell = process.platform === 'win32';
const args = process.argv.slice(2);
const asked = args.find(arg => arg.startsWith('--parts='));
const parts = asked ? Number(asked.slice('--parts='.length)) : Math.min(4, Math.max(1, Math.floor(availableParallelism() * 0.75)));
if (!Number.isInteger(parts) || parts < 1) {
  console.error('--parts must be a whole number, 1 or more');
  process.exit(1);
}
const forPlaywright = args.filter(arg => arg !== asked);

const built = spawnSync('npm', ['run', 'build'], { stdio: 'inherit', shell });
if (built.status !== 0) process.exit(built.status ?? 1);

/** Runs one part, with its number before each line it prints. Says how it ended. */
function run(part) {
  return new Promise(resolve => {
    const child = spawn('npx', ['playwright', 'test', `--shard=${part}/${parts}`, ...forPlaywright], {
      stdio: ['ignore', 'pipe', 'pipe'],
      shell,
      env: { ...process.env, E2E_SLOT: String(part), E2E_BUILT: '1' },
    });
    for (const stream of [child.stdout, child.stderr]) {
      createInterface({ input: stream }).on('line', line => console.log(`[${part}] ${line}`));
    }
    child.on('close', code => resolve({ part, code: code ?? 1 }));
  });
}

const results = await Promise.all(Array.from({ length: parts }, (_, i) => run(i + 1)));
const failed = results.filter(result => result.code !== 0).map(result => result.part);
console.log(failed.length === 0 ? `\nAll ${parts} parts passed.` : `\nFailed: part ${failed.join(', ')} of ${parts}. What went wrong is above, after [${failed[0]}].`);
process.exit(failed.length === 0 ? 0 : 1);
