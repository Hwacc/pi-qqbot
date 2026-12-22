export interface ServicePaths {
    stateDir: string;
    pidFile: string;
    lockFile: string;
    logFile: string;
}
export declare function servicePaths(stateDir: string): ServicePaths;
export interface StartOptions {
    paths: ServicePaths;
    cwd: string;
    command: string;
    args: string[];
    /** 日志里出现该文本即视为就绪。 */
    readyMarker: string;
    readyTimeoutMs?: number;
    maxLogBytes?: number;
}
export interface StartResult {
    pid: number;
    ready: boolean;
    rotated: boolean;
    /** 未就绪时带上日志尾部，便于定位。 */
    tail?: string;
}
/** 后台启动：日志轮转 → 派生脱离子进程 → 等它就绪（子进程自己写 PID 记录）。 */
export declare function startService(options: StartOptions): Promise<StartResult>;
export type StopOutcome = "stopped" | "not-running" | "unverified" | "forced";
/** 优雅停止：SIGTERM → 宽限期 → SIGKILL。PID 身份对不上时不动手。 */
export declare function stopService(paths: ServicePaths, graceMs?: number): Promise<StopOutcome>;
export interface ServiceStatus {
    running: boolean;
    pid?: number;
    /** 记录里的启动时刻，用于展示 uptime。 */
    startedAt?: string;
    detail?: string;
}
export declare function statusService(paths: ServicePaths): ServiceStatus;
export declare function tailText(path: string, limit?: number): string;
export declare function tailLog(paths: ServicePaths, lines?: number): string;
