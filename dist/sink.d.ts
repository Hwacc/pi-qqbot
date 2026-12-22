import type { ReplyTarget } from "@tencent-connect/qqbot-nodejs";
import type { ReplyBudget } from "./reply-budget.ts";
import type { Sticker } from "./stickers.ts";
import type { Sink } from "./types.ts";
/** QQ 单条纯文本消息的实际上限，留出余量避免被平台拒绝。 */
export declare const TEXT_LIMIT = 4500;
/** QQ 流式消息允许的最小刷新间隔。 */
export declare const STREAM_THROTTLE_MS = 300;
/** sink 只用到的 bot 能力，便于独立测试。 */
export interface BotLike {
    sendText(target: ReplyTarget, text: string): Promise<unknown>;
    sendMarkdown(target: ReplyTarget, text: string): Promise<unknown>;
    sendImage(target: ReplyTarget, source: {
        localPath: string;
    }): Promise<unknown>;
    openStream(options: {
        target: ReplyTarget;
        throttleMs?: number;
    }): StreamLike;
}
export interface StreamLike {
    update(text: string): Promise<void>;
    complete(): Promise<unknown>;
}
export interface SinkOptions {
    /** 私聊走流式；群聊与关掉流式时按上限切分。 */
    streaming: boolean;
    /** 用 Markdown 发送（需要平台权限）。 */
    markdown: boolean;
    /** 按段落拆成多条气泡，模拟真人分条发消息。 */
    paragraph?: boolean;
    /** 分条模式下每轮最多的气泡数。 */
    paragraphLimit?: number;
    limit?: number;
    /** 被动回复额度，缺省不限制。 */
    budget?: ReplyBudget;
    /** 额度用尽、降级为主动发送时回调，供日志诊断。 */
    onFallback?: () => void;
    /** 可发送的表情，缺省不支持表情。 */
    stickers?: readonly Sticker[];
}
/** sink 带可更新的回复目标：同一 peer 的 turn 跨轮复用时，回复要跟到最新一条触发消息上。 */
export interface TargetableSink extends Sink {
    setTarget(target: ReplyTarget): void;
}
export declare function createSink(bot: BotLike, target: ReplyTarget, options: SinkOptions): TargetableSink;
