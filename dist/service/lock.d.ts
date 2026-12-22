import { type PidRecord } from "./pid.ts";
/**
 * 单实例锁：一个状态目录只允许一个进程持有。
 *
 * 残留锁只有在能确认持有者已不存在时才回收；锁文件损坏时明确报错，
 * 不自动删除看不懂的东西。
 */
export declare class ProcessLock {
    readonly path: string;
    private held;
    constructor(path: string);
    acquire(record: PidRecord): void;
    release(): void;
    readHolder(): PidRecord | undefined;
}
