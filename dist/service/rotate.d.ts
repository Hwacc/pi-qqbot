/** 日志超过上限就轮转成 `.1`；只在启动时检查，运行中不打断写入。 */
export declare function rotateLog(path: string, maxBytes: number): boolean;
