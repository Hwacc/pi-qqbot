import { type ToolDisplay } from "./binder.ts";
/** 会话忙时新消息的处理方式：排队等当前轮结束，或插话进当前轮。 */
export declare const MESSAGE_MODES: readonly ["queue", "steer"];
export type MessageMode = (typeof MESSAGE_MODES)[number];
/** 与 pi 的 ThinkingLevel 对齐；留空表示沿用宿主 settings。 */
export declare const THINKING_LEVELS: readonly ["off", "minimal", "low", "medium", "high", "xhigh", "max"];
export type ThinkingLevel = (typeof THINKING_LEVELS)[number];
/** 默认工具集：问答 + 改文件 + 跑命令。 */
export declare const DEFAULT_TOOLS: string[];
/** 配置文件默认位置：**当前工作目录**下的 `pi-qqbot.json`，随 `PI_QQBOT_CONFIG` 覆盖。 */
export declare const CONFIG_FILE_NAME = "pi-qqbot.json";
export interface Config {
    appId: string;
    appSecret: string;
    /** 初始白名单（种子）：首次启动导入身份库，之后以身份库为准。 */
    allow: Set<string>;
    /** 管理员 openid；留空时种子白名单即为管理员。 */
    owner: Set<string>;
    /** agent 工作目录，所有 peer 共用。 */
    cwd: string;
    tools: string[];
    /** 群聊是否必须 @ 机器人才响应。 */
    requireMention: boolean;
    /** 私聊是否流式输出；QQ 流式消息仅支持私聊。 */
    streaming: boolean;
    /** 模型标识（`provider/model` 或可唯一后缀），留空沿用宿主设置。 */
    model?: string;
    /** 思考级别，留空沿用宿主设置。 */
    thinking?: ThinkingLevel;
    /** 会话闲置多久后回收（仅释放内存，历史留在会话文件里）。 */
    idleMs: number;
    /** 会话文件与映射表的存放目录。 */
    stateDir: string;
    /** 工具调用展示方式：summary 轮末汇总 / live 实时 / off 只报失败。 */
    toolDisplay: ToolDisplay;
    /** 私聊是否发送「正在输入」状态。 */
    typing: boolean;
    /** 是否用 Markdown 发送回复（需要平台开通 Markdown 权限）。 */
    markdown: boolean;
    /** 会话忙时新消息的处理方式。 */
    mode: MessageMode;
    /** 单用户每分钟消息上限，0 表示不限。 */
    ratePerMinute: number;
    /** 单轮处理超时（毫秒），超时中止并告知用户；0 表示不设超时。 */
    timeoutMs: number;
    /** 同一条触发消息最多发几条被动回复，0 表示不限。 */
    replyLimit: number;
    /** 被动回复窗口（毫秒），超窗口改走主动发送。 */
    replyTtlMs: number;
    /** 分条发送策略：chunk 按长度切；paragraph 按段落拆成多条气泡。 */
    chunkMode: "chunk" | "paragraph";
    /** paragraph 模式下每轮最多的气泡数。 */
    paragraphLimit: number;
    /** 表情包目录，空表示不启用表情。 */
    stickerDir?: string;
    /** 每轮最多发几张表情。 */
    stickerMax: number;
    /** 是否忽略其它机器人发来的消息，避免两个 bot 互聊。 */
    ignoreBots: boolean;
    /** 群聊无人 @ 时的接话概率，0 关闭。 */
    groupReplyChance: number;
    /** 是否在提示里注入当前时间。 */
    injectTimestamp: boolean;
    /** 模型输出该标记时本轮不回复。 */
    noReplyToken: string;
    /** 全局人设补充，拼在每轮消息之前。 */
    persona?: string;
    /** 额外加载的 Pi 扩展路径（文件或目录）；`~/` 会展开。 */
    extensions?: string[];
    debug: boolean;
}
export type ConfigFile = Partial<Omit<Config, "allow" | "owner">> & {
    allow?: string[];
    owner?: string[];
};
export interface LoadConfigOptions {
    /** 配置文件路径；缺省取 `PI_QQBOT_CONFIG` 或项目根目录的 `pi-qqbot.json`。 */
    configPath?: string;
    /** 环境变量来源，仅用于覆盖凭据与配置路径。 */
    env?: NodeJS.ProcessEnv;
}
/**
 * 读配置：JSON 文件是唯一权威来源。
 *
 * 环境变量只留两个口子：`PI_QQBOT_CONFIG` 指到别的配置文件，
 * `QQBOT_APPID` / `QQBOT_SECRET` 供服务单元注入凭据（不必把密钥写进文件）。
 */
export declare function loadConfig(options?: LoadConfigOptions): Config;
/**
 * 默认配置文件 = 启动命令所在目录下的 `pi-qqbot.json`。
 *
 * 装成全局包时包目录是只读的 node_modules，配置必须跟着用户的工作目录走。
 */
export declare function defaultConfigPath(): string;
