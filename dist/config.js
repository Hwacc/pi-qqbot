import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { TOOL_DISPLAY_MODES } from "./binder.js";
/** 会话忙时新消息的处理方式：排队等当前轮结束，或插话进当前轮。 */
export const MESSAGE_MODES = ["queue", "steer"];
/** 与 pi 的 ThinkingLevel 对齐；留空表示沿用宿主 settings。 */
export const THINKING_LEVELS = ["off", "minimal", "low", "medium", "high", "xhigh", "max"];
/** 默认工具集：问答 + 改文件 + 跑命令。 */
export const DEFAULT_TOOLS = ["read", "ls", "grep", "find", "edit", "write", "bash"];
/** 配置文件默认位置：**当前工作目录**下的 `pi-qqbot.json`，随 `PI_QQBOT_CONFIG` 覆盖。 */
export const CONFIG_FILE_NAME = "pi-qqbot.json";
/**
 * 读配置：JSON 文件是唯一权威来源。
 *
 * 环境变量只留两个口子：`PI_QQBOT_CONFIG` 指到别的配置文件，
 * `QQBOT_APPID` / `QQBOT_SECRET` 供服务单元注入凭据（不必把密钥写进文件）。
 */
export function loadConfig(options = {}) {
    const env = options.env ?? process.env;
    const configPath = resolve(options.configPath ?? env.PI_QQBOT_CONFIG ?? defaultConfigPath());
    const file = existsSync(configPath) ? parseConfigFile(configPath) : {};
    const appId = env.QQBOT_APPID ?? file.appId;
    const appSecret = env.QQBOT_SECRET ?? file.appSecret;
    if (!appId)
        throw new Error(`缺少 appId：在 ${configPath} 里配置，或设置环境变量 QQBOT_APPID`);
    if (!appSecret)
        throw new Error(`缺少 appSecret：在 ${configPath} 里配置，或设置环境变量 QQBOT_SECRET`);
    const stateDir = resolve(expandHome(env.PI_QQBOT_STATE_DIR ?? file.stateDir ?? join(homedir(), ".pi-qqbot")));
    const cwd = resolve(expandHome(file.cwd ?? join(stateDir, "workspace")));
    mkdirSync(stateDir, { recursive: true, mode: 0o700 });
    mkdirSync(cwd, { recursive: true, mode: 0o700 });
    return {
        appId,
        appSecret,
        allow: new Set(file.allow ?? []),
        owner: new Set(file.owner ?? []),
        cwd,
        tools: file.tools && file.tools.length > 0 ? file.tools : DEFAULT_TOOLS,
        requireMention: file.requireMention ?? true,
        streaming: file.streaming ?? true,
        ...(optionalText(file.model) === undefined ? {} : { model: optionalText(file.model) }),
        ...(file.thinking === undefined ? {} : { thinking: file.thinking }),
        idleMs: file.idleMs ?? 30 * 60 * 1000,
        stateDir,
        toolDisplay: file.toolDisplay ?? "summary",
        typing: file.typing ?? true,
        markdown: file.markdown ?? false,
        mode: file.mode ?? "queue",
        ratePerMinute: file.ratePerMinute ?? 20,
        timeoutMs: file.timeoutMs ?? 30 * 60 * 1000,
        replyLimit: file.replyLimit ?? 5,
        replyTtlMs: file.replyTtlMs ?? 5 * 60 * 1000,
        chunkMode: file.chunkMode ?? "chunk",
        paragraphLimit: Math.max(1, file.paragraphLimit ?? 3),
        ...(optionalPath(file.stickerDir) === undefined ? {} : { stickerDir: optionalPath(file.stickerDir) }),
        stickerMax: file.stickerMax ?? 1,
        ignoreBots: file.ignoreBots ?? true,
        groupReplyChance: file.groupReplyChance ?? 0,
        injectTimestamp: file.injectTimestamp ?? true,
        noReplyToken: file.noReplyToken ?? "NO_REPLY",
        ...(optionalText(file.persona) === undefined ? {} : { persona: optionalText(file.persona) }),
        ...(file.extensions && file.extensions.length > 0 ? { extensions: file.extensions.map(expandHome) } : {}),
        debug: file.debug ?? false,
    };
}
/** 配置文件里可以写 `~/...`，展开成用户目录。 */
function expandHome(path) {
    if (path === "~")
        return homedir();
    return path.startsWith("~/") ? join(homedir(), path.slice(2)) : path;
}
function optionalText(value) {
    const trimmed = value?.trim();
    return trimmed ? trimmed : undefined;
}
function optionalPath(value) {
    const text = optionalText(value);
    return text === undefined ? undefined : resolve(expandHome(text));
}
/**
 * 默认配置文件 = 启动命令所在目录下的 `pi-qqbot.json`。
 *
 * 装成全局包时包目录是只读的 node_modules，配置必须跟着用户的工作目录走。
 */
