import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { randomInt } from "node:crypto";
/** 默认配对码有效期。 */
export const DEFAULT_CODE_TTL_MS = 10 * 60 * 1000;
/**
 * 身份库：替代「改 .env 再重启」的白名单管理。
 *
 * 落一个 JSON 文件，写入走临时文件加改名；环境变量里的初始白名单只作种子导入，
 * 之后以本文件为准（种子成员被 revoke 后不会被重新导入）。
 */
export class Members {
    path;
    io;
    onCorrupt;
    data;
    constructor(path, io = diskIo, onCorrupt = () => { }) {
        this.path = path;
        this.io = io;
        this.onCorrupt = onCorrupt;
        this.data = this.load();
    }
    /** 导入环境变量种子名单；已存在的记录保持原状，被撤销的不会被复活。 */
    seed(openids) {
        let changed = false;
        for (const openid of openids) {
            if (this.data.members.some((member) => member.openid === openid))
                continue;
            this.data.members.push({ openid, addedAt: new Date().toISOString(), source: "seed" });
            changed = true;
        }
        if (changed)
            this.save();
    }
    /** 当前有效成员。 */
    list() {
        return this.data.members.filter((member) => member.revokedAt === undefined);
    }
    isMember(openid) {
        return this.list().some((member) => member.openid === openid);
    }
    revoke(openid) {
        const member = this.data.members.find((entry) => entry.openid === openid && entry.revokedAt === undefined);
        if (!member)
            return false;
        member.revokedAt = new Date().toISOString();
        member.revokedSeq = this.data.nextSeq;
        this.data.nextSeq += 1;
        this.save();
        return true;
    }
    /** 签发配对码；同一时间只保留未过期的码，避免越堆越多。 */
    issueCode(issuedBy, ttlMs = DEFAULT_CODE_TTL_MS) {
        const now = Date.now();
        this.data.codes = this.data.codes.filter((code) => code.expiresAt > now);
        const code = {
            code: randomCode(),
            issuedAt: now,
            expiresAt: now + ttlMs,
            issuedBy,
            seq: this.data.nextSeq,
        };
        this.data.nextSeq += 1;
        this.data.codes.push(code);
        this.save();
        return code;
    }
    claim(code, openid) {
        const now = Date.now();
        const normalized = code.trim().toUpperCase();
        const match = this.data.codes.find((entry) => entry.code === normalized && entry.expiresAt > now);
        if (!match)
            return { kind: "invalid" };
        const existing = this.data.members.find((member) => member.openid === openid);
        if (existing && existing.revokedAt === undefined)
            return { kind: "already" };
        if (existing?.revokedAt !== undefined) {
            // 旧码不能把人加回来：撤销之后必须由管理员签发新码
            if (existing.revokedSeq !== undefined && match.seq < existing.revokedSeq) {
                return { kind: "rotated", revokedAt: existing.revokedAt };
            }
            existing.revokedAt = undefined;
            existing.revokedSeq = undefined;
            existing.addedAt = new Date(now).toISOString();
            existing.source = "pair";
            this.save();
            return { kind: "joined" };
        }
        this.data.members.push({ openid, addedAt: new Date(now).toISOString(), source: "pair" });
        this.save();
        return { kind: "joined" };
    }
    load() {
        if (!this.io.exists(this.path))
            return { members: [], codes: [], nextSeq: 1 };
        const raw = this.io.read(this.path);
        if (raw.trim() === "")
            return { members: [], codes: [], nextSeq: 1 };
        let parsed;
        try {
            parsed = JSON.parse(raw);
            if (typeof parsed !== "object" || parsed === null)
                throw new Error("内容不是对象");
        }
        catch (error) {
            // 身份库损坏不该让机器人起不来：备份原文件后按空库启动，管理员可手工恢复
            this.backupCorrupt(raw, error instanceof Error ? error.message : String(error));
            return { members: [], codes: [], nextSeq: 1 };
        }
        const record = parsed;
        let members;
        let codes;
        try {
            members = Array.isArray(record.members) ? record.members.map(readMember) : [];
            codes = Array.isArray(record.codes) ? record.codes.map(readCode) : [];
        }
        catch (error) {
            this.backupCorrupt(raw, error instanceof Error ? error.message : String(error));
            return { members: [], codes: [], nextSeq: 1 };
        }
        // 老文件没有序号时按现有记录推一个起点，保证序号继续单调
        const highest = Math.max(0, ...members.map((member) => member.revokedSeq ?? 0), ...codes.map((code) => code.seq));
        const nextSeq = typeof record.nextSeq === "number" && record.nextSeq > highest ? record.nextSeq : highest + 1;
        return { members, codes, nextSeq };
    }
    backupCorrupt(raw, reason) {
        const backup = `${this.path}.corrupt-${Date.now()}`;
        this.io.write(backup, raw);
        this.onCorrupt(`身份库无法解析（${reason}），原文件已备份到 ${backup}，本次按空库启动`);
    }
    save() {
        this.io.write(this.path, JSON.stringify(this.data, null, "\t"));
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
/** 去掉容易读错的 0/O/1/I。 */
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
function randomCode() {
    let code = "";
    for (let index = 0; index < 8; index += 1)
        code += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
    return code;
}
function readMember(value) {
    if (typeof value !== "object" || value === null)
        throw new Error("身份库成员不是对象");
    const record = value;
    if (typeof record.openid !== "string" || typeof record.addedAt !== "string")
        throw new Error("身份库成员缺少字段");
    if (record.source !== "seed" && record.source !== "pair")
        throw new Error("身份库成员来源非法");
    return {
        openid: record.openid,
        addedAt: record.addedAt,
        source: record.source,
        ...(typeof record.revokedAt === "string" ? { revokedAt: record.revokedAt } : {}),
        ...(typeof record.revokedSeq === "number" ? { revokedSeq: record.revokedSeq } : {}),
    };
}
function readCode(value) {
    if (typeof value !== "object" || value === null)
        throw new Error("身份库配对码不是对象");
    const record = value;
    if (typeof record.code !== "string" ||
        typeof record.issuedAt !== "number" ||
        typeof record.expiresAt !== "number" ||
        typeof record.issuedBy !== "string") {
        throw new Error("身份库配对码缺少字段");
    }
    return {
        code: record.code,
        issuedAt: record.issuedAt,
        expiresAt: record.expiresAt,
        issuedBy: record.issuedBy,
        seq: typeof record.seq === "number" ? record.seq : 0,
    };
}
