export declare function formatToolLine(name: string, args: unknown): string;
/** 工具结束行：状态 + 耗时 + 结果摘要，失败用 ✗ 并给原因。 */
export declare function formatToolResult(event: {
    name: string;
    isError: boolean;
    durationMs?: number;
    preview?: string;
}): string;
/**
 * 未授权时的加入指引。
 *
 * 这里必须给完整标识：首次配置的管理员没有别的途径拿到自己的 openid，
 * 群聊也要靠群 openid 才能加白名单，脱敏会把入门流程堵死。
 */
export declare function unauthorizedText(scope: "c2c" | "group", senderId: string, groupOpenid: string): string;
/** 成员名单里的 openid 脱敏：群里执行 /members 时不向所有人暴露彼此标识。 */
export declare function maskOpenid(openid: string): string;
