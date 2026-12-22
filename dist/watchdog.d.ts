/**
 * 单轮超时看门狗。
 *
 * 长任务卡在模型或工具上时，用户只能干等；超时后中止本轮并给一句说明，
 * 比无限期挂着好。`timeoutMs <= 0` 表示不设超时。
 */
export interface Watchdog {
    /** 开始计时；重复调用会重置计时。 */
    arm(onTimeout: () => void): void;
    /** 本轮结束，取消计时。 */
    disarm(): void;
    readonly armed: boolean;
}
export declare function createWatchdog(timeoutMs: number): Watchdog;
