/**
 * peer → 会话文件的映射，落一个 JSON 文件。
 *
 * 写入走临时文件加改名，进程被杀不会留下半个 JSON；写前合并磁盘上已有条目，
 * 多实例（同一 AppID 起多个进程）不会互相覆盖掉对方的映射。
 */
export declare class MappingStore {
    readonly path: string;
    private readonly io;
    constructor(path: string, io?: StoreIo);
    get(key: string): string | undefined;
    set(key: string, value: string): void;
    delete(key: string): void;
    private load;
}
/** 便于测试替换的最小文件操作集合。 */
export interface StoreIo {
    exists(path: string): boolean;
    read(path: string): string;
    write(path: string, content: string): void;
}
