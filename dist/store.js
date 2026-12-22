import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
/**
 * peer → 会话文件的映射，落一个 JSON 文件。
 *
 * 写入走临时文件加改名，进程被杀不会留下半个 JSON；写前合并磁盘上已有条目，
 * 多实例（同一 AppID 起多个进程）不会互相覆盖掉对方的映射。
 */
export class MappingStore {
    path;
    io;
    constructor(path, io = diskIo) {
        this.path = path;
        this.io = io;
    }
    get(key) {
        return this.load()[key];
    }
    set(key, value) {
        const entries = this.load();
        if (entries[key] === value)
            return;
        entries[key] = value;
        this.io.write(this.path, JSON.stringify(entries, null, "\t"));
    }
    delete(key) {
        const entries = this.load();
        if (!(key in entries))
            return;
        delete entries[key];
        this.io.write(this.path, JSON.stringify(entries, null, "\t"));
    }
    load() {
        if (!this.io.exists(this.path))
            return {};
        const raw = this.io.read(this.path);
        if (raw.trim() === "")
            return {};
        const parsed = JSON.parse(raw);
        if (typeof parsed !== "object" || parsed === null)
            throw new Error(`映射文件内容不是对象：${this.path}`);
        const entries = {};
        for (const [key, value] of Object.entries(parsed)) {
            if (typeof value !== "string")
                throw new Error(`映射文件条目不是字符串：${key}`);
            entries[key] = value;
        }
        return entries;
    }
}
const diskIo = {
    exists: (path) => existsSync(path),
    read: (path) => readFileSync(path, "utf8"),
    write: (path, content) => {
        mkdirSync(dirname(path), { recursive: true });
        const temp = `${path}.${process.pid}.tmp`;
        writeFileSync(temp, content, { encoding: "utf8", mode: 0o600 });
        renameSync(temp, path);
    },
};
