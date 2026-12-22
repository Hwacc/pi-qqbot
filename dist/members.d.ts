/** 身份来源：`seed` 来自环境变量初始白名单，`pair` 来自配对码。 */
export type MemberSource = "seed" | "pair";
export interface Member {
    openid: string;
    addedAt: string;
    source: MemberSource;
    /** 被移除的时间；移除前签发的配对码不能把人加回来。 */
    revokedAt?: string;
    /** 撤销序号，用于判断配对码是否早于撤销（同一毫秒内也能区分）。 */
    revokedSeq?: number;
}
export interface PairCode {
    code: string;
    issuedAt: number;
    expiresAt: number;
    issuedBy: string;
    /** 签发序号，与撤销序号比较决定能否重新加入。 */
    seq: number;
}
/** 默认配对码有效期。 */
export declare const DEFAULT_CODE_TTL_MS: number;
/** 需要按序号操作时的顺序：只列有效成员。 */
export type ClaimResult = {
    kind: "joined";
} | {
    kind: "already";
} | {
    kind: "invalid";
} | {
    kind: "rotated";
    revokedAt: string;
};
/**
 * 身份库：替代「改 .env 再重启」的白名单管理。
 *
 * 落一个 JSON 文件，写入走临时文件加改名；环境变量里的初始白名单只作种子导入，
 * 之后以本文件为准（种子成员被 revoke 后不会被重新导入）。
 */
export declare class Members {
    readonly path: string;
    private readonly io;
    private readonly onCorrupt;
    private data;
    constructor(path: string, io?: MembersIo, onCorrupt?: (message: string) => void);
    /** 导入环境变量种子名单；已存在的记录保持原状，被撤销的不会被复活。 */
    seed(openids: Iterable<string>): void;
    /** 当前有效成员。 */
    list(): Member[];
    isMember(openid: string): boolean;
    revoke(openid: string): boolean;
    /** 签发配对码；同一时间只保留未过期的码，避免越堆越多。 */
    issueCode(issuedBy: string, ttlMs?: number): PairCode;
    claim(code: string, openid: string): ClaimResult;
    private load;
    private backupCorrupt;
    private save;
}
/** 便于测试替换的最小文件操作集合。 */
export interface MembersIo {
    exists(path: string): boolean;
    read(path: string): string;
    write(path: string, content: string): void;
}
