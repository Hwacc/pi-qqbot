import { SessionManager } from "@earendil-works/pi-coding-agent";
/**
 * peer → agent 会话的路由与生命周期。
 *
 * 两层状态：内存里的运行中会话、磁盘上的 peer → 会话文件映射。
 * 回收只释放内存，映射保留，下一条消息按会话文件恢复历史。
 * 同一个 peer 的并发请求通过 pending 合并，避免重复创建会话实例。
 */
export class SessionRouter {
    options;
    entries = new Map();
    pending = new Map();
    now;
    constructor(options) {
        this.options = options;
        this.now = options.now ?? Date.now;
    }
    async acquire(key) {
        const entry = this.entries.get(key);
        if (entry) {
            entry.lastUsed = this.now();
            return entry.backend;
        }
        const inflight = this.pending.get(key);
        if (inflight)
            return inflight;
        const task = this.open(key).finally(() => this.pending.delete(key));
        this.pending.set(key, task);
        return task;
    }
    /** `/new`：丢弃当前会话与映射，下一次 acquire 创建全新会话。 */
    async reset(key) {
        // 创建会话可能还在进行（加载资源要时间），先等它落地再丢弃，否则会残留一份没人回收的实例
        const inflight = this.pending.get(key);
        if (inflight)
            await inflight.catch(() => undefined);
        this.disposeEntry(key);
        this.options.store.delete(key);
        return this.acquire(key);
    }
    /** 列出该工作目录下的历史会话，按最近修改排序。 */
    async listSessions(limit = 5) {
        if (!this.options.sessionDir || !this.options.cwd)
            return [];
        const sessions = await SessionManager.list(this.options.cwd, this.options.sessionDir);
        return sessions
            .sort((left, right) => right.modified.getTime() - left.modified.getTime())
            .slice(0, limit)
            .map((info) => ({
            id: info.id,
            path: info.path,
            firstMessage: info.firstMessage,
            modified: info.modified,
            messageCount: info.messageCount,
        }));
    }
    /** 切到指定会话文件（`/resume`）。 */
    async switchTo(key, sessionPath) {
        const inflight = this.pending.get(key);
        if (inflight)
            await inflight.catch(() => undefined);
        this.disposeEntry(key);
        this.options.store.set(key, sessionPath);
        return this.acquire(key);
    }
    /** 回收闲置会话，返回被回收的 peer 键；映射保留以便下次恢复。 */
    sweep() {
        const evicted = [];
        for (const [key, entry] of this.entries) {
            // 正在跑的一轮可能远超 idleMs，回收会把对话中途杀掉
            if (entry.backend.isRunning)
                continue;
            if (this.now() - entry.lastUsed < this.options.idleMs)
                continue;
            this.disposeEntry(key);
            evicted.push(key);
        }
        return evicted;
    }
    shutdown() {
        for (const key of [...this.entries.keys()])
            this.disposeEntry(key);
    }
    async open(key) {
        const backend = await this.options.create(key, this.options.store.get(key));
        if (backend.sessionFile)
            this.options.store.set(key, backend.sessionFile);
        this.entries.set(key, { backend, lastUsed: this.now() });
        return backend;
    }
    disposeEntry(key) {
        const entry = this.entries.get(key);
        if (!entry)
            return;
        entry.backend.dispose();
        this.entries.delete(key);
    }
}