export function defaultConfigPath() {
    return join(process.cwd(), CONFIG_FILE_NAME);
}
const VALIDATORS = {
    appId: stringField,
    appSecret: stringField,
    allow: stringList,
    owner: stringList,
    cwd: stringField,
    stateDir: stringField,
    tools: stringList,
    model: stringField,
    thinking: (value, key) => oneOf(value, key, THINKING_LEVELS),
    requireMention: booleanField,
    streaming: booleanField,
    idleMs: nonNegativeNumber,
    toolDisplay: (value, key) => oneOf(value, key, TOOL_DISPLAY_MODES),
    typing: booleanField,
    markdown: booleanField,
    mode: (value, key) => oneOf(value, key, MESSAGE_MODES),
    ratePerMinute: nonNegativeNumber,
    timeoutMs: nonNegativeNumber,
    replyLimit: nonNegativeNumber,
    replyTtlMs: nonNegativeNumber,
    chunkMode: (value, key) => oneOf(value, key, ["chunk", "paragraph"]),
    paragraphLimit: nonNegativeNumber,
    stickerDir: stringField,
    stickerMax: nonNegativeNumber,
    ignoreBots: booleanField,
    groupReplyChance: (value, key) => {
        const parsed = nonNegativeNumber(value, key);
        if (parsed > 1)
            throw new Error(`配置项 ${key} 必须在 0–1 之间：${parsed}`);
        return parsed;
    },
    injectTimestamp: booleanField,
    noReplyToken: stringField,
    persona: stringField,
    extensions: stringList,
    debug: booleanField,
};
/** 逐项校验；未知字段直接报错，避免拼错的键被静默忽略。 */
function parseConfigFile(path) {
    const raw = readFileSync(path, "utf8");
    let parsed;
    try {
        parsed = JSON.parse(raw);
    }
    catch (error) {
        throw new Error(`配置文件不是合法 JSON：${path}（${error instanceof Error ? error.message : String(error)}）`);
    }
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
        throw new Error(`配置文件必须是对象：${path}`);
    }
    const result = {};
    for (const [key, value] of Object.entries(parsed)) {
        const validator = VALIDATORS[key];
        if (!validator)
            throw new Error(`配置文件里有未知字段：${key}（${path}）`);
        if (value === undefined || value === null)
            continue;
        result[key] = validator(value, key);
    }
    return result;
}
function stringField(value, key) {
    if (typeof value !== "string")
        throw new Error(`配置项 ${key} 必须是字符串`);
    return value;
}
function stringList(value, key) {
    if (!Array.isArray(value) || value.some((item) => typeof item !== "string")) {
        throw new Error(`配置项 ${key} 必须是字符串数组`);
    }
    return value;
}
function booleanField(value, key) {
    if (typeof value !== "boolean")
        throw new Error(`配置项 ${key} 必须是布尔值`);
    return value;
}
function nonNegativeNumber(value, key) {
    if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
        throw new Error(`配置项 ${key} 必须是非负数字`);
    }
    return value;
}
function oneOf(value, key, allowed) {
    if (typeof value !== "string")
        throw new Error(`配置项 ${key} 必须是字符串`);
    const match = allowed.find((item) => item === value.toLowerCase());
    if (!match)
        throw new Error(`配置项 ${key} 只能是 ${allowed.join(" / ")}：${value}`);
    return match;
}
