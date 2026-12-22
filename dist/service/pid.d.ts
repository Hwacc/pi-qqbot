/** PID 文件旁边的身份旁路：仅凭 PID 会误杀被系统复用的无关进程。 */
export interface ProcessIdentity {
    pid: number;
    /** 进程启动时刻（ISO），来自 `ps -o lstart=`。 */
    startedAt: string;
    /** 用于日志与诊断的进程命令行。 */
    command: string;
}
export interface PidRecord extends ProcessIdentity {
    entry: string;
}
/** 读取进程身份；进程不存在返回 undefined。 */
export declare function processIdentity(pid: number): ProcessIdentity | undefined;
export declare function writePidRecord(path: string, record: PidRecord): void;
export declare function readPidRecord(path: string): PidRecord | undefined;
export declare function removePidRecord(path: string): void;
/** 判断记录里的进程是否还活着且确实是同一个（防 PID 复用）。 */
export declare function isRecordedProcessAlive(record: PidRecord): boolean;
/** 独占创建文件；已存在返回 false。 */
export declare function createExclusive(path: string): boolean;
