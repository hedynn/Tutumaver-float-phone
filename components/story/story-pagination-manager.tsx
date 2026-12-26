"use client";

import { StorySearch, type StorySearchTarget } from "./story-search";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  ArrowDownTrayIcon,
  PlusIcon,
  TrashIcon,
  XMarkIcon,
} from "@heroicons/react/24/solid";
import { Avatar } from "@/components/ui/primitives";
import type { Character } from "@/lib/character-types";
import type { StoryGroup, StorySession } from "@/lib/story-storage";
import { fileToUserAvatarDataUrl } from "@/lib/user-avatar-image";

export type StoryBranchCreateInput = {
  name: string;
  inheritRecentMemory: boolean;
  independentStory: boolean;
};

type StoryPaginationManagerProps = {
  onDirectClose?: () => void;
  characters: Character[];
  activeCharacterId: string;
  activeGroupId: string;
  groups: StoryGroup[];
  sessions: StorySession[];
  activeSessionId: string;
  userName: string;
  solo: boolean;
  soloName: string;
  soloAvatar?: string;
  onSoloSelect: () => void;
  onCharacterChange: (characterId: string) => void;
  onGroupSelect: (groupId: string) => void;
  onGroupCreate: (characterIds: string[], name: string) => void;
  onGroupRename: (groupId: string, name: string) => void;
  onGroupDelete: (groupId: string) => void;
  summaryTag?: string;
  onSearchResult: (hit: StorySearchTarget) => void;
  onSessionSelect: (sessionId: string) => void;
  onBranchCreate: (input: StoryBranchCreateInput) => void;
  onBranchDelete: (sessionIds: string[]) => void;
  onSessionUpdate: (sessionId: string, updates: Partial<StorySession>) => void;
  onExportSession: (sessionId: string) => void;
  onExportAll: () => void;
};

function AvatarCollage({ characters, large = false, customAvatar }: { characters: Character[]; large?: boolean; customAvatar?: string }) {
  if (customAvatar) {
    return <span className={`story-custom-avatar${large ? " is-large" : ""}`}><img src={customAvatar} alt="剧情头像" /></span>;
  }
  const visible = characters.slice(0, 4);
  if (visible.length <= 1) {
    const character = visible[0];
    return <Avatar src={character?.avatar || undefined} name={character?.name || "剧情"} size="lg" />;
  }
  return (
    <div className={`story-group-avatar-grid${large ? " is-large" : ""}`} data-count={Math.min(visible.length, 4)}>
      {visible.map((character) => (
        <span key={character.id}><Avatar src={character.avatar || undefined} name={character.name} size={large ? "lg" : "sm"} /></span>
      ))}
    </div>
  );
}

