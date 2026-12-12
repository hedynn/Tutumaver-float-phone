import { isPersonalPushCloudActive, loadPersonalPushCloudState, personalPushFetch } from "./personal-push-cloud";

type Cancellation = { triggerKey?: string; triggerPrefix?: string; excludeKey?: string; jobId?: string };
type Log = {
    booked: Record<string, number>;
    cancel: Record<string, Cancellation>;
    delivered: string[];
};

let heartbeat = 0;
let failure = "";
let project = "";
let log: Log;

function state() {
    const cloud = loadPersonalPushCloudState();
    const key = cloud ? "push-recovery:" + cloud.projectRef + ":" + cloud.deployedAt : "";
    if (log && project === key) return log;
    project = key;
    heartbeat = 0;
    failure = "";
    log = { booked: {}, cancel: {}, delivered: [] };
    try {
        const saved = JSON.parse(localStorage.getItem(key) || "null");
        if (saved?.booked && saved.cancel && Array.isArray(saved.delivered)) log = saved;
    } catch {}
    return log;
}

function save(data: Log) {
    if (!project || data !== log) return;
    try { localStorage.setItem(project, JSON.stringify(data)); }
    catch { failure = "设备存储不可用"; }
}

export function pushStatus() {
    const data = state();
    const booked = Object.values(data.booked).filter(time => time > Date.now()).length;
    return { booked, cancelling: Object.keys(data.cancel).length, heartbeat, failure };
}

export function delivered(id: string, mark = false) {
    const data = state();
    if (data.delivered.includes(id)) return true;
    if (mark) {
        data.delivered = [...data.delivered.slice(-499), id];
        save(data);
    }
    return false;
}

function matches(key: string, item: Cancellation) {
    return item.triggerKey ? item.triggerKey === key :
        !!item.triggerPrefix && key.startsWith(item.triggerPrefix) && key !== item.excludeKey;
}

export function bookedUntil(key: string) {
    return state().booked[key] || 0;
}

const pending = new Map<string, Promise<Response>>();
export function sendJob(init: RequestInit): Promise<Response> {
    if (!isPersonalPushCloudActive()) return Promise.reject(new Error("个人云未启用"));
    const data = state();
    const body = JSON.parse(String(init.body));
    const cancel = init.method === "DELETE";
    const key = body.triggerKey || body.triggerPrefix;
    const id = cancel ? JSON.stringify(body) : "";
    if (cancel) {
        data.cancel[id] = body;
        for (const task of Object.keys(data.booked)) {
            if (matches(task, body)) delete data.booked[task];
        }
        save(data);
    }
    const lane = project + ":" + key.split(":").slice(0, 2).join(":");
    const previous = pending.get(lane);
    const send = async () => {
        if (previous) await previous.catch(() => undefined);
        if (state() !== data || !isPersonalPushCloudActive()) throw new Error("个人云已切换");
        if (cancel && data.cancel[id] !== body) return new Response(null, { status: 204 });
        if (init.method === "POST") {
            for (const [token, item] of Object.entries(data.cancel)) {
                if (!matches(key, item) || item.jobId) continue;
                delete data.cancel[token];
                if (item.triggerPrefix && !item.excludeKey) {
                    const revised = { ...item, excludeKey: key };
                    data.cancel[JSON.stringify(revised)] = revised;
                }
            }
            save(data);
        }
        const response = await personalPushFetch("jobs", { ...init, signal: AbortSignal.timeout(15000) });
        if (state() !== data) return response;
        if (!response.ok) {
            failure = "云端请求失败 HTTP " + response.status;
            return response;
        }
        if (cancel) {
            delete data.cancel[id];
            for (const task of Object.keys(data.booked)) {
                if (matches(task, body)) delete data.booked[task];
            }
        }
        if (init.method === "PATCH") heartbeat = Date.now();
        if (init.method === "POST" && body.kind !== "reply_bailout") {
            const now = Date.now();
            for (const [task, time] of Object.entries(data.booked)) if (time < now) delete data.booked[task];
            data.booked[key] = Date.parse(body.executeAt);
        }
        if (init.method !== "PATCH") save(data);
        return response;
    };
    const request = send().catch(error => {
        if (data === log) failure = "个人云连接中断";
        throw error;
    }).finally(() => {
        if (pending.get(lane) === request) pending.delete(lane);
    });
    pending.set(lane, request);
    return request;
}

export async function retryCancellations() {
    const data = state();
    for (const [id, item] of Object.entries(data.cancel)) {
        if (state() !== data || !isPersonalPushCloudActive()) return;
        if (!data.cancel[id]) continue;
        await sendJob({ method: "DELETE", body: JSON.stringify(item) }).catch(() => undefined);
    }
}
