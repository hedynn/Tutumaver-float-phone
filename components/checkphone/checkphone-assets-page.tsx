"use client";

import { useCheckPhoneRefresh } from "@/lib/checkphone-refresh-tracker";
import { WalletPanel } from "@/components/chat/wallet-panel";
import { refreshWalletLiving } from "@/lib/wallet-life-generation";
import type { Character } from "@/lib/character-types";

export function CheckPhoneAssetsPage({ character, onBack }: { character: Character; onBack: () => void }) {
  const [loading, setLoading] = useCheckPhoneRefresh(character.id, "assets");
  const setError = (message:string)=>{if(message)window.dispatchEvent(new CustomEvent("global-notice",{detail:message}));};
  async function refresh() {
    if (loading) return;
    setLoading(true); setError("");
    try {
      const result = await refreshWalletLiving(character.id, "checkphone_assets");
      if (result.skipped) setError(`${result.skipped} 条流水的账户、币种或余额不符合要求，已跳过。`);
      else if (!result.count) setError("账户已同步，本次没有新增流水。");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "刷新失败"); }
    finally { setLoading(false); }
  }
  return (
    <div
      className="cp-checkphone-assets-wallet"
      style={{ height: "100%", position: "relative" }}
    >
      <WalletPanel ownerId={character.id} ownerName={character.name} readOnly onBack={onBack} onRefresh={refresh} refreshLoading={loading}/>
    </div>
  );
}
