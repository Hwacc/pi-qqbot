import { chunkMarkdown } from "./chunker.js";
/** QQ 单条纯文本消息的实际上限，留出余量避免被平台拒绝。 */
export const TEXT_LIMIT = 4500;
/** QQ 流式消息允许的最小刷新间隔。 */
export const STREAM_THROTTLE_MS = 300;
export function createSink(bot, target, options) {
    return options.streaming ? new StreamSink(bot, target) : new TextSink(bot, target, options);
}
/** 私聊：QQ 的 stream_messages 只在私聊可用，边生成边刷新同一条消息。 */
class StreamSink {
    bot;
    target;
    stream;
    constructor(bot, target) {
        this.bot = bot;
        this.target = target;
        this.stream = bot.openStream({ target, throttleMs: STREAM_THROTTLE_MS });
    }
    setTarget(target) {
        if (target === this.target)
            return;
        this.target = target;
        this.stream = this.bot.openStream({ target, throttleMs: STREAM_THROTTLE_MS });
    }
    update(text) {
        // 流式刷新失败不能变成未处理拒绝（Node 默认会让进程退出），最终内容由 finish 兜底
        void this.stream.update(text).catch(() => undefined);
    }
    async finish(text) {
        if (text.trim())
            await this.stream.update(text).catch(() => undefined);
        await this.stream.complete().catch(() => undefined);
    }
    async notice(text) {
        await this.bot.sendText(this.target, text);
    }
    async sticker() {
        // 流式消息只承载文本，表情走普通发送
    }
}
/** 群聊与非流式场景：按上限切分或按段落分条后逐条发送。 */
class TextSink {
    bot;
    target;
    options;
    limit;
    constructor(bot, target, options) {
        this.bot = bot;
        this.target = target;
        this.options = options;
        this.limit = options.limit ?? TEXT_LIMIT;
    }
    setTarget(target) {
        this.target = target;
    }
    update() { }
    async finish(text) {
        if (!text.trim()) {
            await this.notice("（本轮没有输出）");
            return;
        }
        for (const chunk of this.split(text))
            await this.send(chunk);
    }
    async notice(text) {
        for (const chunk of chunkMarkdown(text, this.limit))
            await this.sendText(chunk);
    }
    async sticker(name) {
        const available = this.options.stickers ?? [];
        const sticker = available.find((candidate) => candidate.name === name);
        if (!sticker)
            return;
        await this.bot.sendImage(this.reserve(), { localPath: sticker.path });
    }
    /** 段落模式把回复拆成多条气泡；段落太长时退化成按长度切。 */
    split(text) {
        if (!this.options.paragraph)
            return chunkMarkdown(text, this.limit);
        const paragraphs = text
            .split(/\n{2,}/)
            .map((paragraph) => paragraph.trim())
            .filter((paragraph) => paragraph.length > 0);
        const limit = this.options.paragraphLimit ?? 3;
        if (paragraphs.length <= 1)
            return chunkMarkdown(text, this.limit);
        const merged = paragraphs.slice(0, limit - 1);
        const tail = paragraphs.slice(limit - 1).join("\n\n");
        return [...merged, tail].filter((part) => part.length > 0).flatMap((part) => chunkMarkdown(part, this.limit));
    }
    async send(chunk) {
        const target = this.reserve();
        if (this.options.markdown)
            await this.bot.sendMarkdown(target, chunk);
        else
            await this.bot.sendText(target, chunk);
    }
    async sendText(chunk) {
        await this.bot.sendText(this.reserve(), chunk);
    }
    /** 每次发送都消耗一次被动回复额度，用完自动降级为主动发送。 */
    reserve() {
        if (!this.options.budget)
            return this.target;
        const reserved = this.options.budget.reserve(this.target);
        if (this.target.msgId && !reserved.msgId)
            this.options.onFallback?.();
        return reserved;
    }
}
