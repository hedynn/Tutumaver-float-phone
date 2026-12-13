import type { ChatPluginModule, ChatPluginContext, Disposable } from "./chat-plugin-types";
declare const letters: {
    manifest: ChatPluginModule["manifest"];
    setup(ctx: ChatPluginContext, alreadyStarted?: boolean): (el: HTMLElement) => Disposable;
};
export default letters;
