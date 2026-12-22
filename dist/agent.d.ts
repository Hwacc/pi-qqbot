import type { Config } from "./config.ts";
import type { AgentBackend } from "./types.ts";
export type Logger = (message: string) => void;
/** 每个 peer 一个 pi 会话，会话文件按 peer 持久化，进程重启后继续同一段历史。 */
export declare function createAgentFactory(config: Config, log: Logger): (key: string, sessionFile: string | undefined) => Promise<AgentBackend>;
/** 先精确匹配 `provider/id`，再匹配裸 id，最后按唯一后缀匹配。 */
export declare function matchModel<T extends {
    provider: string;
    id: string;
}>(models: readonly T[], query: string): T | undefined;
