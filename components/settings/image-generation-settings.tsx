"use client";
import { useNativeSettings } from "@/lib/system-style";
import { SettingsSwipeRow } from "../ui/settings-group";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, Fragment, type CSSProperties, type PointerEvent as ReactPointerEvent } from "react";
import { AlertCircle, Camera, ChevronDown, Image, Info, Plus, Power, RefreshCw, ScanFace, Sparkles, Trash2, Upload } from "lucide-react";
import type { ImageGenerationSettings as ImageGenerationSettingsType, NovelAiPreset, OpenAiImagePreset } from "@/lib/settings-types";
import {
    DEFAULT_IMAGE_GENERATION_SETTINGS,
    DEFAULT_NOVELAI_PRESET,
    loadImageGenerationSettings,
    saveImageGenerationSettings,
    loadUserIdentities,
    resolveUserIdentity,
    USER_IDENTITIES_UPDATED_EVENT,
} from "@/lib/settings-storage";
import { loadCharacters } from "@/lib/character-storage";
import type { Character } from "@/lib/character-types";
import type { UserIdentity } from "./user-identity";
import { getChatImageFromIndexedDB, saveChatImageToIndexedDB } from "@/lib/chat-asset-storage";
import { isAndroidApp } from "@/lib/android-runtime";
import {
    fetchImageGenerationModels,
    fetchNovelAiModels,
    filterImageModels,
    isNaiImageModel,
    generateImageFromConfiguredApi,
} from "@/lib/image-generation-service";
import { Alert } from "@/components/ui/feedback";
import { Input, Select, Textarea, Toggle } from "@/components/ui/form";
import { ConfirmDialog, ContentDialog } from "@/components/ui/modal";
import { getImageTestRun, getInitialImageTestRun, runImageTest, subscribeImageTestRun } from "./image-test-run";
import {
    NOVELAI_COMMON_MODELS,
    NOVELAI_NOISE_SCHEDULE_OPTIONS,
    NOVELAI_RESOLUTION_OPTIONS,
    NOVELAI_SAMPLER_OPTIONS,
} from "@/lib/novelai-image-config";

const SIZE_OPTIONS = ["auto", "1024x1024", "1024x1536", "1536x1024"];
const QUALITY_OPTIONS = ["auto", "low", "medium", "high"];

// Some relay APIs (e.g. dzzi 的 gpt-image-2) ignore the `size` param and pick
// their own aspect ratio. As a fallback we append a natural-language ratio hint
// to the prompt, which these models DO respect. The marker lets us replace the
// previously-appended hint instead of stacking them when the size changes.
const RATIO_HINT_MARKER = "【画面比例】";
const SIZE_RATIO_HINTS: Record<string, string> = {
    "1024x1024": "正方形 1:1 构图，square 1:1 composition",
    "1024x1536": "竖向 2:3 构图，vertical portrait composition",
    "1536x1024": "横向 3:2 构图，horizontal landscape composition",
};

// Remove any auto-appended ratio hint line(s), preserving the user's own text.
function stripRatioHint(text: string): string {
    return text.replace(new RegExp(`\\s*${RATIO_HINT_MARKER}[^\\n]*`, "g"), "").replace(/\s+$/, "");
}

// Return the prompt with the ratio hint for `size` appended (replacing any
// previous hint). `auto` strips the hint entirely.
function withRatioHint(extraPrompt: string, size: string): string {
    const base = stripRatioHint(extraPrompt);
    const hint = SIZE_RATIO_HINTS[size];
    if (!hint) return base;
    return base ? `${base}\n${RATIO_HINT_MARKER}${hint}` : `${RATIO_HINT_MARKER}${hint}`;
}
const IMAGE_HOSTING_PROVIDER_OPTIONS = [
    { value: "none", label: "不使用图床" },
    { value: "imgbb", label: "ImgBB" },
] as const;
const imageGenerationIconStyle = { "--icon-color": "#0EA5E9" } as CSSProperties;

type Status = { success: boolean; message: string };

