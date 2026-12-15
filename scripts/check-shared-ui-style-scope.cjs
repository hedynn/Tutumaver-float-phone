const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const postcss = require('postcss');

const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const imports = [...read('app/globals.css').matchAll(/@import "\.\.\/(styles\/[^"]+)";/g)];
const keyframes = new Map();
for (const [, file] of imports) {
    postcss.parse(read(file), { from: file }).walkAtRules('keyframes', rule => {
        const definitions = keyframes.get(rule.params) ?? [];
        definitions.push(rule);
        keyframes.set(rule.params, definitions);
    });
}
assert.equal(keyframes.get('modalFadeIn')?.length, 1, 'global dialogs must not use another app’s animation');
assert.equal(keyframes.get('gameModalFadeIn')?.length, 1, 'game keeps its own entrance');
keyframes.get('modalFadeIn')[0].walkDecls('transform', () => assert.fail('shared fade moves the dialog'));
const gameStyle = read('styles/game.css');
assert.match(gameStyle, /\.game-modal-card\s*\{[^}]+animation:\s*gameModalFadeIn\b/);
const deck = read('styles/chat.css');
assert.equal([...deck.matchAll(/\.chat-photo-deck--mine\s*\{\s*flex-direction:\s*row-reverse;?\s*\}/g)].length, 1);
console.log('PASS shared dialogs fade in place, Game owns its entrance animation, and the photo deck direction is declared once');
