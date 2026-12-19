const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '../design/chat-kkt');
const destination = process.argv.slice(2).find(arg => !arg.startsWith('--'));
const out = destination ? path.resolve(destination) : path.join(root, 'dist');
fs.mkdirSync(out, { recursive: true });
const common = fs.readFileSync(path.join(root, 'common.css'), 'utf8');
const translation = fs.readFileSync(path.join(root, 'translation-subtitles.css'), 'utf8');
// Keep the editable parameters first, followed by a fully removable translation block.
const paramsEnd = common.indexOf('/* ===== 内部图片资源');
const bodyStart = common.indexOf('@layer');
const assets = common.slice(paramsEnd, bodyStart); 
const params = common.slice(0, paramsEnd).replace(/(:root\.chat-room-wrapper\s*\{\s*--ii-self-avatar-display:[^}]+\})/, '/* ===== 默认隐藏我方头像和网名 BEGIN：想显示时删除本整块 ===== */\n$1\n/* ===== 默认隐藏我方头像和网名 END ===== */');
const body = common.slice(bodyStart);
for (const [kind, version, name] of [['glass','0.30.4','悬浮玻璃'], ['flat','1.4.4','经典平面']]) {
  const chrome = fs.readFileSync(path.join(root, `${kind}-chrome.css`), 'utf8');
  const css = `/* ${name} KKT v${version}。JS v0.13.2。单聊/群聊、日间/夜间共用。\n 两版由同一份共通源码生成；只区分顶栏、底栏、引用/回复。完整替换旧 CSS。\n 默认继承消息列表头像轮廓，双方36px；常用参数在下方，隐藏我方身份块可整块删除。 */\n@layer ii-kkt-room-palette.ii-layout, ii-kkt-room-palette.ii-translation;\n/* ===== 00 共通手动参数 BEGIN ===== */\n${params}\n/* ===== 00 共通手动参数 END ===== */\n${assets}\n/* ===== 内部图片资源与图标URL END ===== */\n/* ===== 翻译模块 BEGIN：替换翻译风格时完整替换本区 ===== */\n${translation}\n/* ===== 翻译模块 END ===== */\n/* ===== 共通气泡/布局/语音/卡片 BEGIN：两版逐字一致 ===== */\n${body}\n/* ===== 共通气泡/布局/语音/卡片 END ===== */\n/* ===== ${name}专用：仅顶栏、底栏、引用/回复 BEGIN ===== */\n${chrome}\n/* ===== ${name}专用 END ===== */\n`;
  fs.writeFileSync(path.join(out, `ii-chat-kkt-${kind}-v${version}.css`), css);
}
fs.copyFileSync(path.join(root, 'translation-subtitles.css'), path.join(out, 'translation-subtitles.css'));
console.log(`Built both styles from one shared source: ${out}`);

if (process.argv.includes('--sync-builtins')) {
  const cssFile = path.join(root, '../../lib/builtin-chat-css.ts');
  // Keep the two exported strings byte-for-byte identical to the standalone files.
  // Store the shared layout once in the client bundle.
  const skins = [
    ['builtin-kakao-single', 'kakao经典悬浮ui', 'ii-chat-kkt-glass-v0.30.4.css'],
    ['builtin-kakao-group', 'kakao经典平面ui', 'ii-chat-kkt-flat-v1.4.4.css'],
  ];
  let shared;
  const rows = skins.map(([id, name, filename]) => {
    const css = fs.readFileSync(path.join(out, filename), 'utf8');
    const start = css.indexOf('@layer');
    const end = css.indexOf('\n', css.indexOf('/* ===== 共通气泡/布局/语音/卡片 END ===== */'));
    if (start < 0 || end <= start) throw new Error('Missing common CSS markers');
    const middle = css.slice(start, end);
    if (shared !== undefined && shared !== middle) throw new Error('Inconsistent common CSS');
    shared = middle;
    const meta = { id, name, target: 'chat_session', createdAt: '2026-11-20T00:00:00.000Z', builtIn: true };
    return `  { ...${JSON.stringify(meta)}, css: [${JSON.stringify(css.slice(0, start))}, sharedLayout, ${JSON.stringify(css.slice(end))}].join("") }`;
  });
  fs.writeFileSync(cssFile, [
    '// Optional conversation skins; generated from design/chat-kkt.',
    `const sharedLayout = ${JSON.stringify(shared)};`,
    'export const BUILTIN_CHAT_CSS_SCHEMES = [',
    rows.join(',\n'),
    '];', '',
  ].join('\n'));
  const source = fs.readFileSync(path.join(root, 'common.js'), 'utf8');
  const ts = require('typescript');
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const module = { exports: {} };
  new Function('module', 'exports', code)(module, module.exports);
  fs.writeFileSync(path.join(root, '../../lib/builtin-chat-plugin.ts'), '// Opt-in plugin; upgrades preserve enabled state and settings.\nexport const BUILTIN_KAKAO_PLUGIN_CODE = ' + JSON.stringify(source) + ';\nexport const BUILTIN_KAKAO_PLUGIN_MANIFEST = ' + JSON.stringify(module.exports.default.manifest) + ';\n');
}
