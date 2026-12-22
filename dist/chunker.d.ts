/**
 * 按 QQ 单条消息上限切分文本。
 *
 * 两条硬约束：代码块被拦腰截断后不可读，所以切在代码块边界并重开围栏；
 * QQ 对超长单行同样会拒绝，所以超限的单行先硬切。
 */
export declare function chunkMarkdown(text: string, limit: number): string[];
