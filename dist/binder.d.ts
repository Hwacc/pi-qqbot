import { type Sticker } from "./stickers.ts";
import type { AgentEvent, Sink } from "./types.ts";
/** 工具调用的展示方式。 */
export declare const TOOL_DISPLAY_MODES: readonly ["summary", "live", "off"];
export type ToolDisplay = (typeof TOOL_DISPLAY_MODES)[number];
export interface BinderOptions {
    /** summary：本轮结束汇总一条；live：实时两行（按间隔合并）；off：只报失败。 */
    toolDisplay: ToolDisplay;
    /** live 模式下合并窗口（毫秒）。 */
    flushMs?: number;
    /** 可用表情；为空表示不支持表情标记。 */
    stickers?: readonly Sticker[];
    /** 每轮最多几张表情。 */
    stickerMax?: number;
    /** 模型输出该标记时本轮不回复。 */
    noReplyToken?: string;
}
export interface Binder {
    onEvent(event: AgentEvent): Promise<void>;
    /** 本轮已发生的工具调用次数。 */
    readonly toolCalls: number;
    /** 当前累积的文本，`/stop` 后用于把已生成内容发出去。 */
    readonly text: string;
}
/**
 * 把 agent 事件流翻译成渠道输出。
 *
 * 工具调用默认只在轮末汇总一次：一轮几十次调用逐条发出去会淹没对话本身。
 * 结束判定用 settled 而不是单轮结束事件：一轮之后仍可能有重试、压缩或排队消息。
 */
export declare function createBinder(sink: Sink, options: BinderOptions): Binder;
