import type { ReplyTarget } from "@tencent-connect/qqbot-nodejs";
/**
 * QQ 的被动回复额度：同一条触发消息有时间窗口与次数上限，超了平台会拒绝。
 *
 * 预算按触发消息的 msg_id 计；用完或过期后返回去掉 msgId 的目标，
 * 由调用方改走主动发送（需要在开放平台开通主动消息）。
 */
export declare class ReplyBudget {
    private readonly limit;
    private readonly ttlMs;
    private readonly now;
    private readonly used;
    constructor(limit: number, ttlMs: number, now?: () => number);
    /** 预留一次回复额度；返回实际应使用的目标。 */
    reserve(target: ReplyTarget): ReplyTarget;
    /** 该触发消息已用掉多少额度，用于诊断。 */
    usedFor(msgId: string): number;
    private sweep;
}
