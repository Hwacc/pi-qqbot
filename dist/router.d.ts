import type { MappingStore } from "./store.ts";
import type { AgentBackend } from "./types.ts";
export interface SessionRouterOptions {
    /** 打开已有会话文件或新建会话，由 agent 侧实现。 */
    create(key: string, sessionFile: string | undefined): Promise<AgentBackend>;
    store: MappingStore;
    idleMs: number;
    now?: () => number;
    /** 会话目录与工作目录，用于列出历史会话（`/sessions`）。 */
    sessionDir?: string;
    cwd?: string;
}
/** 历史会话条目，供 `/sessions` 展示。 */
export interface SessionSummary {
    id: string;
    path: string;
    firstMessage: string;
    modified: Date;
    messageCount: number;
}
/**
 * peer → agent 会话的路由与生命周期。
 *
 * 两层状态：内存里的运行中会话、磁盘上的 peer → 会话文件映射。
 * 回收只释放内存，映射保留，下一条消息按会话文件恢复历史。
 * 同一个 peer 的并发请求通过 pending 合并，避免重复创建会话实例。
 */
export declare class SessionRouter {
    private readonly options;
    private readonly entries;
    private readonly pending;
    private readonly now;
    constructor(options: SessionRouterOptions);
    acquire(key: string): Promise<AgentBackend>;
    /** `/new`：丢弃当前会话与映射，下一次 acquire 创建全新会话。 */
    reset(key: string): Promise<AgentBackend>;
    /** 列出该工作目录下的历史会话，按最近修改排序。 */
    listSessions(limit?: number): Promise<SessionSummary[]>;
    /** 切到指定会话文件（`/resume`）。 */
    switchTo(key: string, sessionPath: string): Promise<AgentBackend>;
    /** 回收闲置会话，返回被回收的 peer 键；映射保留以便下次恢复。 */
    sweep(): string[];
    shutdown(): void;
    private open;
    private disposeEntry;
}
