"use client";

import { usePhoneHistory } from "./checkphone-history";
import { CheckPhoneAvatarImage } from "./checkphone-avatar";
import { useEffect, useMemo, useState } from "react";
import { useCheckPhoneRefresh } from "@/lib/checkphone-refresh-tracker";
import { ChevronLeft, Paperclip, RefreshCw, Star, Trash2, Edit2, Mail, Video, Archive, MoreVertical, ChevronDown, CornerUpLeft, CornerUpRight, Smile } from "lucide-react";
import { CheckPhoneBilingualText } from "@/components/checkphone/checkphone-bilingual-text";
import { CheckPhoneDebugErrorCard } from "@/components/checkphone/checkphone-debug-error-card";
import { ConfirmDialog } from "@/components/ui";
import type { Character } from "@/lib/character-types";
import type {
  CheckPhoneEmailPayload,
  CheckPhoneSnapshot,
} from "@/lib/checkphone-config";
import { generateCheckPhoneEmail } from "@/lib/checkphone-engine";
import { clearPhoneSnapshot, loadPhoneSnapshot, savePhoneSnapshot } from "@/lib/checkphone-storage";
import { normalizeBilingualTextInput } from "@/lib/bilingual-text";
import { splitCheckPhoneBilingualDisplay } from "@/lib/checkphone-bilingual-display";
import { checkPhoneHistoricalDisplayDay, checkPhoneRecordDate, sortCheckPhoneRecords } from "@/lib/checkphone-record-date";

type CheckPhoneEmailPageProps = {
  character: Character;
  onBack: () => void;
};

function formatEmailTimeLabel({ label, order }: ReturnType<typeof checkPhoneRecordDate>): string {
  const time = label.match(/日 (\d{2}:\d{2})$/)?.[1];
  if (order === null || !time) return label;
  const now = new Date();
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const day = Math.floor(order / 86_400_000) * 86_400_000;
  if (day === today) return `今天 ${time}`;
  if (day === today - 86_400_000) return `昨天 ${time}`;
  return label;
}

function getEmailListPlainText(text: string): string {
  const normalized = normalizeBilingualTextInput(text);
  return splitCheckPhoneBilingualDisplay(normalized)?.original ?? normalized;
}

function getEmailAvatarInitial(name: string, fallback = "?"): string {
  return getEmailListPlainText(name).match(/[\p{L}\p{N}]/u)?.[0].toUpperCase() || fallback;
}

