import { LETTERS_CHANGED_EVENT, lettersConfig, prepareLetters, readLettersData, writeLettersData, setLettersSetting } from "./time-letters-storage";
import { connectLetters, currentLetters, isRoomOffline, LETTERS_TOAST_EVENT } from "./time-letters-events";
import { getChatDirectory, hydrateChatStorage, loadChatMessages } from "./chat-storage";
import { loadCharacters } from "./character-storage";
import { resolveAuxiliaryApiConfig } from "./settings-storage";
import { simpleLLMCall } from "./api-helpers";

function dependencies(signal: AbortSignal) {
    const timers = new Set<number>();
    signal.addEventListener("abort", () => {
        for (const id of timers) window.clearTimeout(id);
        timers.clear();
    }, { once: true });
    function schedule(fn: () => void, ms: number, repeat = false) {
        if (signal.aborted) return () => {};
        const run = () => {
            if (!repeat) timers.delete(id);
            if (!signal.aborted) {
                try { fn(); } catch (error) { console.error("时间来信任务失败", error); }
            }
        };
        const id = repeat ? window.setInterval(run, ms) : window.setTimeout(run, ms);
        timers.add(id);
        return () => { if (timers.delete(id)) window.clearTimeout(id); };
    }
    function toast(text: string, options?: {durationMs?: number}) {
        if (!signal.aborted) window.dispatchEvent(new CustomEvent(LETTERS_TOAST_EVENT, {
            detail: {text, durationMs: options?.durationMs},
        }));
    }
    return {
        signal, toast, isRoomOffline, loadChatMessages, loadCharacters, getChatDirectory,
        delay: (fn: () => void, ms: number) => schedule(fn, ms),
        every: (fn: () => void, ms: number) => schedule(fn, ms, true),
        settings: () => lettersConfig()?.settings ?? {},
        setSetting: setLettersSetting,
        read: (key: string) => readLettersData()[key],
        write(key: string, value: unknown) {
            if (!signal.aborted) writeLettersData({...readLettersData(), [key]: value});
        },
        async recognize({system, prompt, temperature}: {system: string; prompt: string; temperature: number}) {
            signal.throwIfAborted();
            const api = resolveAuxiliaryApiConfig("timeLettersApiConfigId");
            if (!api) {
                const text = "时间来信判断已暂停，请在设置 → 配置绑定中选择有效的时间来信 API";
                toast(text);
                throw new Error(text);
            }
            const result = await simpleLLMCall(api, [
                {role: "system", content: system}, {role: "user", content: prompt},
            ], {temperature, signal, appId:"time_letters", label:"时间来信 · 识别与扫描"});
            signal.throwIfAborted();
            if (result.error) {
                toast("时间来信判断失败，请检查时间来信 API 或查看运行诊断");
                throw new Error(result.error);
            }
            return result.content ?? "";
        },
    };
}
export type LettersDependencies = ReturnType<typeof dependencies>;

let stop: (() => void) | undefined;
let pending: Promise<void> | undefined;
let revision = 0;
function shutdown() {
    revision++;
    stop?.();
    stop = undefined;
    pending = undefined;
}

export function syncLetters() {
    if (pending) return pending;
    const generation = revision;
    pending = (async () => {
        await prepareLetters();
        if (generation !== revision) return;
        if (!lettersConfig()?.enabled) { shutdown(); return; }
        if (stop) return;
        const [{createLettersEngine}] = await Promise.all([import("./time-letters"), hydrateChatStorage()]);
        if (generation !== revision || !lettersConfig()?.enabled) return;
        const controller = new AbortController();
        try {
            const engine = createLettersEngine(dependencies(controller.signal));
            const detach = connectLetters(engine);
            stop = () => { detach(); controller.abort(); };
        } catch (error) {
            controller.abort();
            throw error;
        }
    })().finally(() => { if (generation === revision) pending = undefined; });
    return pending;
}

export function startLetters() {
    const refresh = () => {
        if (!lettersConfig()?.enabled) shutdown();
        void syncLetters().catch(error => console.error("时间来信启动失败", error));
    };
    window.addEventListener(LETTERS_CHANGED_EVENT, refresh);
    refresh();
    return () => { window.removeEventListener(LETTERS_CHANGED_EVENT, refresh); shutdown(); };
}

export function mountLetters(el: HTMLElement) {
    const engine = currentLetters();
    if (!engine) throw new Error("时间来信未启动");
    return engine.mount(el);
}
