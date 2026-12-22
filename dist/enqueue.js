/**
 * 会话忙时新消息怎么处理。空闲时直接开新一轮，不需要提示；
 * 忙时按配置插话或排队，并告知排在谁后面，避免用户以为消息丢了。
 */
export function planEnqueue(isRunning, mode, queueLength) {
    if (!isRunning)
        return { mode };
    const ahead = queueLength + 1;
    return {
        mode,
        notice: mode === "steer" ? "已插入当前任务" : `已排队（前面还有 ${ahead} 条）`,
    };
}
/** 群聊收到消息的即时回执：忙时用排队/插话提示，空闲时给统一确认；私聊不发。 */
export function receiptText(isGroup, planNotice) {
    if (planNotice)
        return planNotice;
    return isGroup ? "已收到，正在处理" : undefined;
}
