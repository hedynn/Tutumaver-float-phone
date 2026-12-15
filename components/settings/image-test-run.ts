type ImageTestState = { busy: boolean; blob: Blob | null; status: { success: boolean; message: string } | null };
const initial: ImageTestState = { busy: false, blob: null, status: null };
let current = initial;
const listeners = new Set<() => void>();

export const getImageTestRun = () => current;
export const getInitialImageTestRun = () => initial;
export function subscribeImageTestRun(listener: () => void) {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
}

function update(next: ImageTestState) {
    current = next;
    for (const listener of listeners) listener();
}

/** Hold only one test and its latest image for the life of this page, not the settings panel. */
export async function runImageTest(action: () => Promise<Blob | null>) {
    if (current.busy) return;
    update({ ...current, busy: true, status: null });
    try {
        const blob = await action();
        if (!blob) throw new Error("图像生成未返回结果。");
        update({ busy: false, blob, status: { success: true, message: "测试生图成功。" } });
    } catch (error) {
        update({ ...current, busy: false, status: { success: false, message: error instanceof Error ? error.message : String(error) } });
    }
}
