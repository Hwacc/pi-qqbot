import type { MessageMode } from "./config.ts";
export interface EnqueuePlan {
    /** 实际使用的入队方式。 */
    mode: MessageMode;
    /** 需要回复给用户的提示，空闲时无需提示。 */
    notice?: string;
}
/**
 * 会话忙时新消息怎么处理。空闲时直接开新一轮，不需要提示；
 * 忙时按配置插话或排队，并告知排在谁后面，避免用户以为消息丢了。
 */
export declare function planEnqueue(isRunning: boolean, mode: MessageMode, queueLength: number): EnqueuePlan;
/** 群聊收到消息的即时回执：忙时用排队/插话提示，空闲时给统一确认；私聊不发。 */
export declare function receiptText(isGroup: boolean, planNotice: string | undefined): string | undefined;
