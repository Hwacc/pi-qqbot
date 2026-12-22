/** 服务定义生成：只负责渲染文本，写盘与启用由 CLI 做。 */
export interface UnitContext {
    /** 绝对路径的 node 可执行文件。 */
    nodePath: string;
    /** 项目根目录。 */
    cwd: string;
    /** 入口脚本绝对路径。 */
    entry: string;
    /** 状态目录（日志与 PID）。 */
    stateDir: string;
    /** 配置文件绝对路径（JSON），作为 `PI_QQBOT_CONFIG` 传给进程。 */
    configPath: string;
}
export declare function systemdUnit(context: UnitContext): string;
export declare function launchdPlist(context: UnitContext): string;
