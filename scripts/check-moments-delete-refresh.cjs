// Render the real feed and dialogs against local fixtures; no IndexedDB or model API.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const React = require('react');
const { JSDOM } = require('jsdom');

const dom = new JSDOM('<div id="app"></div>', { url: 'https://moments-test.invalid' });
const { window } = dom;
for (const name of ['window', 'document', 'HTMLElement', 'CustomEvent']) global[name] = window[name];
global.IS_REACT_ACT_ENVIRONMENT = true;
const createdAt = new Date().toISOString();
let posts = ['first', 'second'].map(id => ({
    id, authorType: 'user', authorId: 'user', content: id, likes: [], createdAt,
}));
let comments = [
    { id: 'target', postId: 'first', authorType: 'npc', authorId: 'n', authorName: '测试', content: '目标根评论', createdAt },
    { id: 'unrelated', postId: 'second', authorType: 'npc', authorId: 'n', content: '无关评论', createdAt },
];
const deletedPosts = [], deletedComments = [];
let postReads = 0, unreadReads = 0;
const noop = () => {}, nil = () => null, empty = () => [], config = () => ({});
function load(file, mocks = {}) {
    const m = { exports: {} };
    const code = ts.transpileModule(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), {
        compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, esModuleInterop: true, jsx: ts.JsxEmit.ReactJSX },
    }).outputText;
    new Function('require', 'module', 'exports', code)(name => mocks[name] ?? require(name), m, m.exports);
    return m.exports;
}
const mocks = {
    '@/lib/moments-storage': {
        hydrateMomentsStorage: async () => {},
        getAllPosts: () => { postReads++; return posts; },
        getUnreadMomentsNotifications: () => { unreadReads++; return []; },
        loadMomentComments: id => comments.filter(comment => comment.postId === id),
        deleteMomentPost: id => {
            deletedPosts.push(id);
            posts = posts.filter(post => post.id !== id);
            comments = comments.filter(comment => comment.postId !== id);
        },
        collectMomentCommentThread: (postId, id) => new Set(comments.filter(c => c.postId === postId && c.id === id).map(c => c.id)),
        deleteMomentCommentThread: (postId, id, ids) => {
            assert(ids.has(id));
            deletedComments.push(id);
            comments = comments.filter(c => c.postId !== postId || !ids.has(c.id));
            return true;
        },
        saveMomentsLastSeen: noop, addMomentComment: config, toggleMomentLike: noop,
        loadMomentsConfig: config, updateMomentPost: noop, updateMomentComment: noop,
    },
    '@/lib/chat-screenshot': { takeMomentScreenshot: nil },
    './use-chat-user-avatar': { useChatUserAvatar: nil },
    '@/lib/chat-storage': { loadChatContacts: empty },
    '@/lib/settings-storage': { resolveUserIdentity: () => ({ name: '测试账号' }), USER_IDENTITIES_UPDATED_EVENT: 'fixture-identity' },
    '@/lib/chat-asset-storage': { saveChatImageToIndexedDB: nil, getChatImageFromIndexedDB: nil },
    './moments-compose': { MomentsCompose: nil },
    '@/lib/moments-profile': {
        getMomentsScreenName: () => '测试账号', getMomentsSignature: () => '', saveMomentsProfile: noop,
        getFeaturedPhotos: empty, getMyMomentsPhotos: empty, getPostPhotos: empty, addFeaturedPhoto: noop,
        removeFeaturedPhoto: noop, addManualPhoto: noop, removeAlbumPhoto: noop, getMomentsMusicId: nil, setMomentsMusicId: noop,
    },
    '@/lib/moments-image-upload': { saveMomentsImage: nil },
    './moments-photo': { MomentsPhotoImage: nil, useMomentsPhotoUrl: nil },
    '@/lib/music-storage': { loadAllTracks: async () => [] },
    '@/lib/music-context': { useMusicControlsOptional: nil },
    '@/lib/kv-db': { kvGet: nil, kvSet: noop, registerKvMigration: noop },
    '@/lib/moments-engine': { onUserComment: noop, MOMENT_PHOTO_GENERATION_FAILED_EVENT: 'fixture-failure' },
    './generated-image-error-dialog': { GeneratedImageErrorDialog: nil },
    '@/components/media/text-image': { TextImage: nil },
    '@/components/once-media': { OnceMedia: nil },
    '@/components/chat/message-bubble': { MediaImageWithPreview: nil },
    '@/components/chat/media-preview-overlay': { MediaPreviewOverlay: nil },
    '@/lib/character-storage': { loadCharacters: empty },
    '@/lib/chat-profile-storage': { resolveChatCharacterAvatar: nil, resolveChatCharacterDisplayName: c => c.name },
    '@/lib/bilingual-text': { splitBilingualText: original => ({ original, translation: null }) },
    '@/lib/generated-image-retry': { retryMomentGeneratedPhoto: noop },
    '@/lib/image-generation-service': { hasCharacterReferenceImage: () => false },
    './chat-fallback-avatar': { CHAT_FALLBACK_AVATAR_SRC: 'fixture-avatar.png' },
    '@/lib/back-navigation': { useAppBack: noop },
    './moment-comment-confirm.module.css': { overlay: 'fixture-overlay', centered: 'fixture-centered', preview: 'fixture-preview' },
};
mocks['@/lib/moments-comment-threading'] = load('lib/moments-comment-threading.ts');
mocks['@/lib/system-style'] = load('lib/system-style.ts', mocks);
mocks['@/components/ui/modal'] = load('components/ui/modal.tsx', mocks);
mocks['@/components/ui/page-shell'] = load('components/ui/page-shell.tsx', mocks);
mocks['./moment-post-card'] = load('components/chat/moment-post-card.tsx', mocks);
const { MomentsFeed } = load('components/chat/moments-feed.tsx', mocks);
const app = require('react-dom/client').createRoot(document.getElementById('app'));
const find = selector => document.querySelector(selector);
const button = text => Array.from(find('.fixture-centered').querySelectorAll('button')).find(el => el.textContent === text);
const click = el => React.act(() => el.click());
const withoutRefresh = () => assert.deepEqual([postReads, unreadReads], [0, 0]);
const once = () => assert.deepEqual([postReads, unreadReads], [1, 1], 'refresh posts and unread notifications once');
const reset = () => { postReads = unreadReads = 0; };

