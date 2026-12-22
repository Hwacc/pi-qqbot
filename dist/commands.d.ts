import type { SessionSummary } from "./router.ts";
import { type Members } from "./members.ts";
import type { AgentBackend, Peer } from "./types.ts";
import type { CardButton } from "./qq-interactions.ts";
/** 命令执行上下文，由网关按消息装配。 */
export interface CommandContext {
    backend: AgentBackend;
    openid: string;
    peer: Peer;
    /** `/new` 需要重建会话，由路由层实现。 */
    reset(): Promise<AgentBackend>;
    /** 网关收到消息的时刻（毫秒），用于 `/ping` 拆解延迟。 */
    receivedAt: number;
    /** QQ 事件时间（毫秒），拿不到时为 undefined。 */
    eventTime?: number;
    /** 身份库与管理员判定，用于配对码相关命令。 */
    members: Members;
    isOwner: boolean;
    /** 该 peer 上一轮的输入与工具调用次数，供 `/retry` 判断风险。 */
    lastTurn(): {
        text: string;
        tools: number;
    } | undefined;
    /** 历史会话列表。 */
    sessions(): Promise<SessionSummary[]>;
    /** 按 `/sessions` 的序号切换会话。 */
    resume(index: number): Promise<string>;
    /** 读取或设置本会话的人设补充；传空串表示清除。 */
    persona(text?: string): string;
}
export type CommandCategory = "agent" | "qqbot";
/** 命令可以回一段文本，也可以回带按钮的 Markdown 卡片（QQ 私聊/群聊渲染）。 */
export type CommandReply = string | CommandCard;
export interface CommandCard {
    __card: true;
    markdown: string;
    buttons?: readonly CardButton[];
    fallbackText: string;
}
/** 只有首段是已知命令才拦下，避免把普通提问里带斜杠的内容当成命令。 */
export declare function parseCommand(text: string): {
    name: string;
    args: string;
} | undefined;
/** 执行命令并返回要回复的文案或卡片；不是命令时返回 undefined。 */
export declare function runCommand(text: string, ctx: CommandContext): Promise<CommandReply | undefined>;
/** 按 agent / qqbot 分组展示，与 dsh-qqbot 的 `/bot-help` 一致。 */
export declare function helpText(): string;
