// Sharing-edition boundaries. Read the actual client import graph, not stale build output.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import ts from 'typescript';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = name => fs.readFileSync(path.join(root, name), 'utf8');
const config = JSON.parse(read('capacitor.config.json'));
const version = JSON.parse(read('mobile/version.json'));
assert.equal(config.appId, 'tutumaver.float.phone');
assert.equal(version.applicationId, config.appId, 'native update identity agrees with Capacitor');
assert(read('android/app/build.gradle').includes(`applicationId "${config.appId}"`));
assert.equal(config.server.hostname, 'localhost');
assert(!config.server.url, 'APK loads its bundled assets');
assert(!fs.existsSync(path.join(root, 'lib/black-market-scene-engine.ts')), 'retired theater engine stays removed');
assert(fs.existsSync(path.join(root, 'components/story/story-app-base.tsx')), 'standalone story app stays available');
assert(fs.existsSync(path.join(root, 'components/checkphone/checkphone-youtube-page.tsx')), 'Check Phone YouTube stays available');

const visited = new Set();
function resolveImport(owner, specifier) {
  if (!specifier.startsWith('.') && !specifier.startsWith('@/')) return null;
  const base = specifier.startsWith('@/') ? path.join(root, specifier.slice(2)) : path.resolve(path.dirname(owner), specifier);
  return ['', '.ts', '.tsx', '.js', '/index.ts', '/index.tsx'].map(ext => base + ext)
    .find(file => fs.existsSync(file) && fs.statSync(file).isFile() && /\.[jt]sx?$/.test(file));
}
function visit(file) {
  if (visited.has(file)) return;
  visited.add(file);
  const relative = path.relative(root, file).replaceAll(path.sep, '/');
  assert(!/^(components\/offstage\/|lib\/(cocreate-|vn-|offstage-|personality-prompt-engine|wish-preset))/.test(relative), `excluded client module reached: ${relative}`);
  const ast = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
  const refs = [];
  function scan(node) {
    if (ts.isImportDeclaration(node) && !node.importClause?.isTypeOnly && ts.isStringLiteral(node.moduleSpecifier)) {
      // An import containing only named type specifiers has no runtime edge.
      const bindings = node.importClause?.namedBindings;
      if (!(bindings && ts.isNamedImports(bindings) && !node.importClause.name && bindings.elements.length && bindings.elements.every(el => el.isTypeOnly))) refs.push(node.moduleSpecifier.text);
    } else if (ts.isExportDeclaration(node) && !node.isTypeOnly && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) refs.push(node.moduleSpecifier.text);
    else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword && ts.isStringLiteral(node.arguments[0])) refs.push(node.arguments[0].text);
    ts.forEachChild(node, scan);
  }
  scan(ast);
  for (const ref of refs) { const target = resolveImport(file, ref); if (target) visit(target); }
}
visit(path.join(root, 'mobile/entry.tsx'));
assert(visited.has(path.join(root, 'components/ytb/ytb-app.tsx')), 'YouTube is connected to the sharing client');
assert(visited.has(path.join(root, 'components/netflix/netflix-app.tsx')), 'Netflix remains connected to the client');
assert(visited.has(path.join(root, 'components/story/story-app-base.tsx')), 'standalone story app remains connected');
assert(visited.has(path.join(root, 'components/checkphone/checkphone-youtube-page.tsx')), 'Check Phone YouTube remains connected');
assert(read('lib/weverse-live-memory.ts').includes('if (live.official ||'), 'official Weverse lives stay outside memory');
console.log(`PASS share source: native identity, bundled origin, ${visited.size} client modules, Netflix and Check Phone retained; YouTube connected; excluded offstage/personality/WISH/theater stay absent.`);
