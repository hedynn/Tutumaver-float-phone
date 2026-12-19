// Maintained sharing-edition regression suite. Legacy resource snapshots and excluded-app suites remain separate.
import {spawnSync} from 'node:child_process';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const checks=[
  "check-ytb-card-events.cjs",
  "check-ytb-shared.cjs",
  "check-ytb-engagement.cjs",
  "check-youtube-runtime.cjs",
  "check-memory-bounded.cjs",
  "check-live-memory-sync.cjs",
  "check-chat-memory-commit.cjs",
  "check-minimax-voices.cjs",
  "check-1102-followup.cjs",
  "check-1102-persistence.cjs",
  "check-storage-recovery.cjs",
  "check-android-runtime.cjs",
  "check-android-tts.cjs",
  "check-app-back.cjs",
  "check-browser-009.cjs",
  "check-chat-kakao-grouping.cjs",
  "check-chat-presentation.cjs",
  "check-checkphone-worldbook-scope.cjs",
  "check-cross-app-memory.cjs",
  "check-custom-app-sdk-consistency.mjs",
  "check-desktop-recents-dismiss.cjs",
  "check-desktop025.cjs",
  "check-face-menu-skins.cjs",
  "check-face-to-face-audit.cjs",
  "check-forward-refresh.cjs",
  "check-icity-backfill.cjs",
  "check-inspection-008.cjs",
  "check-inspection-revocation.cjs",
  "check-inspection-settings-008.cjs",
  "check-kakao-plugin.cjs",
  "check-language-proxy.cjs",
  "check-manual-memory.cjs",
  "check-manual-npc.cjs",
  "check-memory-1016.cjs",
  "check-memory-media-revision.cjs",
  "check-memory-raw-retention.cjs",
  "check-memory-save.cjs",
  "check-music-card-data.cjs",
  "check-music-group-share.cjs",
  "check-music-island.cjs",
  "check-netflix-frames.cjs",
  "check-netflix-room-actions.cjs",
  "check-netflix-summary-template.cjs",
  "check-netflix.cjs",
  "check-offline-empty-retry.cjs",
  "check-offline-reply-versions-ui.cjs",
  "check-offline-reply-versions.cjs",
  "check-offline-speech-scenes.cjs",
  "check-partial-generation.cjs",
  "check-personal-push-dist.mjs",
  "check-phone-access.cjs",
  "check-reading-fold.cjs",
  "check-reverse-phone-006.cjs",
  "check-reverse-phone.cjs",
  "check-share-kakao.cjs",
  "check-share-lock-startup.cjs",
  "check-share-shell-speech.cjs",
  "check-sms-one-use.cjs",
  "check-social-identities.cjs",
  "check-update-bridge.cjs",
  "check-user-photo-album.cjs",
  "check-vinyl-lyrics-widget.cjs",
  "check-wallet-reset-fixed.cjs",
  "check-wallet-tools-ui.cjs",
  "check-weverse-navigation-audit.cjs",
  "check-worldline-event-time.cjs",
  "check-worldline-shared.cjs"
];
let failures=0;
for(const file of checks){
 const result=spawnSync(process.execPath,[path.join(root,'scripts',file)],{cwd:root,encoding:'utf8',timeout:60000,maxBuffer:4*1024*1024});
 const passed=result.status===0&&!result.error;
 console.log(`${passed?'PASS':'FAIL'} ${file}`);
 if(!passed){failures++;process.stderr.write((result.stdout||'')+(result.stderr||''));if(result.error)console.error(result.error.message);}
}
console.log(`Share regressions: ${checks.length-failures}/${checks.length} passed.`);
if(failures)process.exitCode=1;
