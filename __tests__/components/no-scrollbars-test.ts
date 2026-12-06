/// <reference types="node" />
import { readdirSync, readFileSync, statSync } from 'fs';
import { join, relative } from 'path';
import ts from 'typescript';

// The app shows no scrollbars anywhere: every scroller must turn off the indicator for its direction.
const SRC = join(__dirname, '..', '..', 'src');
const SCROLLERS = new Set(['ScrollView', 'FlatList', 'SectionList', 'Animated.ScrollView', 'Animated.FlatList']);

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return files(path);
    return name.endsWith('.tsx') ? [path] : [];
  });
}

function hasFalse(attrs: ts.JsxAttributes, name: string) {
  return attrs.properties.some(
    (a) =>
      ts.isJsxAttribute(a) &&
      a.name.getText() === name &&
      !!a.initializer &&
      ts.isJsxExpression(a.initializer) &&
      a.initializer.expression?.kind === ts.SyntaxKind.FalseKeyword,
  );
}

test('every scroller hides its scroll indicator', () => {
  const missing: string[] = [];
  for (const file of files(SRC)) {
    const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const visit = (node: ts.Node) => {
      if ((ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) && SCROLLERS.has(node.tagName.getText())) {
        const horizontal = node.attributes.properties.some((a) => ts.isJsxAttribute(a) && a.name.getText() === 'horizontal');
        const prop = horizontal ? 'showsHorizontalScrollIndicator' : 'showsVerticalScrollIndicator';
        if (!hasFalse(node.attributes, prop)) {
          const { line } = source.getLineAndCharacterOfPosition(node.getStart());
          missing.push(`${relative(SRC, file)}:${line + 1} needs ${prop}={false}`);
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  expect(missing).toEqual([]);
});