export function StoryPaginationManager(props: StoryPaginationManagerProps) {
  const [searchOpen, setSearchOpen] = useState(false);
  const [catalogOpen, setCatalogOpen] = useState(Boolean(props.onDirectClose));
  const closeCatalog = props.onDirectClose ?? (() => setCatalogOpen(false));
  const [groupModalOpen, setGroupModalOpen] = useState(false);
  const [branchModalOpen, setBranchModalOpen] = useState(false);
  const [selectedCharacterIds, setSelectedCharacterIds] = useState<string[]>([]);
  const [groupName, setGroupName] = useState("");
  const [branchName, setBranchName] = useState("");
  const [inheritRecentMemory, setInheritRecentMemory] = useState(false);
  const [independentStory, setIndependentStory] = useState(true);
  const [deleteSelection, setDeleteSelection] = useState<string[]>([]);
  const [tagDraft, setTagDraft] = useState("");
  const storyAvatarInputRef = useRef<HTMLInputElement>(null);

  const activeGroup = props.groups.find((group) => group.id === props.activeGroupId) || null;
  const activeOwnerCharacters = useMemo(() => {
    const ids = activeGroup?.characterIds || [props.activeCharacterId];
    return ids.map((id) => props.characters.find((character) => character.id === id)).filter((item): item is Character => Boolean(item));
  }, [activeGroup, props.activeCharacterId, props.characters]);
  const mainSession = props.sessions.find((session) => (session.branchId || "main") === "main") || props.sessions[0] || null;
  const activeSession = props.sessions.find((session) => session.id === props.activeSessionId) || mainSession;
  const title = props.solo ? props.soloName + "的番外" : activeGroup?.name || activeOwnerCharacters[0]?.name || "剧情";
  const pairText = props.solo ? "独自 · " + props.soloName : activeGroup
    ? `${activeOwnerCharacters.map((character) => character.name).join(" × ")} × ${props.userName}`
    : `${activeOwnerCharacters[0]?.name || "char"} × ${props.userName}`;
  const tags = mainSession?.catalogTags || [];

  useEffect(() => {
    setDeleteSelection((current) => current.filter((id) => props.sessions.some((session) => session.id === id && (session.branchId || "main") !== "main")));
  }, [props.sessions]);

  const openGroupModal = () => {
    setSelectedCharacterIds([]);
    setGroupName("");
    setGroupModalOpen(true);
  };

  const createGroup = () => {
    if (selectedCharacterIds.length < 2) return;
    const fallbackName = selectedCharacterIds
      .map((id) => props.characters.find((character) => character.id === id)?.name)
      .filter(Boolean)
      .join("、");
    props.onGroupCreate(selectedCharacterIds, groupName.trim() || fallbackName || "多人剧情");
    setGroupModalOpen(false);
  };

  const createBranch = () => {
    const name = branchName.trim();
    if (!name) return;
    props.onBranchCreate({
      name,
      inheritRecentMemory: independentStory ? false : inheritRecentMemory,
      independentStory,
    });
    setBranchName("");
    setInheritRecentMemory(false);
    setBranchModalOpen(false);
  };

  const addTag = () => {
    const tag = tagDraft.trim();
    if (!tag || !mainSession) return;
    props.onSessionUpdate(mainSession.id, { catalogTags: Array.from(new Set([...tags, tag])) });
    setTagDraft("");
  };

  const changeStoryAvatar = async (file?: File) => {
    if (!file || !mainSession) return;
    try {
      const avatar = await fileToUserAvatarDataUrl(file);
      props.onSessionUpdate(mainSession.id, { storyAvatar: avatar });
    } catch {
      window.alert("剧情头像处理失败，请换一张图片重试");
    }
  };

  return (
    <>
      <section className="story-settings-card">
        <div className="story-settings-card-head">
          <div><h2>选择剧情对象</h2><p>选择「独自」以自己为主角，或选择角色继续剧情</p></div>
        </div>
        <div className="story-meeting-characters">
          <button type="button" data-active={props.solo ? "true" : undefined} aria-pressed={props.solo}
            aria-label={"独自，以" + props.soloName + "为主角"} onClick={props.onSoloSelect}>
            <Avatar src={props.soloAvatar} name={props.soloName} size="lg" />
            <span>独自</span>
          </button>
          {props.characters.map((character) => (
            <button
              key={character.id}
              type="button"
              data-active={!props.activeGroupId && character.id === props.activeCharacterId ? "true" : undefined}
              onClick={() => props.onCharacterChange(character.id)}
            >
              <Avatar src={character.avatar || undefined} name={character.name} size="lg" />
              <span>{character.name}</span>
            </button>
          ))}
        </div>
      </section>

      <section className="story-settings-card">
        <button type="button" className="story-group-heading" onClick={openGroupModal}>
          <span><strong>选择多人见面对象</strong><small>多选角色，建立独立的多人剧情与分页</small></span>
          <ChevronRightIcon width={17} />
        </button>
        {props.groups.length ? (
          <div className="story-group-list">
            {props.groups.map((group) => {
              const members = group.characterIds
                .map((id) => props.characters.find((character) => character.id === id))
                .filter((item): item is Character => Boolean(item));
              return (
                <div key={group.id} className="story-group-card" data-active={group.id === props.activeGroupId ? "true" : undefined}>
                  <button type="button" className="story-group-select" onClick={() => props.onGroupSelect(group.id)}>
                    <AvatarCollage characters={members} />
                    <span><strong>{group.name}</strong><small>{members.map((item) => item.name).join("、")}</small></span>
                  </button>
                  <div className="story-group-card-actions">
                    <button type="button" onClick={() => {
                      const next = window.prompt("修改多人组名称", group.name)?.trim();
                      if (next) props.onGroupRename(group.id, next);
                    }}>改名</button>
                    <button type="button" aria-label={`删除${group.name}`} onClick={() => {
                      if (window.confirm(`删除“${group.name}”及其全部剧情分页？此操作不可恢复。`)) props.onGroupDelete(group.id);
                    }}><TrashIcon width={13} /></button>
                  </div>
                </div>
              );
            })}
          </div>
        ) : null}
      </section>

      <section className="story-settings-card story-owner-avatar-card">
        <div className="story-owner-avatar-preview">
          <AvatarCollage characters={activeOwnerCharacters} customAvatar={mainSession?.storyAvatar || (props.solo ? props.soloAvatar : undefined)} />
        </div>
        <button type="button" className="story-owner-avatar-pick" onClick={() => storyAvatarInputRef.current?.click()}>
          <span><strong>为{props.solo ? "独自番外" : activeGroup ? "当前多人组" : "当前角色"}设置单独头像</strong><small>从相册选取，只用于当前剧情对象</small></span>
          <ChevronRightIcon width={17} />
        </button>
        {mainSession?.storyAvatar ? <button type="button" className="story-owner-avatar-reset" onClick={() => props.onSessionUpdate(mainSession.id, { storyAvatar: undefined })}>恢复默认</button> : null}
        <input ref={storyAvatarInputRef} type="file" accept="image/*" className="hidden" onChange={(event) => {
          void changeStoryAvatar(event.target.files?.[0]);
          event.target.value = "";
        }} />
      </section>

      <section className="story-settings-card">
        <div className="story-settings-card-head">
          <div><h2>剧情分页设置</h2><p>主线固定为第一节；分线拥有各自独立的消息进度</p></div>
        </div>
        <div className="story-pagination-summary">
          <button
            type="button"
            data-active={(activeSession?.branchId || "main") === "main" ? "true" : undefined}
            onClick={() => mainSession && props.onSessionSelect(mainSession.id)}
          >
            <span><strong>主线剧情</strong><small>默认 · 不可删除</small></span>
            <ChevronRightIcon width={16} />
          </button>
          <button type="button" onClick={() => setCatalogOpen(true)}>
            <span><strong>分线剧情</strong><small>{Math.max(0, props.sessions.length - 1)} 条分线 · 打开目录管理</small></span>
            <ChevronRightIcon width={16} />
          </button>
          <button type="button" onClick={() => setSearchOpen(true)}>
            <span><strong>搜索剧情记录</strong><small>按关键词查找对话和正文</small></span>
            <ChevronRightIcon width={16} />
          </button>
        </div>
      </section>

      {searchOpen && <StorySearch sessions={props.sessions} activeId={props.activeSessionId}
        summaryTag={props.summaryTag} onSelect={props.onSearchResult} onBack={() => setSearchOpen(false)} />}
      {catalogOpen ? (
        <div className="story-catalog-overlay">
          <header className="story-settings-header">
            <button type="button" onClick={closeCatalog} aria-label={props.onDirectClose ? "返回剧情" : "返回剧情设置"}><ChevronLeftIcon width={19} /></button>
            <strong>剧情目录</strong>
          </header>
          <main className="story-catalog-scroll">
            <section className="story-book-hero">
              <div className="story-book-cover"><AvatarCollage characters={activeOwnerCharacters} large customAvatar={mainSession?.storyAvatar || (props.solo ? props.soloAvatar : undefined)} /></div>
              <div className="story-book-meta">
                <h1>{title}</h1>
                <p>共 {props.sessions.length} 节</p>
                <p>{pairText}</p>
                <div className="story-book-tags">
                  {tags.map((tag) => (
                    <button key={tag} type="button" onClick={() => mainSession && props.onSessionUpdate(mainSession.id, { catalogTags: tags.filter((item) => item !== tag) })}>
                      {tag}<XMarkIcon width={10} />
                    </button>
                  ))}
                  <label><input value={tagDraft} maxLength={12} placeholder="添加标签" onChange={(event) => setTagDraft(event.target.value)} onKeyDown={(event) => {
                    if (event.key === "Enter") { event.preventDefault(); addTag(); }
                  }} /><PlusIcon width={12} /></label>
                </div>
              </div>
            </section>

            <section className="story-directory">
              <div className="story-directory-head">
                <h2>目录</h2>
                <div>
                  <button type="button" onClick={props.onExportAll}><ArrowDownTrayIcon width={14} />导出全部</button>
                  <button type="button" onClick={() => { setIndependentStory(true); setInheritRecentMemory(false); setBranchModalOpen(true); }}><PlusIcon width={14} />增加分线</button>
                  <button
                    type="button"
                    disabled={!deleteSelection.length}
                    onClick={() => {
                      if (!deleteSelection.length) return;
                      if (window.confirm(`删除选中的 ${deleteSelection.length} 条分线？消息也会一并删除。`)) {
                        props.onBranchDelete(deleteSelection);
                        setDeleteSelection([]);
                      }
                    }}
                  ><TrashIcon width={14} />删除</button>
                </div>
              </div>
              <div className="story-directory-list">
                {props.sessions.map((session, index) => {
                  const isMain = (session.branchId || "main") === "main";
                  const isSelected = deleteSelection.includes(session.id);
                  return (
                    <div key={session.id} className="story-directory-row" data-active={session.id === props.activeSessionId ? "true" : undefined}>
                      <label className="story-directory-check">
                        <input
                          type="checkbox"
                          disabled={isMain}
                          checked={!isMain && isSelected}
                          onChange={(event) => setDeleteSelection((current) => event.target.checked ? [...current, session.id] : current.filter((id) => id !== session.id))}
                        />
                      </label>
                      <div className="story-directory-open" role="button" tabIndex={0} onClick={() => {
                        props.onSessionSelect(session.id);
                        closeCatalog();
                      }} onKeyDown={(event) => {
                        if (event.key === "Enter" || event.key === " ") {
                          event.preventDefault();
                          props.onSessionSelect(session.id);
                          closeCatalog();
                        }
                      }}>
                        <span className="story-directory-number">第 {index + 1} 节</span>
                        <span>
                          {isMain ? <strong>主线剧情</strong> : (
                            <input
                              value={session.branchName || "分线剧情"}
                              aria-label="分线名称"
                              onClick={(event) => event.stopPropagation()}
                              onKeyDown={(event) => event.stopPropagation()}
                              onChange={(event) => props.onSessionUpdate(session.id, { branchName: event.target.value })}
                            />
                          )}
                          <small>
                            {isMain ? "默认主线 · 不可更名删除" : [
                              session.independentStory ? "独立剧情" : "角色记忆",
                              session.independentStory ? "不读取外部记录" : session.inheritRecentMemory ? "已继承最近记忆" : "从创建时开始",
                            ].join(" · ")}
                          </small>
                          <small className="story-directory-date">最近聊天：{session.lastMessageAt || session.lastMessageId ? new Date(session.lastMessageAt || session.updatedAt).toLocaleString() : "还没有聊天"}</small>
                        </span>
                      </div>
                      <div className="story-directory-actions">
                        {!props.solo && !isMain && session.independentStory && !session.includedInMemoryAt ? (
                          <button type="button" className="story-branch-memory" onClick={() => {
                            if (window.confirm("结束这条独立剧情并把剧情摘要加入角色记忆？")) {
                              const now = new Date().toISOString();
                              props.onSessionUpdate(session.id, { endedAt: now, includedInMemoryAt: now });
                            }
                          }}>结束并加入记忆</button>
                        ) : null}
                        <button type="button" className="story-branch-export" aria-label={`导出${session.branchName || "剧情"}`} onClick={() => props.onExportSession(session.id)}><ArrowDownTrayIcon width={14} /></button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          </main>
        </div>
      ) : null}

      {groupModalOpen ? (
        <div className="story-dialog-backdrop" role="presentation" onMouseDown={(event) => {
          if (event.target === event.currentTarget) setGroupModalOpen(false);
        }}>
          <section className="story-dialog" role="dialog" aria-modal="true" aria-label="选择多人见面对象">
            <header><strong>选择多人见面对象</strong><button type="button" onClick={() => setGroupModalOpen(false)}><XMarkIcon width={16} /></button></header>
            <label className="story-settings-field"><span>多人组名称</span><input value={groupName} onChange={(event) => setGroupName(event.target.value)} placeholder="例如：周末小队" /></label>
            <div className="story-group-picker">
              {props.characters.map((character) => {
                const checked = selectedCharacterIds.includes(character.id);
                return (
                  <label key={character.id} data-selected={checked ? "true" : undefined}>
                    <input type="checkbox" checked={checked} onChange={(event) => setSelectedCharacterIds((current) => event.target.checked ? [...current, character.id] : current.filter((id) => id !== character.id))} />
                    <Avatar src={character.avatar || undefined} name={character.name} size="md" />
                    <span>{character.name}</span>
                  </label>
                );
              })}
            </div>
            <p className="story-settings-note">至少选择两个角色。多人组会保存自己的主线、分线与消息，不会和单人剧情混在一起。</p>
            <footer><button type="button" onClick={() => setGroupModalOpen(false)}>取消</button><button type="button" className="story-settings-primary" disabled={selectedCharacterIds.length < 2} onClick={createGroup}>创建多人组</button></footer>
          </section>
        </div>
      ) : null}

      {branchModalOpen ? (
        <div className="story-dialog-backdrop" role="presentation" onMouseDown={(event) => {
          if (event.target === event.currentTarget) setBranchModalOpen(false);
        }}>
          <section className="story-dialog" role="dialog" aria-modal="true" aria-label="增加分线">
            <header><strong>增加分线</strong><button type="button" onClick={() => setBranchModalOpen(false)}><XMarkIcon width={16} /></button></header>
            <label className="story-settings-field"><span>分线命名</span><input autoFocus value={branchName} onChange={(event) => setBranchName(event.target.value)} placeholder="例如：雨夜之后" /></label>
            {props.solo ? <p className="story-settings-note">只使用当前用户设定和本分线内容，不接入角色记忆。</p> : <>
            <label className="story-settings-toggle-row">
              <span><strong>接入最近记忆</strong><small>关闭独立剧情后可选，仅控制创建前的短期记忆</small></span>
              <input type="checkbox" checked={inheritRecentMemory} disabled={independentStory} onChange={(event) => setInheritRecentMemory(event.target.checked)} />
            </label>
            <label className="story-settings-toggle-row">
              <span><strong>独立剧情</strong><small>开启后只沿用人设、绑定设定和本分线内容，结束时可手动加入记忆</small></span>
              <input type="checkbox" checked={independentStory} onChange={(event) => {
                setIndependentStory(event.target.checked);
                if (event.target.checked) setInheritRecentMemory(false);
              }} />
            </label>
            </>}
            <footer><button type="button" onClick={() => setBranchModalOpen(false)}>取消</button><button type="button" className="story-settings-primary" disabled={!branchName.trim()} onClick={createBranch}>创建分线</button></footer>
          </section>
        </div>
      ) : null}
    </>
  );
}