export function ImageGenerationSettings() {
    const ios = useNativeSettings();
    const [settings, setSettings] = useState<ImageGenerationSettingsType>(DEFAULT_IMAGE_GENERATION_SETTINGS);
    const [characters, setCharacters] = useState<Character[]>([]);
    const [userIdentities, setUserIdentities] = useState<UserIdentity[]>([]);
    const [referencePreviews, setReferencePreviews] = useState<Record<string, string>>({});
    const [referenceUploadingId, setReferenceUploadingId] = useState<string | null>(null);
    const [referenceUploadNotice, setReferenceUploadNotice] = useState<Status | null>(null);
    const [selectedCharacterId, setSelectedCharacterId] = useState<string | null>(null);
    const [cropCharacterId, setCropCharacterId] = useState<string | null>(null);
    const [cropDraft, setCropDraft] = useState({ x: 0.27, y: 0.12, size: 0.46 });
    const [cropViewport, setCropViewport] = useState({ width: 0, height: 0 });
    const cropContainerRef = useRef<HTMLDivElement | null>(null);
    const cropDragRef = useRef<{ pointerId: number; startX: number; startY: number; cropX: number; cropY: number } | null>(null);
    const [models, setModels] = useState<string[]>([]);
    const [isFetchingModels, setIsFetchingModels] = useState(false);
    const [naiModels, setNaiModels] = useState<string[]>(NOVELAI_COMMON_MODELS);
    const [isFetchingNaiModels, setIsFetchingNaiModels] = useState(false);
    const test = useSyncExternalStore(subscribeImageTestRun, getImageTestRun, getInitialImageTestRun);
    const isTesting = test.busy;
    const [status, setStatus] = useState<Status | null>(null);
    const shownStatus = status ?? test.status;
    const [naiTokenStatus, setNaiTokenStatus] = useState<Status | null>(null);
    const [testPreviewUrl, setTestPreviewUrl] = useState<string | null>(null);
    const [pendingDeletePresetId, setPendingDeletePresetId] = useState<string | null>(null);
    const [pendingDeleteOpenAiPresetId, setPendingDeleteOpenAiPresetId] = useState<string | null>(null);
    const openaiPresets = useMemo<OpenAiImagePreset[]>(() => (
        settings.openaiPresets?.length ? settings.openaiPresets : [{
            id: "preset_openai_default",
            name: "默认方案",
            requestMode: settings.requestMode,
            apiKey: settings.apiKey,
            baseUrl: settings.baseUrl,
            model: settings.model,
            size: settings.size,
            quality: settings.quality,
            extraPrompt: settings.extraPrompt,
        }]
    ), [settings]);
    const activeOpenAiPresetId = settings.activeOpenAiPresetId && openaiPresets.some(p => p.id === settings.activeOpenAiPresetId)
        ? settings.activeOpenAiPresetId
        : openaiPresets[0].id;
    const activeOpenAiPreset = openaiPresets.find(p => p.id === activeOpenAiPresetId) || openaiPresets[0];

    useEffect(() => {
        // Sync the ratio hint to the saved size on load, so the hint is present
        // by default (not only after the user manually switches the size).
        const loaded = loadImageGenerationSettings();
        const loadedPresets = loaded.openaiPresets?.length ? loaded.openaiPresets : [{
            id: "preset_openai_default",
            name: "默认方案",
            requestMode: loaded.requestMode,
            apiKey: loaded.apiKey,
            baseUrl: loaded.baseUrl,
            model: loaded.model,
            size: loaded.size,
            quality: loaded.quality,
            extraPrompt: loaded.extraPrompt,
        } satisfies OpenAiImagePreset];
        const loadedActiveId = loaded.activeOpenAiPresetId && loadedPresets.some(preset => preset.id === loaded.activeOpenAiPresetId)
            ? loaded.activeOpenAiPresetId
            : loadedPresets[0].id;
        const loadedActivePreset = loadedPresets.find(preset => preset.id === loadedActiveId) || loadedPresets[0];
        const syncedExtra = withRatioHint(loadedActivePreset.extraPrompt, loadedActivePreset.size);
        if (syncedExtra !== loadedActivePreset.extraPrompt) {
            const nextPresets = loadedPresets.map(preset => preset.id === loadedActiveId
                ? { ...preset, extraPrompt: syncedExtra }
                : preset);
            const next = { ...loaded, openaiPresets: nextPresets, activeOpenAiPresetId: loadedActiveId, extraPrompt: syncedExtra };
            saveImageGenerationSettings(next);
            setSettings(next);
        } else {
            setSettings(loaded);
        }
        const loadedCharacters = loadCharacters();
        setCharacters(loadedCharacters);
        const identities = loadUserIdentities();
        setUserIdentities(identities);
        const activeUserId = resolveUserIdentity(undefined, "chat")?.id || identities[0]?.id;
        setSelectedCharacterId(activeUserId ? `user:${activeUserId}` : loadedCharacters[0]?.id || null);
    }, []);

    useEffect(() => {
        const refresh = () => setUserIdentities(loadUserIdentities());
        window.addEventListener(USER_IDENTITIES_UPDATED_EVENT, refresh);
        return () => window.removeEventListener(USER_IDENTITIES_UPDATED_EVENT, refresh);
    }, []);

    useEffect(() => {
        let cancelled = false;
        const refs = [
            ...Object.entries(settings.characterReferences || {}),
            ...Object.entries(settings.userReferences || {}).map(([id, ref]) => [`user:${id}`, ref] as const),
        ];
        Promise.all(refs.map(async ([characterId, ref]) => {
            const dataUrl = ref.assetId ? await getChatImageFromIndexedDB(ref.assetId).catch(() => null) : null;
            return [characterId, dataUrl] as const;
        })).then(entries => {
            if (cancelled) return;
            const next: Record<string, string> = {};
            for (const [characterId, dataUrl] of entries) {
                if (dataUrl) next[characterId] = dataUrl;
            }
            setReferencePreviews(next);
        });
        return () => { cancelled = true; };
    }, [settings.characterReferences, settings.userReferences]);

    useEffect(() => {
        if (!test.blob) { setTestPreviewUrl(null); return; }
        const url = URL.createObjectURL(test.blob);
        setTestPreviewUrl(url);
        return () => URL.revokeObjectURL(url);
    }, [test.blob]);

    const persist = useCallback((next: ImageGenerationSettingsType) => {
        setSettings(next);
        saveImageGenerationSettings(next);
    }, []);

    const updateSettings = useCallback((patch: Partial<ImageGenerationSettingsType>) => {
        persist({ ...settings, ...patch });
    }, [persist, settings]);

    const updateOpenAiPreset = useCallback((patch: Partial<OpenAiImagePreset>) => {
        const nextPresets = openaiPresets.map(preset => preset.id === activeOpenAiPresetId ? { ...preset, ...patch } : preset);
        const active = nextPresets.find(preset => preset.id === activeOpenAiPresetId) || nextPresets[0];
        persist({ ...settings, openaiPresets: nextPresets, activeOpenAiPresetId, requestMode: active.requestMode, apiKey: active.apiKey, baseUrl: active.baseUrl, model: active.model, size: active.size, quality: active.quality, extraPrompt: active.extraPrompt });
    }, [activeOpenAiPresetId, openaiPresets, persist, settings]);

    const addOpenAiPreset = useCallback(() => {
        const newId = `preset_openai_${Date.now()}`;
        const newPreset = { ...activeOpenAiPreset, id: newId, name: `${activeOpenAiPreset.name || "默认方案"}（副本）` };
        persist({ ...settings, openaiPresets: [...openaiPresets, newPreset], activeOpenAiPresetId: newId, requestMode: newPreset.requestMode, apiKey: newPreset.apiKey, baseUrl: newPreset.baseUrl, model: newPreset.model, size: newPreset.size, quality: newPreset.quality, extraPrompt: newPreset.extraPrompt });
    }, [activeOpenAiPreset, openaiPresets, persist, settings]);

    const deleteOpenAiPreset = useCallback((id: string) => {
        if (openaiPresets.length <= 1) return;
        const next = openaiPresets.filter(preset => preset.id !== id);
        if (next.length === openaiPresets.length) return;
        if (id !== activeOpenAiPresetId) { persist({ ...settings, openaiPresets: next }); return; }
        const active = next[0];
        persist({ ...settings, openaiPresets: next, activeOpenAiPresetId: active.id, requestMode: active.requestMode, apiKey: active.apiKey, baseUrl: active.baseUrl, model: active.model, size: active.size, quality: active.quality, extraPrompt: active.extraPrompt });
    }, [activeOpenAiPresetId, openaiPresets, persist, settings]);

    const selectOpenAiPreset = useCallback((id: string) => {
        const active = openaiPresets.find(preset => preset.id === id);
        if (!active) return;
        persist({ ...settings, activeOpenAiPresetId: id, requestMode: active.requestMode, apiKey: active.apiKey, baseUrl: active.baseUrl, model: active.model, size: active.size, quality: active.quality, extraPrompt: active.extraPrompt });
    }, [openaiPresets, persist, settings]);

    // NovelAI 预设管理与状态
    const naiSettings = useMemo(() => {
        const nai = settings.novelai;
        const presets = nai?.presets && nai.presets.length > 0 ? nai.presets : [DEFAULT_NOVELAI_PRESET];
        const activePreset = presets.find(p => p.id === nai?.activePresetId) || presets[0];
        return {
            apiKey: nai?.apiKey || "",
            requestMode: nai?.requestMode || settings.requestMode,
            activePresetId: activePreset.id,
            presets,
            activePreset,
        };
    }, [settings.novelai, settings.requestMode]);

    const updateNovelAi = useCallback((patch: Partial<import("@/lib/settings-types").NovelAiSettings>) => {
        persist({
            ...settings,
            novelai: {
                apiKey: naiSettings.apiKey,
                requestMode: naiSettings.requestMode,
                activePresetId: naiSettings.activePresetId,
                presets: naiSettings.presets,
                ...patch,
            },
        });
    }, [naiSettings, persist, settings]);

    const updateActivePreset = useCallback((patch: Partial<NovelAiPreset>) => {
        const nextPresets = naiSettings.presets.map(p => {
            if (p.id === naiSettings.activePresetId) {
                return { ...p, ...patch };
            }
            return p;
        });
        updateNovelAi({ presets: nextPresets });
    }, [naiSettings, updateNovelAi]);

    const addPreset = useCallback(() => {
        const newId = `preset_nai_${Date.now()}`;
        const newPreset: NovelAiPreset = {
            ...naiSettings.activePreset,
            id: newId,
            name: `${naiSettings.activePreset.name} (副本)`,
        };
        updateNovelAi({
            presets: [...naiSettings.presets, newPreset],
            activePresetId: newId,
        });
    }, [naiSettings, updateNovelAi]);

    const deletePreset = useCallback((presetId: string) => {
        if (naiSettings.presets.length <= 1) return;
        const deletedIndex = naiSettings.presets.findIndex(p => p.id === presetId);
        if (deletedIndex < 0) return;
        const nextPresets = naiSettings.presets.filter(p => p.id !== presetId);
        const nextActivePreset = nextPresets[Math.min(deletedIndex, nextPresets.length - 1)];
        updateNovelAi({
            presets: nextPresets,
            activePresetId: naiSettings.activePresetId === presetId ? nextActivePreset.id : naiSettings.activePresetId,
        });
    }, [naiSettings, updateNovelAi]);

    const updateImageHosting = useCallback((patch: Partial<ImageGenerationSettingsType["imageHosting"]>) => {
        persist({
            ...settings,
            imageHosting: {
                ...settings.imageHosting,
                ...patch,
            },
        });
    }, [persist, settings]);

    const fetchModels = async () => {
        setStatus(null);
        if (!activeOpenAiPreset.apiKey.trim() || !activeOpenAiPreset.baseUrl.trim()) {
            setStatus({ success: false, message: "请先填写 Base URL 和 API Key。" });
            return;
        }
        setIsFetchingModels(true);
        try {
            const fetched = await fetchImageGenerationModels(activeOpenAiPreset);
            const available = filterImageModels(fetched);
            setModels(available);
            setStatus({
                success: true,
                message: available.length ? `可选 ${available.length} 个 GPT Image 或 NAI 模型。`
                    : "未找到 GPT Image 或 NAI 模型，可手动填写模型名。",
            });
        } catch (err) {
            setModels([]);
            setStatus({ success: false, message: err instanceof Error ? err.message : String(err) });
        } finally {
            setIsFetchingModels(false);
        }
    };

    const fetchNaiModels = async () => {
        setNaiTokenStatus(null);
        if (!naiSettings.apiKey.trim()) {
            setNaiTokenStatus({ success: false, message: "请先填写 NovelAI API Token。" });
            return;
        }
        setIsFetchingNaiModels(true);
        try {
            const fetched = await fetchNovelAiModels(naiSettings.apiKey);
            setNaiModels(fetched);
            setNaiTokenStatus({
                success: true,
                message: `NovelAI Token 有效，已加载 ${fetched.length} 个常用模型。`,
            });
        } catch (err) {
            setNaiTokenStatus({ success: false, message: err instanceof Error ? err.message : String(err) });
        } finally {
            setIsFetchingNaiModels(false);
        }
    };

    const testGeneration = () => {
        setStatus(null);
        void runImageTest(async () => {
            const result = await generateImageFromConfiguredApi({ userInitiated: true,
                description: settings.provider === "novelai"
                    ? "1girl, solo, upper body, white coffee cup on the wooden table, soft window light"
                    : "一张放在桌面上的白色咖啡杯，柔和自然光，真实照片风格",
                settings: { ...settings, enabled: true },
            });
            return result?.blob ?? null;
        });
    };

    const referenceFor = (targetId: string) => targetId.startsWith("user:")
        ? settings.userReferences?.[targetId.slice(5)]
        : settings.characterReferences?.[targetId];

    const updateCharacterReference = (
        targetId: string,
        patch: Partial<ImageGenerationSettingsType["characterReferences"][string]>,
    ) => {
        const isUser = targetId.startsWith("user:");
        const id = isUser ? targetId.slice(5) : targetId;
        if (isUser) {
            const current = settings.userReferences?.[id];
            persist({
                ...settings,
                userReferences: {
                    ...(settings.userReferences || {}),
                    [id]: { ...current, ...patch, updatedAt: Date.now() },
                },
            });
        } else {
            const current = settings.characterReferences?.[id];
            persist({
                ...settings,
                characterReferences: {
                    ...(settings.characterReferences || {}),
                    [id]: { ...current, ...patch, updatedAt: Date.now() },
                },
            });
        }
    };

    const uploadReference = async (targetId: string, file: File) => {
        if (referenceUploadingId) return;
        setReferenceUploadingId(targetId);
        setReferenceUploadNotice(null);
        try {
            if (!file.size) throw new Error("图片文件为空，请重新选择。");
            if (!file.type.startsWith("image/")) throw new Error("请选择支持的图片文件。");
            const assetId = await saveChatImageToIndexedDB(file);
            const savedImage = await getChatImageFromIndexedDB(assetId);
            if (!savedImage?.startsWith("data:image/")) {
                throw new Error("参考图未能写入本地图片库，请检查存储空间或更换图片。");
            }
            const faceCrop = referenceFor(targetId)?.faceCrop || { x: 0.27, y: 0.12, size: 0.46 };
            updateCharacterReference(targetId, { assetId, enabled: true, faceCrop });
            setReferencePreviews(previous => ({ ...previous, [targetId]: savedImage }));
            setCropDraft(faceCrop);
            setCropCharacterId(targetId);
            setReferenceUploadNotice({ success: true, message: "参考图已保存，请确认脸部选区。" });
        } catch (error) {
            const detail = error instanceof Error ? error.message : String(error);
            const message = detail.includes("动图体积超出限制") ? "GIF 参考图需小于 3MB，请更换图片。"
                : detail.includes("Failed to decode image") ? "无法读取图片格式，请尝试 JPG、PNG 或 WebP。"
                : detail || "参考图保存失败，请重试。";
            setReferenceUploadNotice({ success: false, message });
        } finally {
            setReferenceUploadingId(null);
        }
    };

    const openFaceCrop = (characterId: string) => {
        const crop = referenceFor(characterId)?.faceCrop || { x: 0.27, y: 0.12, size: 0.46 };
        setCropDraft(crop);
        setCropViewport({ width: 0, height: 0 });
        setCropCharacterId(characterId);
    };

    const updateCropViewport = () => {
        const rect = cropContainerRef.current?.getBoundingClientRect();
        if (rect) setCropViewport({ width: rect.width, height: rect.height });
    };

    const handleCropPointerDown = (event: ReactPointerEvent<HTMLButtonElement>) => {
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        cropDragRef.current = {
            pointerId: event.pointerId,
            startX: event.clientX,
            startY: event.clientY,
            cropX: cropDraft.x,
            cropY: cropDraft.y,
        };
    };

    const handleCropPointerMove = (event: ReactPointerEvent<HTMLButtonElement>) => {
        const drag = cropDragRef.current;
        if (!drag || drag.pointerId !== event.pointerId || !cropViewport.width || !cropViewport.height) return;
        const side = cropDraft.size * Math.min(cropViewport.width, cropViewport.height);
        const maxX = Math.max(0, 1 - side / cropViewport.width);
        const maxY = Math.max(0, 1 - side / cropViewport.height);
        setCropDraft(current => ({
            ...current,
            x: Math.max(0, Math.min(maxX, drag.cropX + (event.clientX - drag.startX) / cropViewport.width)),
            y: Math.max(0, Math.min(maxY, drag.cropY + (event.clientY - drag.startY) / cropViewport.height)),
        }));
    };

    const handleCropPointerUp = (event: ReactPointerEvent<HTMLButtonElement>) => {
        if (cropDragRef.current?.pointerId === event.pointerId) cropDragRef.current = null;
    };

    const referenceSubjects = [
        ...userIdentities.map(identity => ({ id: `user:${identity.id}`, name: identity.name, avatar: identity.avatarUrl || "", isUser: true })),
        ...characters.map(character => ({ id: character.id, name: character.name, avatar: character.avatar, isUser: false })),
    ];
    const selectedCharacter = referenceSubjects.find(character => character.id === selectedCharacterId) || null;
    const selectedReference = selectedCharacter ? referenceFor(selectedCharacter.id) : undefined;
    return (
        <div className="image-api-page flex flex-col gap-6 pb-8">
            {!ios && (
            <div className="flex items-center">
                <h2 className="m-0 mx-2 ts-28 font-bold italic leading-none text-black">Image Generation</h2>
            </div>
            )}

            <div className="menu-group">
                <div className="menu-item">
                    <span className="card-icon" style={imageGenerationIconStyle}>
                        <Sparkles size={22} strokeWidth={1.75} />
                    </span>
                    <span className="settings-tools-menu-copy">
                        <span className="menu-label appearance-menu-item-label">启用生图功能</span>
                        <span className="menu-desc settings-tools-menu-desc">启用用户主动点击生成图片。AI 需要新图时先显示文字图，生成预览后由你决定是否使用。</span>
                    </span>
                    <span className="menu-right settings-tools-menu-toggle">
                        <Toggle checked={settings.enabled} onChange={(enabled) => updateSettings({ enabled })} className="settings-toggle-control" />
                    </span>
                </div>
            </div>

            <div className={ios ? "image-api-fields" : "menu-group p-4 flex flex-col gap-4"}>
                <div className="image-api-field flex flex-col gap-1">
                    <label className="menu-desc ml-1">{ios ? "生图引擎" : "生图提供方 / 引擎"}</label>
                    <Select
                        value={settings.provider || "openai"}
                        onChange={(event) => updateSettings({
                            provider: event.target.value as "openai" | "novelai",
                        })}
                    >
                        <option value="openai">{ios ? "OpenAI 兼容" : "OpenAI 兼容 (通用模型 / DALL-E / Flux / SD 中转等)"}</option>
                        <option value="novelai">{ios ? "NovelAI 官方接口" : "NovelAI 原生接口 (官方 API)"}</option>
                    </Select>
                    {ios && settings.provider !== "novelai" && <p className="menu-desc">支持通用模型、DALL-E、Flux 和 SD 中转等接口。</p>}
                </div>

                {isAndroidApp() && <p className="menu-desc">安卓版直接连接当前生图 API，无需填写网站服务地址；请求方式选项只在网页端使用。</p>}
                {settings.provider === "novelai" && !isAndroidApp() && (
                    <div className="image-api-field flex flex-col gap-1">
                        <label className="menu-desc ml-1">请求方式</label>
                        <Select
                            value={naiSettings.requestMode}
                            onChange={(event) => updateNovelAi({
                                requestMode: event.target.value as ImageGenerationSettingsType["requestMode"],
                            })}
                        >
                            <option value="server">{ios ? "服务端转发（推荐）" : "服务端转发（推荐，可避免跨域报错）"}</option>
                            <option value="direct">{ios ? "浏览器直连" : "浏览器直连（需接口允许 CORS 跨域）"}</option>
                        </Select>
                        {ios && <p className="menu-desc">浏览器直连需要接口支持跨域请求。</p>}
                    </div>
                )}

                {settings.provider === "novelai" ? (
                    /* --- NovelAI 配置面板 --- */
                    <>
                        <div className="image-api-field flex flex-col gap-1">
                            <label className="menu-desc ml-1">NovelAI API Token</label>
                            <Input
                                type="password"
                                value={naiSettings.apiKey}
                                onChange={(event) => {
                                    updateNovelAi({ apiKey: event.target.value });
                                    setNaiTokenStatus(null);
                                }}
                                placeholder="pst-..."
                            />
                            <span className="menu-desc ml-1">可在 NovelAI 官网 Account 页面获取 Persistent API Token。</span>
                            {naiTokenStatus && (
                                <div role={naiTokenStatus.success ? "status" : "alert"} className="mt-2">
                                    <Alert variant={naiTokenStatus.success ? "success" : "danger"}>
                                        <AlertCircle size={16} className="mt-[2px] shrink-0" />
                                        <span className="break-all leading-[1.5]">{naiTokenStatus.message}</span>
                                    </Alert>
                                </div>
                            )}
                        </div>

                        {/* 预设管理栏 */}
                        <div className={ios ? "image-api-presets" : "flex flex-col gap-2 rounded-xl bg-[var(--c-input)]/40 p-3 border border-[var(--c-card-border)]"}>
                            <div className="flex flex-col items-stretch gap-2 sm:flex-row sm:items-center sm:justify-between">
                                <label className="menu-label text-sm font-semibold">NovelAI 参数预设</label>
                                <div className={ios ? "flex gap-2 sm:items-center" : "grid grid-cols-2 gap-2 sm:flex sm:items-center"}>
                                    <button
                                        type="button"
                                        onClick={addPreset}
                                        className="ui-btn ui-btn-soft-action min-h-11 !px-3 !py-2 text-xs flex items-center gap-1"
                                        title="复制当前为新预设"
                                    >
                                        <Plus size={14} />
                                        新建预设
                                    </button>
                                    {!ios && naiSettings.presets.length > 1 && (
                                        <button
                                            type="button"
                                            onClick={() => setPendingDeletePresetId(naiSettings.activePresetId)}
                                            className="ui-btn ui-btn-danger min-h-11 !px-3 !py-2 text-xs flex items-center gap-1"
                                            title="删除当前选中的预设"
                                        >
                                            <Trash2 size={14} />
                                            删除预设
                                        </button>
                                    )}
                                </div>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                <div className="flex flex-col gap-1">
                                    {!ios && <span className="menu-desc ml-1">切换当前预设</span>}
                                    {ios ? (
                                    <div className="settings-preset-options">
                                        {naiSettings.presets.map(p => (
                                            <SettingsSwipeRow key={p.id} label={p.name} onRemove={naiSettings.presets.length > 1 ? () => setPendingDeletePresetId(p.id) : undefined}>
                                                <button type="button" aria-pressed={p.id === naiSettings.activePresetId} onClick={() => updateNovelAi({ activePresetId: p.id })}>{p.name || "未命名预设"}</button>
                                            </SettingsSwipeRow>
                                        ))}
                                    </div>
                                    ) : (
                                    <Select
                                        value={naiSettings.activePresetId}
                                        onChange={(event) => updateNovelAi({ activePresetId: event.target.value })}
                                    >
                                        {naiSettings.presets.map(p => (
                                            <option key={p.id} value={p.id}>{p.name}</option>
                                        ))}
                                    </Select>
                                    )}
                                </div>
                                <div className="flex flex-col gap-1">
                                    <span className="menu-desc ml-1">预设名称</span>
                                    <Input
                                        type="text"
                                        value={naiSettings.activePreset.name}
                                        onChange={(event) => updateActivePreset({ name: event.target.value })}
                                        placeholder="预设名称"
                                    />
                                </div>
                            </div>
                        </div>

                        {/* 预设详细参数 */}
                        <div className="image-api-field flex flex-col gap-1">
                            <label className="menu-desc ml-1">模型 (Model)</label>
                            <div className="flex gap-2">
                                <div className="relative flex-1">
                                    <Input
                                        type="text"
                                        value={naiSettings.activePreset.model}
                                        onChange={(event) => updateActivePreset({ model: event.target.value })}
                                        placeholder="nai-diffusion-4-curated-preview"
                                        className={naiModels.length > 0 ? "w-full pr-9" : "w-full"}
                                    />
                                    {naiModels.length > 0 && (
                                        <>
                                            <ChevronDown size={16} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 opacity-60" />
                                            <select
                                                aria-label="选择常见 NAI 模型"
                                                value=""
                                                onChange={(event) => {
                                                    if (event.target.value) updateActivePreset({ model: event.target.value });
                                                }}
                                                className="absolute inset-y-0 right-0 w-10 cursor-pointer opacity-0"
                                            >
                                                <option value="">快速选择模型...</option>
                                                {naiModels.map(m => (
                                                    <option key={m} value={m}>{m}</option>
                                                ))}
                                            </select>
                                        </>
                                    )}
                                </div>
                                <button
                                    type="button"
                                    onClick={fetchNaiModels}
                                    disabled={isFetchingNaiModels}
                                    className="ui-btn ui-btn-soft-action min-h-11 shrink-0"
                                >
                                    <RefreshCw size={16} className={isFetchingNaiModels ? "animate-spin" : ""} />
                                    {isFetchingNaiModels ? "验证中" : "验证 Token"}
                                </button>
                            </div>
                            <span className="menu-desc ml-1 opacity-70">模型下拉列表内置于应用；“验证 Token”只检查凭证，不会发起生图。</span>
                        </div>

                        <div className="image-api-field flex flex-col gap-1">
                            <label className="menu-desc ml-1">分辨率 (Resolution)</label>
                            <Select
                                value={naiSettings.activePreset.resolution}
                                onChange={(event) => updateActivePreset({ resolution: event.target.value })}
                            >
                                {NOVELAI_RESOLUTION_OPTIONS.map(opt => (
                                    <option key={opt.value} value={opt.value}>{opt.label}</option>
                                ))}
                            </Select>
                        </div>

                        <div className="image-api-field grid grid-cols-2 gap-3">
                            <div className="flex flex-col gap-1">
                                <label className="menu-desc ml-1">采样器 (Sampler)</label>
                                <Select
                                    value={naiSettings.activePreset.sampler}
                                    onChange={(event) => updateActivePreset({ sampler: event.target.value })}
                                >
                                    {NOVELAI_SAMPLER_OPTIONS.map(opt => (
                                        <option key={opt.value} value={opt.value}>{opt.label}</option>
                                    ))}
                                </Select>
                            </div>

                            <div className="flex flex-col gap-1">
                                <label className="menu-desc ml-1">调度器 (Schedule)</label>
                                <Select
                                    value={naiSettings.activePreset.noiseSchedule || "karras"}
                                    onChange={(event) => updateActivePreset({ noiseSchedule: event.target.value })}
                                >
                                    {NOVELAI_NOISE_SCHEDULE_OPTIONS.map(opt => (
                                        <option key={opt.value} value={opt.value}>{opt.label}</option>
                                    ))}
                                </Select>
                            </div>
                        </div>

                        <div className="image-api-field grid grid-cols-2 gap-3">
                            <div className="flex flex-col gap-1">
                                <label className="menu-desc ml-1">步数 (Steps: {naiSettings.activePreset.steps})</label>
                                <Input
                                    type="number"
                                    min={1}
                                    max={50}
                                    value={naiSettings.activePreset.steps}
                                    onChange={(event) => updateActivePreset({
                                        steps: Math.max(1, Math.min(50, parseInt(event.target.value, 10) || 28)),
                                    })}
                                />
                            </div>

                            <div className="flex flex-col gap-1">
                                <label className="menu-desc ml-1">提示词相关度 (CFG Scale: {naiSettings.activePreset.scale})</label>
                                <Input
                                    type="number"
                                    min={1}
                                    max={30}
                                    step={0.1}
                                    value={naiSettings.activePreset.scale}
                                    onChange={(event) => updateActivePreset({
                                        scale: Math.max(1, Math.min(30, parseFloat(event.target.value) || 6.0)),
                                    })}
                                />
                            </div>
                        </div>

                        <div className="image-api-field flex flex-col gap-1">
                            <label className="menu-desc ml-1">画师串 / 正面质量提示词 (Positive / Quality)</label>
                            <Textarea
                                value={naiSettings.activePreset.positivePrompt}
                                onChange={(event) => updateActivePreset({ positivePrompt: event.target.value })}
                                placeholder="masterpiece, best quality, very aesthetic, artist:..."
                                rows={3}
                            />
                            <span className="menu-desc ml-1 opacity-70">
                                会作为基础风格与角色聊天的画面描述组合发送。
                            </span>
                        </div>

                        <div className="image-api-field flex flex-col gap-1">
                            <label className="menu-desc ml-1">负面提示词 (Undesired Content / Negative)</label>
                            <Textarea
                                value={naiSettings.activePreset.negativePrompt}
                                onChange={(event) => updateActivePreset({ negativePrompt: event.target.value })}
                                placeholder="lowres, bad anatomy, bad hands, blurry..."
                                rows={3}
                            />
                        </div>

                        <div className="image-api-field grid grid-cols-2 gap-2 pt-1">
                            <label className="flex min-h-11 items-center gap-2 cursor-pointer">
                                <input
                                    type="checkbox"
                                    checked={naiSettings.activePreset.qualityToggle !== false}
                                    onChange={(e) => updateActivePreset({ qualityToggle: e.target.checked })}
                                    className="rounded border-[var(--c-card-border)]"
                                />
                                <span className="text-xs font-medium">启用质量词 (Quality+)</span>
                            </label>
                            <label className="flex min-h-11 items-center gap-2 cursor-pointer">
                                <input
                                    type="checkbox"
                                    checked={naiSettings.activePreset.smea === true}
                                    onChange={(e) => updateActivePreset({ smea: e.target.checked })}
                                    className="rounded border-[var(--c-card-border)]"
                                />
                                <span className="text-xs font-medium">启用 SMEA</span>
                            </label>
                        </div>
                    </>
                ) : (
                    /* --- OpenAI 模式配置面板 --- */
                    <>
                        <div className={ios ? "image-api-presets" : "flex flex-col gap-2 rounded-xl bg-[var(--c-input)]/40 p-3 border border-[var(--c-card-border)]"}>
                            <div className="flex flex-col items-stretch gap-2 sm:flex-row sm:items-center sm:justify-between">
                                <label className="menu-label text-sm font-semibold">{ios ? "OpenAI 配置预设" : "OpenAI API 配置预设"}</label>
                                <div className={ios ? "flex gap-2" : "grid grid-cols-2 gap-2 sm:flex"}>
                                    <button type="button" onClick={addOpenAiPreset} className="ui-btn ui-btn-soft-action min-h-11 !px-3 !py-2 text-xs flex items-center gap-1"><Plus size={14} />新建预设</button>
                                    {!ios && openaiPresets.length > 1 && <button type="button" onClick={() => setPendingDeleteOpenAiPresetId(activeOpenAiPresetId)} className="ui-btn ui-btn-danger min-h-11 !px-3 !py-2 text-xs flex items-center gap-1"><Trash2 size={14} />删除预设</button>}
                                </div>
                            </div>
                            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                                <div className="flex flex-col gap-1">
                                    {!ios && <span className="menu-desc ml-1">当前预设</span>}
                                    {ios ? (
                                    <div className="settings-preset-options">
                                        {openaiPresets.map(p => (
                                            <SettingsSwipeRow key={p.id} label={p.name} onRemove={openaiPresets.length > 1 ? () => setPendingDeleteOpenAiPresetId(p.id) : undefined}>
                                                <button type="button" aria-pressed={p.id === activeOpenAiPresetId} onClick={() => selectOpenAiPreset(p.id)}>{p.name.trim() || "未命名预设"}</button>
                                            </SettingsSwipeRow>
                                        ))}
                                    </div>
                                    ) : (
                                    <Select value={activeOpenAiPresetId} onChange={(event) => selectOpenAiPreset(event.target.value)}>
                                        {openaiPresets.map(preset => <option key={preset.id} value={preset.id}>{preset.name.trim() || "未命名预设"}</option>)}
                                    </Select>
                                    )}
                                </div>
                                <div className="flex flex-col gap-1">
                                    <span className="menu-desc ml-1">预设备注</span>
                                    <Input type="text" value={activeOpenAiPreset.name} onChange={(event) => updateOpenAiPreset({ name: event.target.value })} placeholder="未命名预设" />
                                </div>
                            </div>
                        </div>

                        {!isAndroidApp() && <div className="image-api-field flex flex-col gap-1">
                            <label className="menu-desc ml-1">请求方式</label>
                            <Select value={activeOpenAiPreset.requestMode} onChange={(event) => updateOpenAiPreset({ requestMode: event.target.value as ImageGenerationSettingsType["requestMode"] })}>
                                <option value="server">{ios ? "服务端转发（推荐）" : "服务端转发（推荐，可避免跨域报错）"}</option>
                                <option value="direct">{ios ? "浏览器直连" : "浏览器直连（需接口允许 CORS 跨域）"}</option>
                            </Select>
                            {ios && <p className="menu-desc">浏览器直连需要接口支持跨域请求。</p>}
                        </div>}

                        <div className="image-api-field flex flex-col gap-1">
                            <label className="menu-desc ml-1">Base URL</label>
                            <Input
                                type="url"
                                value={activeOpenAiPreset.baseUrl}
                                onChange={(event) => updateOpenAiPreset({ baseUrl: event.target.value })}
                                placeholder="https://api.example.com/v1"
                            />
                        </div>

                        <div className="image-api-field flex flex-col gap-1">
                            <label className="menu-desc ml-1">API Key</label>
                            <Input
                                type="password"
                                value={activeOpenAiPreset.apiKey}
                                onChange={(event) => updateOpenAiPreset({ apiKey: event.target.value })}
                                placeholder="sk-..."
                            />
                        </div>

                        <div className="image-api-field flex flex-col gap-1">
                            <label className="menu-desc ml-1">模型名</label>
                            <div className="flex gap-2">
                                <div className="relative flex-1">
                                    <Input
                                        type="text"
                                        value={activeOpenAiPreset.model}
                                        onChange={(event) => updateOpenAiPreset({ model: event.target.value })}
                                        placeholder="gpt-image-2 / nai-diffusion-4"
                                        className={models.length > 0 ? "w-full pr-9" : "w-full"}
                                    />
                                    {models.length > 0 && (
                                        <>
                                            <ChevronDown size={16} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 opacity-60" />
                                            <select
                                                aria-label="选择拉取到的模型"
                                                value=""
                                                onChange={(event) => {
                                                    if (event.target.value) updateOpenAiPreset({ model: event.target.value });
                                                }}
                                                className="absolute inset-y-0 right-0 w-10 cursor-pointer opacity-0"
                                            >
                                                <option value="">选择拉取到的模型...</option>
                                                {models.map(model => <option key={model} value={model}>{model}</option>)}
                                            </select>
                                        </>
                                    )}
                                </div>
                                <button
                                    type="button"
                                    onClick={fetchModels}
                                    disabled={isFetchingModels}
                                    className="ui-btn ui-btn-soft-action shrink-0"
                                >
                                    <RefreshCw size={16} className={isFetchingModels ? "animate-spin" : ""} />
                                    {isFetchingModels ? "拉取中" : "拉取模型"}
                                </button>
                            </div>
                        </div>

                        <div className="image-api-field grid grid-cols-2 gap-3">
                            <div className="flex flex-col gap-1">
                                <label className="menu-desc ml-1">尺寸</label>
                                <Select value={activeOpenAiPreset.size} onChange={(event) => {
                                        const size = event.target.value;
                                        updateOpenAiPreset({ size, extraPrompt: withRatioHint(activeOpenAiPreset.extraPrompt, size) });
                                    }}>
                                    {SIZE_OPTIONS.map(option => <option key={option} value={option}>{option}</option>)}
                                </Select>
                            </div>
                            <div className="flex flex-col gap-1">
                                <label className="menu-desc ml-1">质量</label>
                                <Select value={activeOpenAiPreset.quality} onChange={(event) => updateOpenAiPreset({ quality: event.target.value })}>
                                    {QUALITY_OPTIONS.map(option => <option key={option} value={option}>{option}</option>)}
                                </Select>
                            </div>
                        </div>

                        <div className="image-api-field flex flex-col gap-1">
                            <label className="menu-desc ml-1">补充提示词</label>
                            <Textarea
                                value={activeOpenAiPreset.extraPrompt}
                                onChange={(event) => updateOpenAiPreset({ extraPrompt: event.target.value })}
                                placeholder="会和角色输出的图片描述一起发送给生图模型。"
                                rows={4}
                            />
                            <p className="menu-desc ml-1 opacity-70">
                                选择尺寸后会自动在末尾追加一句「{RATIO_HINT_MARKER}…」构图提示，用于纠正部分不认 size 参数的接口（如 gpt-image-2）。可手动修改或删除。
                            </p>
                        </div>
                    </>
                )}

                <div className="flex gap-3">
                    <button
                        type="button"
                        onClick={testGeneration}
                        disabled={isTesting}
                        className="ui-btn ui-btn-success flex-1"
                    >
                        <Image size={16} />
                        {isTesting ? "测试中..." : "测试生图"}
                    </button>
                </div>

                {shownStatus && (
                    <div role={shownStatus.success ? "status" : "alert"}>
                        <Alert variant={shownStatus.success ? "success" : "danger"}>
                            <AlertCircle size={16} className="mt-[2px] shrink-0" />
                            <span className="break-all leading-[1.5]">{shownStatus.message}</span>
                        </Alert>
                    </div>
                )}
                {testPreviewUrl && (
                    <img
                        src={testPreviewUrl}
                        alt="测试生图结果"
                        className="max-h-[220px] max-w-full self-start rounded-xl border border-[var(--c-card-border)] object-contain"
                    />
                )}
            </div>

            <div className="flex flex-col gap-2">
                <p className="settings-menu-section-title">{ios ? "图床" : "Image Hosting"}</p>
                <div className="menu-group">
                    <div className="menu-item">
                        <span className="card-icon" style={imageGenerationIconStyle}>
                            <Upload size={22} strokeWidth={1.75} />
                        </span>
                        <span className="settings-tools-menu-copy">
                            <span className="menu-label appearance-menu-item-label">允许小卷上传图床</span>
                            <span className="menu-desc settings-tools-menu-desc">开启后，小卷的图像处理套件可以把本地素材上传到公开图床并拿 URL 写 CSS。</span>
                        </span>
                        <span className="menu-right settings-tools-menu-toggle">
                            <Toggle
                                checked={settings.imageHosting.allowMascotUpload}
                                onChange={(allowMascotUpload) => updateImageHosting({ allowMascotUpload })}
                                className="settings-toggle-control"
                            />
                        </span>
                    </div>
                </div>

                <div className="image-api-secondary menu-group p-4 flex flex-col gap-4">
                    <div className="flex flex-col gap-1">
                        <label className="menu-desc ml-1">图床提供方</label>
                        <Select
                            value={settings.imageHosting.provider}
                            onChange={(event) => updateImageHosting({
                                provider: event.target.value as ImageGenerationSettingsType["imageHosting"]["provider"],
                            })}
                        >
                            {IMAGE_HOSTING_PROVIDER_OPTIONS.map(option => (
                                <option key={option.value} value={option.value}>{option.label}</option>
                            ))}
                        </Select>
                    </div>

                    <div className="flex flex-col gap-1">
                        <label className="menu-desc ml-1">ImgBB API Key</label>
                        <Input
                            type="password"
                            value={settings.imageHosting.imgbbApiKey}
                            onChange={(event) => updateImageHosting({ imgbbApiKey: event.target.value })}
                            placeholder="从 imgbb.com/api/1 获取"
                            disabled={settings.imageHosting.provider !== "imgbb"}
                        />
                        <span className="menu-desc ml-1">Key 只保存在当前项目设置里；小卷工具结果不会显示它。</span>
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                        <div className="flex flex-col gap-1">
                            <label className="menu-desc ml-1">默认过期秒数</label>
                            <Input
                                type="number"
                                min={0}
                                max={15552000}
                                value={settings.imageHosting.defaultExpirationSeconds}
                                onChange={(event) => updateImageHosting({
                                    defaultExpirationSeconds: Math.max(0, Number.parseInt(event.target.value, 10) || 0),
                                })}
                                disabled={settings.imageHosting.provider !== "imgbb"}
                            />
                            <span className="menu-desc ml-1">0 表示不过期。</span>
                        </div>
                        <div className="flex flex-col gap-1">
                            <label className="menu-desc ml-1">上传上限 KB</label>
                            <Input
                                type="number"
                                min={64}
                                max={32768}
                                value={Math.round(settings.imageHosting.maxUploadBytes / 1024)}
                                onChange={(event) => updateImageHosting({
                                    maxUploadBytes: Math.max(64, Number.parseInt(event.target.value, 10) || 900) * 1024,
                                })}
                                disabled={settings.imageHosting.provider !== "imgbb"}
                            />
                            <span className="menu-desc ml-1">默认 900KB，适合 CSS 主题素材。</span>
                        </div>
                    </div>

                    <div className="menu-item !px-0 !py-0">
                        <span className="settings-tools-menu-copy">
                            <span className="menu-label appearance-menu-item-label">上传前自动转 WebP</span>
                            <span className="menu-desc settings-tools-menu-desc">减小 PNG/JPEG 体积；GIF 会保留原格式。</span>
                        </span>
                        <span className="menu-right settings-tools-menu-toggle">
                            <Toggle
                                checked={settings.imageHosting.autoConvertToWebp}
                                onChange={(autoConvertToWebp) => updateImageHosting({ autoConvertToWebp })}
                                className="settings-toggle-control"
                                disabled={settings.imageHosting.provider !== "imgbb"}
                            />
                        </span>
                    </div>
                </div>
            </div>

            <div className="flex flex-col gap-2">
                <p className="settings-menu-section-title">{ios ? "角色外貌与参考图" : "Character Identity"}</p>
                {isNaiImageModel(settings) && (
                    <Alert variant="info">
                        <Info size={16} className="mt-[2px] shrink-0" />
                        <span className="leading-[1.5]">NAI 只使用外貌文字，不上传参考图。已保存的图片可继续用于 GPT 生图。</span>
                    </Alert>
                )}
                <div
                    className="menu-group max-h-[292px] overscroll-contain"
                    style={{ overflowY: "auto", touchAction: "pan-y" }}
                    role="region"
                    aria-label="参考图用户身份与角色列表"
                    tabIndex={0}
                >
                    {referenceSubjects.length === 0 ? (
                        <div className="ui-empty py-8">
                            <Camera size={22} />
                            <span className="menu-desc">暂无角色。</span>
                        </div>
                    ) : referenceSubjects.map((character, index) => {
                        const preview = referencePreviews[character.id];
                        const ref = referenceFor(character.id);
                        return (
                            <Fragment key={character.id}>
                                {(index === 0 || index === userIdentities.length) && (
                                    <div className="menu-desc px-3 py-2 font-medium">{character.isUser ? "用户身份" : "角色"}</div>
                                )}
                                <button
                                    type="button"
                                    className={`menu-item w-full text-left ${selectedCharacterId === character.id ? "bg-[var(--c-input)]" : ""}`}
                                    onClick={() => { setSelectedCharacterId(character.id); setReferenceUploadNotice(null); }}
                                >
                                    <span className="h-11 w-11 shrink-0 overflow-hidden rounded-xl bg-[var(--c-input)]">
                                        {preview ? (
                                            <img src={preview} alt="" className="h-full w-full object-cover" />
                                        ) : character.avatar ? (
                                            <img src={character.avatar} alt="" className="h-full w-full object-cover" />
                                        ) : (
                                            <span className="flex h-full w-full items-center justify-center ts-13 font-semibold text-[var(--c-icon)]">
                                                {character.name.slice(0, 1)}
                                            </span>
                                        )}
                                    </span>
                                    <span className="min-w-0 flex flex-1 flex-col">
                                        <span className="menu-label truncate">{character.name}</span>
                                        <span className="menu-desc truncate">
                                            {preview ? (ref?.enabled === false ? "参考图已关闭" : "参考图已启用") : "未上传参考图"}
                                            {ref?.featurePrompt?.trim() ? " · 已设外貌" : ""}
                                            {ref?.naiFeaturePrompt?.trim() ? " · 已设 NAI 标签" : ""}
                                        </span>
                                    </span>
                                    <ChevronDown size={16} className={selectedCharacterId === character.id ? "-rotate-90 opacity-70" : "opacity-40"} />
                                </button>
                            </Fragment>
                        );
                    })}
                </div>

                {selectedCharacter && (
                    <div className="image-api-secondary menu-group p-4 flex flex-col gap-4">
                        <div className="flex items-center justify-between gap-3">
                            <div className="min-w-0">
                                <div className="menu-label truncate">{selectedCharacter.name} · 专属生图设定</div>
                                <div className="menu-desc">{selectedCharacter.isUser ? "按用户身份保存外貌设定，切换配置绑定不会覆盖。" : "只影响这个角色，不会改动角色卡正文。"}</div>
                            </div>
                            {referencePreviews[selectedCharacter.id] && (
                                <button
                                    type="button"
                                    className={`ui-btn shrink-0 ${selectedReference?.enabled === false ? "ui-btn-primary" : "ui-btn-outline"}`}
                                    onClick={() => updateCharacterReference(selectedCharacter.id, { enabled: selectedReference?.enabled === false })}
                                >
                                    <Power size={16} />
                                    {selectedReference?.enabled === false ? "启用参考图" : "关闭参考图"}
                                </button>
                            )}
                        </div>

                        <div className="flex flex-col gap-1">
                            <label className="menu-desc ml-1" htmlFor="image-appearance">中文外貌描述（GPT）</label>
                            <Textarea
                                id="image-appearance"
                                value={selectedReference?.featurePrompt || ""}
                                onChange={(event) => updateCharacterReference(selectedCharacter.id, { featurePrompt: event.target.value })}
                                placeholder="例如：黑色长卷发、灰蓝色眼睛、左眼下有一颗小痣、清冷气质……"
                                rows={4}
                            />
                            <span className="menu-desc ml-1">GPT 使用这栏描述，可保留原有的中英文内容。</span>
                        </div>

                        <div className="flex flex-col gap-1">
                            <label className="menu-desc ml-1" htmlFor="nai-appearance">英文外貌标签（NAI）</label>
                            <Textarea
                                id="nai-appearance"
                                value={selectedReference?.naiFeaturePrompt || ""}
                                onChange={(event) => updateCharacterReference(selectedCharacter.id, { naiFeaturePrompt: event.target.value })}
                                placeholder="long curly black hair, blue-gray eyes, mole under left eye"
                                rows={3}
                            />
                            <span className="menu-desc ml-1">NAI 优先使用这栏英文标签。留空时沿用上方描述，如需翻译会调用文字 API。</span>
                        </div>

                        {settings.provider !== "novelai" && (
                            <div className="flex gap-2">
                                <button
                                    type="button"
                                    className="ui-btn ui-btn-soft-action flex-1"
                                    disabled={Boolean(referenceUploadingId)}
                                    onClick={() => {
                                        const input = document.createElement("input");
                                        input.type = "file";
                                        input.accept = "image/jpeg,image/png,image/webp,image/gif";
                                        input.onchange = async () => {
                                            const file = input.files?.[0];
                                            if (file) await uploadReference(selectedCharacter.id, file);
                                        };
                                        input.click();
                                    }}
                                >
                                    <Upload size={16} />
                                    {referenceUploadingId === selectedCharacter.id ? "正在保存…" : referencePreviews[selectedCharacter.id] ? "更换参考图" : "选择参考图"}
                                </button>
                                {referencePreviews[selectedCharacter.id] && (
                                    <button type="button" className="ui-btn ui-btn-outline flex-1" onClick={() => openFaceCrop(selectedCharacter.id)}>
                                        <ScanFace size={16} />
                                        选取脸部
                                    </button>
                                )}
                            </div>
                        )}
                        {referenceUploadNotice && <p role="status" className={referenceUploadNotice.success ? "menu-desc" : "menu-desc text-red-600"}>{referenceUploadNotice.message}</p>}
                    </div>
                )}
            </div>

            {cropCharacterId && referencePreviews[cropCharacterId] && (
                <ContentDialog
                    title="选取脸部锁定区域"
                    confirmLabel="保存选区"
                    cancelLabel="取消"
                    onCancel={() => setCropCharacterId(null)}
                    onConfirm={() => {
                        updateCharacterReference(cropCharacterId, { faceCrop: cropDraft, enabled: true });
                        setCropCharacterId(null);
                    }}
                >
                    <div className="flex flex-col gap-3">
                        <p className="menu-desc">拖动方框覆盖角色脸部；发送参考图时只会截取这个区域，减少服装和背景干扰。</p>
                        <div ref={cropContainerRef} className="relative mx-auto w-fit max-h-[52vh] max-w-full overflow-hidden rounded-xl bg-black/80">
                            <img
                                src={referencePreviews[cropCharacterId]}
                                alt="参考图脸部选取"
                                draggable={false}
                                className="block max-h-[52vh] max-w-full select-none object-contain"
                                onLoad={updateCropViewport}
                            />
                            {cropViewport.width > 0 && cropViewport.height > 0 && (
                                <button
                                    type="button"
                                    aria-label="拖动脸部选区"
                                    className="absolute cursor-move touch-none border-2 border-white bg-white/10 shadow-[0_0_0_999px_rgba(0,0,0,0.42)]"
                                    style={{
                                        left: cropDraft.x * cropViewport.width,
                                        top: cropDraft.y * cropViewport.height,
                                        width: cropDraft.size * Math.min(cropViewport.width, cropViewport.height),
                                        height: cropDraft.size * Math.min(cropViewport.width, cropViewport.height),
                                    }}
                                    onPointerDown={handleCropPointerDown}
                                    onPointerMove={handleCropPointerMove}
                                    onPointerUp={handleCropPointerUp}
                                    onPointerCancel={handleCropPointerUp}
                                >
                                    <span className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-black/60 px-2 py-1 text-xs text-white">拖到脸部</span>
                                </button>
                            )}
                        </div>
                        <label className="flex items-center gap-3 menu-desc">
                            选区大小
                            <input
                                type="range"
                                min="18"
                                max="80"
                                value={Math.round(cropDraft.size * 100)}
                                onChange={(event) => setCropDraft(current => ({ ...current, size: Number(event.target.value) / 100 }))}
                                className="flex-1"
                            />
                        </label>
                    </div>
                </ContentDialog>
            )}

            {pendingDeletePresetId && (
                <ConfirmDialog
                    title="确认删除预设？"
                    message={`预设“${naiSettings.presets.find(p => p.id === pendingDeletePresetId)?.name || "未命名预设"}”删除后无法恢复。`}
                    icon={Trash2}
                    variant="danger"
                    confirmLabel="确认删除"
                    cancelLabel="取消"
                    onConfirm={() => {
                        deletePreset(pendingDeletePresetId);
                        setPendingDeletePresetId(null);
                    }}
                    onCancel={() => setPendingDeletePresetId(null)}
                />
            )}

            {pendingDeleteOpenAiPresetId && (
                <ConfirmDialog
                    title="确认删除 OpenAI 预设？"
                    message={`预设“${openaiPresets.find(preset => preset.id === pendingDeleteOpenAiPresetId)?.name || "未命名预设"}”及其中的 API 配置删除后无法恢复。`}
                    icon={Trash2}
                    variant="danger"
                    confirmLabel="确认删除"
                    cancelLabel="取消"
                    onConfirm={() => {
                        deleteOpenAiPreset(pendingDeleteOpenAiPresetId);
                        setPendingDeleteOpenAiPresetId(null);
                    }}
                    onCancel={() => setPendingDeleteOpenAiPresetId(null)}
                />
            )}

        </div>
    );
}
