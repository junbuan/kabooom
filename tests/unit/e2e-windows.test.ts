// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';

/**
 * Every browser test takes `test` from tests/e2e/test.ts, which closes the windows a test opens for a second person. With Playwright's own
 * `test` they stay open to the end of the run, over a hundred of them, and the browser gets too busy to draw the page being tested.
 */
const files = readdirSync('tests/e2e').filter(name => name.endsWith('.ts') && name !== 'test.ts');

describe('the browser tests', () => {
  it.each(files)('%s leaves no window open behind it', name => {
    const [taken] = readFileSync(`tests/e2e/${name}`, 'utf8').match(/^import \{[^}]*\btest\b[^}]*\} from '[^']+';$/m) ?? [];
    if (taken !== undefined) expect(taken).toMatch(/ from '\.\/test';$/);
  });
});