export function CheckPhoneEmailPage({ character, onBack }: CheckPhoneEmailPageProps) {
  const [snapshot, setSnapshot] = useState<CheckPhoneSnapshot<CheckPhoneEmailPayload> | null>(null);
  const [selectedEmailId, setSelectedEmailId] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [loading, setLoading] = useCheckPhoneRefresh(character.id, "email", setSnapshot);
  const [error, setError] = useState<string | null>(null);
  const [debugRawOutput, setDebugRawOutput] = useState<string | null>(null);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const historyTools = usePhoneHistory(snapshot, setSnapshot, loading);

  useEffect(() => {
    let cancelled = false;
    setLoaded(false);
    setError(null);
    setDebugRawOutput(null);
    setSnapshot(null);
    setSelectedEmailId(null);
    (async () => {
      const cached = await loadPhoneSnapshot<CheckPhoneEmailPayload>(character.id, "email");
      if (cancelled) return;
      setSnapshot(cached);
      setLoaded(true);
    })();
    return () => {
      cancelled = true;
    };
  }, [character.id]);

  async function handleRefresh() {
    if (loading) return;
    if (!setLoading(true)) return;
    setError(null);
    setDebugRawOutput(null);
    const {
      payload,
      summary,
      error: nextError,
      debugRawOutput: nextDebugRawOutput,
    } = await generateCheckPhoneEmail(
      character.id,
      snapshot?.payload ?? null,
      snapshot?.updatedAt,
    );
    if (payload) {
      const now = new Date().toISOString();
      const nextSnapshot: CheckPhoneSnapshot<CheckPhoneEmailPayload> = {
        id: `${character.id}:email`,
        characterId: character.id,
        appId: "email",
        generatedAt: snapshot?.generatedAt ?? now,
        updatedAt: now,
        summary,
        payload,
      };
      await savePhoneSnapshot(nextSnapshot);
      setSnapshot(nextSnapshot);
      setSelectedEmailId(null);
    }
    setError(nextError ?? null);
    setDebugRawOutput(nextDebugRawOutput ?? null);
    setLoading(false);
    setLoaded(true);
  }

  async function handleClear() {
    if (loading) return;
    await clearPhoneSnapshot(character.id, "email");
    setSnapshot(null);
    setSelectedEmailId(null);
    setError(null);
    setDebugRawOutput(null);
    setLoaded(true);
    setConfirmClearOpen(false);
  }

  const payload = snapshot?.payload ?? null;
  const referenceIso = snapshot?.updatedAt ?? snapshot?.generatedAt;
  const emails = useMemo(() => {
    const dated = (payload?.emails ?? []).map(email => ({
      email,
      date: checkPhoneRecordDate(checkPhoneHistoricalDisplayDay(email,email.timeLabel) || email.timeLabel, referenceIso),
    }));
    return sortCheckPhoneRecords(dated, item => item.date.order);
  }, [payload?.emails, referenceIso]);
  const activeEmail = useMemo(
    () => emails.find(({ email }) => email.id === selectedEmailId)?.email ?? null,
    [emails, selectedEmailId],
  );

  // A simple deterministic color generator for avatars
  const getAvatarColor = (name: string) => {
    const colors = [
      "#ef5350", "#ec407a", "#ab47bc", "#7e57c2", "#5c6bc0", 
      "#42a5f5", "#26c6da", "#26a69a", "#66bb6a", "#9ccc65", 
      "#ffa726", "#ff7043", "#8d6e63", "#78909c"
    ];
    let hash = 0;
    for (let i = 0; i < name.length; i++) hash = name.charCodeAt(i) + ((hash << 5) - hash);
    return colors[Math.abs(hash) % colors.length];
  };

  return (
    <div className="cp-email-module">
      {/* 
        LIST VIEW 
      */}
      {!activeEmail && (
        <div className="cp-email-list-view">
          <header className="cp-email-md-appbar">
            <div className="cp-email-search-bar">
              <button 
                 className="cp-email-icon-btn" 
                 onClick={onBack} 
                 title="返回桌面"
              >
                <ChevronLeft size={24} strokeWidth={2.5} color="#444746" />
              </button>
              <input type="text" placeholder="搜索邮件" className="cp-email-search-input" readOnly />
              <button
                 className="cp-email-icon-btn"
                 onClick={handleRefresh}
                 disabled={loading}
                 title="刷新邮件"
                 style={{ transform: "translateX(8px)" }}
              >
                <RefreshCw size={20} className={loading ? "cp-spin" : ""} color="#444746" />
              </button>
              <button
                 className="cp-email-icon-btn"
                 onClick={() => setConfirmClearOpen(true)}
                 title="清空缓存"
              >
                <Trash2 size={20} color="#444746" />
              </button>
              <div className="cp-email-search-avatar">
                {getEmailAvatarInitial(character.name, 'U')}
              </div>
            </div>
          </header>

          <div className="cp-email-list-container">
            {payload ? <div className="cp-email-list-label">主要</div> : null}

            {loading && (
              <div className="cp-email-status">正在刷新...</div>
            )}
            
            {loaded && !payload && !loading && (
              <div className="cp-email-status cp-empty-copy">
                <p>暂无邮件内容</p>
                <span>点刷新同步收件箱和邮件记录</span>
              </div>
            )}

            {error ? <CheckPhoneDebugErrorCard error={error} debugRawOutput={debugRawOutput} /> : null}

            {payload && (
              <div className="cp-email-list">
                {emails.map(({ email, date }) => {
                  const avatarStyle = { background: getAvatarColor(email.senderName), color: "#fff" };

                  return (
                    historyTools.row("emails", email, <button
                      data-list-item={email.id} key={email.id}
                      type="button"
                      className={`cp-email-item ${email.unread ? "is-unread" : ""}`}
                      onClick={() => setSelectedEmailId(email.id)}
                    >
                      <div className="cp-email-item-avatar" style={avatarStyle}>
                        <CheckPhoneAvatarImage label={email.senderName} fallback={getEmailAvatarInitial(email.senderName)} />
                      </div>
                      <div className="cp-email-item-content">
                        <div className="cp-email-item-header">
                          <strong className="cp-email-item-sender">
                            {email.unread && email.senderName.includes("Google") && <span className="cp-email-check-icon">✅</span>}
                            <span className="cp-email-item-sender-name">{getEmailListPlainText(email.senderName)}</span>
                          </strong>
                          <span className="cp-email-item-time">{formatEmailTimeLabel(date)}</span>
                        </div>
                        <div className="cp-email-item-subject">
                          {getEmailListPlainText(email.subject)}
                        </div>
                        <div className="cp-email-item-preview">
                          {getEmailListPlainText(email.preview)}
                        </div>
                      </div>
                      <div className="cp-email-item-actions">
                        <Star size={20} strokeWidth={email.starred ? 2.5 : 1.5} className={email.starred ? 'cp-email-star-active' : 'cp-email-star'} />
                      </div>
                    </button>)
                  );
                })}
              </div>
            )}
          </div>

          <button className="cp-email-fab" type="button">
            <Edit2 size={20} strokeWidth={2.5} color="#001d35" />
            <span style={{ color: "#001d35", fontWeight: 500 }}>写邮件</span>
          </button>

          <nav className="cp-email-bottom-nav">
            <div className="cp-email-nav-item is-active">
              <div className="cp-email-nav-icon-wrapper">
                <Mail size={22} fill="currentColor" />
              </div>
            </div>
            <div className="cp-email-nav-item">
              <div className="cp-email-nav-icon-wrapper">
                <Video size={24} strokeWidth={1.5} />
              </div>
            </div>
          </nav>
        </div>
      )}

      {/* 
        DETAIL VIEW 
      */}
      {payload && activeEmail && (
        <div className="cp-email-detail-view">
          <header className="cp-email-detail-topbar">
            <button className="cp-email-icon-btn" onClick={() => setSelectedEmailId(null)}>
               <ChevronLeft size={24} />
            </button>
            <div className="cp-email-detail-top-actions">
              <button className="cp-email-icon-btn"><Archive size={20} /></button>
              <button className="cp-email-icon-btn"><Mail size={20} /></button>
              <button className="cp-email-icon-btn"><MoreVertical size={20} /></button>
            </div>
          </header>

          <div className="cp-email-detail-scroll">
            <div className="cp-email-detail-subject-row">
               <div className="cp-email-detail-subject-text">
                 <h2><CheckPhoneBilingualText text={activeEmail.subject} tone="email" variant="inline" /></h2>
                 <span className="cp-email-tag">收件箱</span>
               </div>
               <button className="cp-email-star-btn">
                 <Star size={22} strokeWidth={1.5} />
               </button>
            </div>

            <div className="cp-email-detail-sender-row">
              <div className="cp-email-item-avatar" style={{ background: getAvatarColor(activeEmail.senderName), color: "#fff" }}>
                <CheckPhoneAvatarImage label={activeEmail.senderName} fallback={getEmailAvatarInitial(activeEmail.senderName)} />
              </div>
              <div className="cp-email-detail-sender-info">
                <div className="cp-email-sender-name-line">
                  <strong>{activeEmail.senderName}</strong>
                  <span className="cp-email-detail-time">{formatEmailTimeLabel(checkPhoneRecordDate(checkPhoneHistoricalDisplayDay(activeEmail,activeEmail.timeLabel) || activeEmail.timeLabel, referenceIso))}</span>
                </div>
                <div className="cp-email-detail-to">
                  发给 me <ChevronDown size={14} />
                </div>
              </div>
              <div className="cp-email-detail-sender-actions">
                <button className="cp-email-icon-btn"><Smile size={20}/></button>
                <button className="cp-email-icon-btn"><CornerUpLeft size={20}/></button>
                <button className="cp-email-icon-btn"><MoreVertical size={20}/></button>
              </div>
            </div>

            <div className="cp-email-detail-body">
              <CheckPhoneBilingualText text={activeEmail.body} tone="email" />
              {activeEmail.attachmentLabel ? (
                <div className="cp-email-attachment">
                  <Paperclip size={14} />
                  {activeEmail.attachmentLabel}
                </div>
              ) : null}
            </div>
          </div>

          <div className="cp-email-detail-bottom-actions">
             <button className="cp-email-action-pill"><CornerUpLeft size={16}/> 回复</button>
             <button className="cp-email-action-pill"><CornerUpRight size={16}/> 转发</button>
             <button className="cp-email-action-circle"><Smile size={18}/></button>
          </div>
        </div>
      )}

      {historyTools.panel}
      {confirmClearOpen && (
        <ConfirmDialog
          title="清空邮箱内容？"
          message="确认后会清空当前邮箱缓存。之后重新刷新时，不会再带入旧邮箱内容。"
          variant="danger"
          confirmLabel="确认清空"
          cancelLabel="取消"
          onConfirm={handleClear}
          onCancel={() => setConfirmClearOpen(false)}
        />
      )}
    </div>
  );
}
