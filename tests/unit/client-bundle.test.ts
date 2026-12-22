import { existsSync, globSync, readFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import ts from 'typescript';
import { describe, it, expect } from 'vitest';

/**
 * Every page sends src/scripts/main.ts to the browser, with all that it imports. One small helper taken from the wrong file once brought
 * the database's schema and library and the form validator along: most of the script, on every phone, for nothing.
 */

/** As the project itself is compiled (tsconfig.json): an import of types goes away, and any other stays. */
const compilerOptions = { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ESNext, verbatimModuleSyntax: true };

/** Follows a script's imports as the bundler does. */
function reachedFrom(entry: string): { files: string[]; packages: string[] } {
  const files = new Set([resolve(entry)]);
  const packages = new Set<string>();
  for (const file of files) {
    const { outputText } = ts.transpileModule(readFileSync(file, 'utf8'), { compilerOptions });
    for (const { fileName } of ts.preProcessFile(outputText).importedFiles) {
      if (!fileName.startsWith('.')) {
        packages.add(fileName);
        continue;
      }
      const path = resolve(dirname(file), fileName);
      const found = [path, `${path}.ts`, `${path}/index.ts`].find(candidate => existsSync(candidate) && candidate.endsWith('.ts'));
      if (!found) throw new Error(`${relative('.', file)} imports ${fileName}, which is not there`);
      files.add(found);
    }
  }
  return { files: [...files].map(file => relative('.', file)), packages: [...packages].sort() };
}

describe('what is sent to the browser', () => {
  const { files, packages } = reachedFrom('src/scripts/main.ts');

  it('is followed all the way', () => {
    expect(files).toContain('src/scripts/receipt.ts');
    expect(files).toContain('src/lib/currency.ts');
  });

  it("has none of the server's own code", () =>
    expect(files.filter(file => /^src\/(actions|middleware|pages|lib\/(db|mail|auth\/index))/.test(file))).toEqual([]));

  // A new one is worth weighing first: everyone downloads it, on the first page they open. The sign-in library is fetched only where it is used.
  it('uses only these packages', () =>
    expect(packages).toEqual(['astro:transitions/client', 'better-auth/client', 'better-auth/client/plugins']));

  // An HTML comment goes out with every page, and an icon's went out once for each icon on it. {/* This kind */} stays here.
  it('leaves out the notes we write for ourselves', () =>
    expect(globSync('src/**/*.astro').filter(file => readFileSync(file, 'utf8').includes('<!--'))).toEqual([]));
});
