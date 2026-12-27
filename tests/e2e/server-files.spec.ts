import { globSync, readFileSync } from 'node:fs';
import { isBuiltin } from 'node:module';
import ts from 'typescript';
import { test, expect } from './test';

/**
 * A server that is just starting loads its files before it can answer whoever woke it up. Left in node_modules the libraries were nearly
 * all of them, over 800, and the first page took three to four times as long. The build packs them in (packLibraries in
 * astro.config.mjs), and an upgrade could undo that without anything looking wrong.
 */

/** What a built file imports by name, at once or later. It is parsed in full: the libraries' own comments are full of examples of imports. */
function importedBy(file: string): string[] {
  const names: string[] = [];
  const look = (node: ts.Node): void => {
    const name = ts.isImportDeclaration(node) || ts.isExportDeclaration(node) ? node.moduleSpecifier
      : ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword ? node.arguments[0] : undefined;
    if (name && ts.isStringLiteralLike(name)) names.push(name.text);
    ts.forEachChild(node, look);
  };
  look(ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.ESNext));
  return names;
}

test('the built server brings its libraries with it, except the three that have to stay outside', () => {
  const outside = new Set(globSync('dist/server/**/*.mjs').flatMap(importedBy).filter(name => !name.startsWith('.') && !isBuiltin(name)));
  expect([...outside].sort()).toEqual(['@google/genai', 'nodemailer', 'sharp']);
});