(async () => {
    try {
        await React.act(async () => app.render(React.createElement(MomentsFeed, { onCloseApp: noop })));
        once();
        reset();
        const feed = find('.moments-feed-page > .page-body');
        const first = '[data-moment-post-id="first"]';
        const second = '[data-moment-post-id="second"]';
        const commentDelete = find(first + ' [aria-label="删除评论"]');
        const postDelete = find(second + ' .feed-post-delete-btn');
        feed.scrollTop = 125;
        click(commentDelete);
        assert(find('.fixture-centered').textContent.includes('目标根评论'));
        click(button('取消'));
        withoutRefresh();
        assert.equal(feed.scrollTop, 125);
        assert.deepEqual(deletedComments, []);
        click(commentDelete);
        click(button('删除'));
        once();
        assert.deepEqual(deletedComments, ['target']);
        assert(find(second).textContent.includes('无关评论'));

        reset();
        click(postDelete);
        click(button('取消'));
        withoutRefresh();
        assert.equal(feed.scrollTop, 125);
        assert.deepEqual(deletedPosts, []);
        click(postDelete);
        click(button('删除'));
        once();
        assert.deepEqual(deletedPosts, ['second']);
        assert(!find(second));
        assert(find(first));

        reset();
        React.act(() => window.dispatchEvent(new CustomEvent('moments-updated')));
        once(); // Preserve updates from other modules.
        console.log('PASS Moments centered cancel keeps scroll and never writes; confirm deletes only the target and refreshes once');
    } finally {
        React.act(() => app.unmount());
        window.close();
    }
})().catch(error => { console.error(error); process.exitCode = 1; });
