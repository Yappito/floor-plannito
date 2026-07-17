import { execFileSync } from 'node:child_process';
import process from 'node:process';

const BASELINE_APPLICATION_COMMIT = 'ff17d0b764a7cdefcbfcdcf59c813acb1a7767f6';

function gitLines(args) {
  const output = execFileSync('git', args, { cwd: process.cwd(), encoding: 'utf8' });
  return output.split('\n').map((line) => line.trim()).filter(Boolean);
}

function assertAllowedSourceChanges(paths) {
  const unexpected = paths.filter((file) => file !== 'src/main.tsx' && !file.startsWith('src/performance/'));
  if (unexpected.length > 0) {
    throw new Error(`Historical P0.2 baseline capture found changed measured source outside the harness allowlist: ${unexpected.join(', ')}`);
  }
}

if (process.env.PLAYWRIGHT_PERFORMANCE_BASE_URL) {
  throw new Error('Historical P0.2 baseline capture must use the freshly built local preview server.');
}

const head = gitLines(['rev-parse', 'HEAD'])[0];
if (head !== BASELINE_APPLICATION_COMMIT) {
  throw new Error(`Historical P0.2 baseline capture requires HEAD ${BASELINE_APPLICATION_COMMIT}, found ${head}.`);
}

assertAllowedSourceChanges(gitLines(['diff', '--name-only', 'HEAD', '--', 'src']));
assertAllowedSourceChanges(gitLines(['ls-files', '--others', '--exclude-standard', '--', 'src']));
