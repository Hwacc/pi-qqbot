import { QQBot, contentSanitizer, errorHandler, mentionGate, messageFilter, quoteRef, rateLimiter, typingIndicator, } from "@tencent-connect/qqbot-nodejs";
import { createBinder } from "./binder.js";
import { chunkMarkdown } from "./chunker.js";
import { runCommand } from "./commands.js";
import { planEnqueue, receiptText } from "./enqueue.js";
import { ReplyBudget } from "./reply-budget.js";
import { extractStickers, loadStickers, stickerPrompt } from "./stickers.js";
import { describeSkippedAttachments, downloadImages, quotedAttachments, transcribeVoice } from "./media.js";
import { Members } from "./members.js";
import { resolvePeer } from "./peers.js";
import { createSink, TEXT_LIMIT } from "./sink.js";
import { peerKey } from "./types.js";
import { join } from "node:path";
import { mkdirSync, readdirSync, readFileSync, unlinkSync } from "node:fs";
import { unauthorizedText } from "./format.js";
import { MappingStore } from "./store.js";
import { qqInteractions } from "./qq-interactions.js";
export function startGateway({ config, router, log }) {
    // 环境变量里的是种子名单，之后增删人都走身份库，不必改 .env 重启
    const members = new Members(join(config.stateDir, "members.json"), undefined, log);
    members.seed(config.allow);
    // 管理员配置了却没进名单时也要能操作，否则配错一次就锁死
    const owners = config.owner.size > 0 ? config.owner : config.allow;
    for (const owner of owners)
        if (!members.isMember(owner))
            members.seed([owner]);
    log(`身份库：${members.list().length} 人，管理员 ${owners.size} 人`);
    const turns = new Map();
    /** 上一轮输入，供 `/retry` 重发。 */
    const lastTurns = new Map();
    /** 每会话人设补充。 */
    const personas = new MappingStore(join(config.stateDir, "persona.json"));
    const stickers = loadStickers(config.stickerDir);
    const stickerHint = stickerPrompt(stickers);
    const budget = new ReplyBudget(config.replyLimit, config.replyTtlMs);
    const bot = new QQBot({
        appId: config.appId,
        appSecret: config.appSecret,
        markdownSupport: config.markdown,
        logger: { info: log, warn: log, error: log, debug: config.debug ? log : () => { } },
    });
    bot.use(quoteRef());
    bot.use(errorHandler({ format: (error) => `处理失败：${error.message}` }));
    bot.use(messageFilter({ skipSelfEcho: true, dedup: { windowMs: 5000 } }));
    bot.use(contentSanitizer({ stripBotMention: true }));
    bot.use(mentionGate({
        requireMentionInGroup: config.requireMention,
        // 群聊里没人 @ 时按概率接一句；概率为 0 时等同于严格 @ 门控
        isImplicitMention: () => config.groupReplyChance > 0 && Math.random() < config.groupReplyChance,
        // 直发的图片/文件消息无 @ 会被门控丢弃；带附件时补一句操作提示，避免用户以为机器人坏了
        onSkip: (ctx, decision) => {
            if (decision.reason !== "no_mention" || (ctx.message.attachments?.length ?? 0) === 0)
                return;
            ctx.bot
                .sendText(ctx.replyTarget, "群聊发图片/文件请「引用」该消息再 @ 我；直发的附件消息不会触发。")
                .catch((error) => log(`附件提示发送失败：${error instanceof Error ? error.message : String(error)}`));
        },
    }));
    if (config.ratePerMinute > 0) {
        bot.use(rateLimiter({
            perSender: { max: config.ratePerMinute, windowMs: 60_000 },
            onLimit: async (ctx, tier) => {
                await ctx.bot.sendText(ctx.replyTarget, `发得太快了，稍后再试（${tier} 限流）`);
            },
        }));
    }
    // 生成期间的「正在输入」提示；群聊不发，避免刷屏
    if (config.typing)
        bot.use(typingIndicator({ predicate: (ctx) => ctx.message.kind === "c2c" }));
    bot.on("ready", () => log(`已连接 QQ 开放平台（AppID ${config.appId}）`));
    bot.on("resumed", () => log("连接已恢复"));
    bot.on("disconnected", (event) => log(`连接断开：${event.code}（将${event.willReconnect ? "自动重连" : "停止重连"}）`));
    bot.on("error", (error) => log(`网关错误：${error.message}`));
    bot.on("interaction", async (ctx, event) => {
        try {
            const rt = ctx.replyTarget;
            let key;
            if (rt?.scope === "c2c")
                key = `c2c:${rt.targetId}`;
            else if (rt?.scope === "group")
                key = `group:${rt.targetId}`;
            else if (event.user_openid)
                key = `c2c:${event.user_openid}`;
            else if (event.group_openid)
                key = `group:${event.group_openid}`;
            const actor = event.user_openid ?? event.group_member_openid ?? event.data?.resolved?.user_id;
            const allowed = actor ? members.isMember(actor) || owners.has(actor) : Boolean(key && qqInteractions.pending.has(key));
            if (event.type === 11 || event.type === 12) {
                try {
                    await bot.acknowledgeInteraction(event.id, allowed ? 0 : 4);
                }
                catch (error) {
                    log(`交互 ack 失败：${error instanceof Error ? error.message : String(error)}`);
                }
            }
            if (!key || !allowed)
                return;
            const data = event.data?.resolved?.button_data ?? event.data?.resolved?.button_id;
            log(`收到交互事件：type=${event.type ?? "?"} key=${key} actor=${actor ? "set" : "none"} allowed=${allowed} data=${data ? String(data).slice(0, 80) : "-"}`);
            if (!data)
                return;
            if (data.startsWith("qqappr:")) {
                const handled = qqInteractions.handleButton(key, data);
                if (!handled) {
                    log(`审批回调未匹配到待处理请求：${String(data).slice(0, 80)}`);
                    const target = ctx.replyTarget ?? (actor ? { scope: "c2c", targetId: actor } : undefined);
                    if (target?.targetId) {
                        await bot
                            .sendText(target, "⚠️ 该审批已失效或已处理，请重新触发。")
                            .catch((error) => log(`失效审批提示发送失败：${error instanceof Error ? error.message : String(error)}`));
                    }
                }
            }
            else if (data.startsWith("qqcmd:")) {
                const commandText = data.slice(6).trim();
                const target = ctx.replyTarget ?? { scope: "c2c", targetId: actor ?? "" };
                await runInteractionCommand(commandText, key, actor, target);
            }
            else {
                qqInteractions.handleButton(key, data);
            }
        }
        catch (error) {
            log(`处理交互事件失败：${error instanceof Error ? (error.stack ?? error.message) : String(error)}`);
        }
    });
    bot.on("message", async (ctx, message) => {
        try {
            await handleMessage(bot, message, ctx.state.quote);
        }
        catch (error) {
            log(`处理消息失败：${error instanceof Error ? (error.stack ?? error.message) : String(error)}`);
            await bot.sendText(message.replyTarget, `处理失败：${error instanceof Error ? error.message : String(error)}`);
        }
    });
    async function handleMessage(bot, message, quoteState) {
        const receivedAt = Date.now();
        const peer = resolvePeer(message);
        const text = message.content.trim();
        // 身份维度用发送者 openid；peer 只决定会话上下文归属
        const senderId = message.author.id;
        const isOwner = owners.has(senderId);
        if (!members.isMember(senderId) && !isOwner) {
            // 未入名单时先看是不是在认领配对码；认领成功即入名单
            const claim = members.claim(text, senderId);
            if (claim.kind === "joined") {
                await bot.sendText(message.replyTarget, "已加入名单，可以直接提问了");
                return;
            }
            if (claim.kind === "rotated") {
                await bot.sendText(message.replyTarget, "你之前被移除过，这个配对码已失效，请向管理员要新的码");
                return;
            }
            // 拿不到授权的人不应该能驱动本机的 shell 与文件编辑
            await bot.sendText(message.replyTarget, unauthorizedText(peer.scope === "group" ? "group" : "c2c", senderId, peer.peerId));
            return;
        }
        const key = peerKey(peer);
        qqInteractions.registerPeer(key, async (notice) => {
            for (const chunk of chunkMarkdown(notice, TEXT_LIMIT))
                await bot.sendText(message.replyTarget, chunk);
        }, async (payload) => {
            await bot.send({
                target: message.replyTarget,
                msgType: 2,
                markdown: { content: payload.markdown ?? "" },
                keyboard: payload.keyboard,
            });
        });
        if (qqInteractions.handleReply(key, text))
            return;
        const backend = await router.acquire(key);
        const reply = await runCommand(text, {
            backend,
            openid: senderId,
            peer,
            reset: async () => {
                dropTurn(key);
                return router.reset(key);
            },
            receivedAt,
            eventTime: Number.isNaN(Date.parse(message.timestamp)) ? undefined : Date.parse(message.timestamp),
            members,
            isOwner,
            lastTurn: () => lastTurns.get(key),
            sessions: () => router.listSessions(),
            resume: async (index) => {
                const list = await router.listSessions();
                const target = list[index - 1];
                if (!target)
                    return `没有第 ${index} 条历史会话`;
                dropTurn(key);
                await router.switchTo(key, target.path);
                return `已切换到会话 ${target.id.slice(0, 8)}`;
            },
            persona: (next) => {
                const current = personas.get(key) ?? config.persona ?? "";
                if (next === undefined)
                    return current ? `本会话人设：${current}` : "本会话没有单独的人设";
                if (next === "" || next === "clear") {
                    personas.delete(key);
                    return "已清除本会话人设";
                }
                personas.set(key, next);
                return `已设置本会话人设（${next.length} 字）`;
            },
        });
        if (reply !== undefined) {
            if (typeof reply !== "string") {
                await qqInteractions.sendCard(key, reply);
                return;
            }
            for (const chunk of chunkMarkdown(reply, TEXT_LIMIT))
                await bot.sendText(message.replyTarget, chunk);
            return;
        }
        const quote = isResolvedQuote(quoteState) ? quoteState : undefined;
        const attachments = [...(message.attachments ?? []), ...quotedAttachments(quote)];
        if (config.debug) {
            const summary = attachments.map((attachment) => `${attachment.content_type ?? "?"}/${attachment.size ?? "?"}`).join(",");
            log(`收到消息：scope=${peer.scope} 文本 ${text.length} 字，附件 ${attachments.length} 个（${summary}）`);
        }
        const skippedReasons = [];
        const images = await downloadImages(attachments, undefined, (_attachment, reason) => {
            if (config.debug)
                log(`图片跳过：${reason}`);
            skippedReasons.push(reason);
        });
        if (config.debug)
            log(`图片下载：保留 ${images.length}/${attachments.length} 个`);
        const voice = transcribeVoice(attachments);
        const skipped = describeSkippedAttachments(attachments);
        if (skipped)
            await bot.sendText(budget.reserve(message.replyTarget), skipped);
        if (skippedReasons.length > 0) {
            await bot.sendText(budget.reserve(message.replyTarget), `${skippedReasons.length} 张图片未能下载（${[...new Set(skippedReasons)].join("、")}），可引用图片消息再 @ 我重试。`);
        }
        const input = composeInput(text || voice || "", personas.get(key), stickerHint);
        // 附件可能全是图片以外的类型、语音没有转写、下载又失败，此时没有可处理的输入
        if (!input && images.length === 0)
            return;
        const turn = acquireTurn(bot, key, message.replyTarget, peer, backend);
        const plan = planEnqueue(backend.isRunning, config.mode, backend.queueLength);
        const receipt = receiptText(peer.scope === "group", plan.notice);
        if (receipt)
            await turn.sink.notice(receipt);
        lastTurns.set(key, { text: input, tools: turn.binder.toolCalls });
        await backend.send(input, images, plan.mode);
    }
    function isResolvedQuote(value) {
        return typeof value === "object" && value !== null && "refKey" in value && "text" in value && "source" in value;
    }
    /** 时间、人设、表情清单按轮拼在用户输入前，命令不经过这里。 */
    function composeInput(text, persona, stickerHint) {
        const parts = [];
        if (config.injectTimestamp)
            parts.push(`[时间 ${new Date().toLocaleString("zh-CN")}]`);
        const personaText = persona ?? config.persona;
        if (personaText)
            parts.push(`[人设] ${personaText}`);
        if (stickerHint)
            parts.push(`[表情] ${stickerHint}`);
        if (text)
            parts.push(text);
        return parts.join("\n");
    }
    /** 会话重建/切换会 dispose 旧 backend，等不到 settled 事件，必须手动摘掉旧 turn。 */
    function dropTurn(key) {
        const turn = turns.get(key);
        if (!turn)
            return;
        turn.unsubscribe();
        turns.delete(key);
    }
    /** 复用该 peer 的 turn；订阅跟 backend 一直保持，直到会话被重置/切换/回收。 */
    function acquireTurn(bot, key, target, peer, backend) {
        const existing = turns.get(key);
        if (existing) {
            // 正常情况下 turn 绑定的就是当前 backend；backend 被换掉时重建，避免事件落在死 backend 上
            if (existing.backend === backend) {
                existing.sink.setTarget(target);
                return existing;
            }
            existing.unsubscribe();
            turns.delete(key);
        }
        const sink = createSink(bot, target, {
            streaming: config.streaming && peer.scope === "c2c",
            markdown: config.markdown,
            paragraph: config.chunkMode === "paragraph",
            paragraphLimit: config.paragraphLimit,
            budget,
            onFallback: () => log(`被动回复额度用尽，改主动发送：${peer.scope} ${peer.peerId}`),
            stickers,
        });
        const binder = createBinder(sink, {
            toolDisplay: config.toolDisplay,
            stickers,
            stickerMax: config.stickerMax,
            noReplyToken: config.noReplyToken,
        });
        let toolCalls = 0;
        // settled 后不退订：看门狗中止或排队消息可能让同一 backend 继续跑下一轮，
        // 提前摘掉 turn 会让那一轮的回复发不出去。binder 自己在 settled 时清空本轮状态。
        const unsubscribe = backend.subscribe((event) => {
            if (event.type === "tool_end")
                toolCalls += 1;
            void binder
                .onEvent(event)
                .catch((error) => log(`渲染事件失败：${error instanceof Error ? error.message : String(error)}`))
                .finally(() => {
                if (event.type !== "settled")
                    return;
                lastTurns.set(key, { text: lastTurns.get(key)?.text ?? "", tools: toolCalls });
                toolCalls = 0;
            });
        });
        const turn = { sink, binder, unsubscribe, backend };
        turns.set(key, turn);
        return turn;
    }
    // local patch: proactive trigger directory. Drop a JSON file
    // { "text": "...", "peer": "c2c:<openid>" } into stateDir/proactive/
    // to start an agent turn without an inbound QQ message.
    const proactiveDir = join(config.stateDir, "proactive");
    mkdirSync(proactiveDir, { recursive: true });
    const proactiveTimer = setInterval(async () => {
        let names;
        try {
            names = readdirSync(proactiveDir)
                .filter((n) => n.endsWith(".json"))
                .sort();
        }
        catch {
            return;
        }
        for (const name of names) {
            const file = join(proactiveDir, name);
            try {
                const raw = readFileSync(file, "utf8");
                unlinkSync(file);
                const payload = JSON.parse(raw);
                const text = String(payload.text ?? "").trim();
                if (!text)
                    continue;
                let scope = "c2c";
                let peerId = typeof payload.peer === "string" ? payload.peer : undefined;
                if (peerId && peerId.includes(":")) {
                    const idx = peerId.indexOf(":");
                    scope = peerId.slice(0, idx);
                    peerId = peerId.slice(idx + 1);
                }
                const fallbackPeer = [...config.allow][0];
                if (!peerId)
                    peerId = fallbackPeer;
                if (!peerId)
                    continue;
                const authorId = typeof payload.author === "string" ? payload.author : fallbackPeer;
                if (!authorId)
                    continue;
                const message = {
                    kind: scope === "group" ? "group" : "c2c",
                    content: text,
                    author: { id: authorId },
                    replyTarget: { scope: scope === "group" ? "group" : "c2c", targetId: peerId },
                    attachments: [],
                    timestamp: new Date().toISOString(),
                    ...(scope === "group" ? { groupOpenid: peerId } : {}),
                };
                log(`收到主动触发：${name}`);
                await handleMessage(bot, message, undefined);
            }
            catch (error) {
                log(`主动触发失败：${error instanceof Error ? (error.stack ?? error.message) : String(error)}`);
            }
        }
    }, 1000);
    async function runInteractionCommand(commandText, key, actor, target) {
        try {
            const scope = target.scope === "group" ? "group" : "c2c";
            const peerId = target.targetId;
            const peer = { scope, peerId };
            if (commandText === "/new" || commandText === "/reset") {
                dropTurn(key);
                await router.reset(key);
                await bot.sendText(target, "🆕 已开始新会话，上下文已清空");
                return;
            }
            const backend = await router.acquire(key);
            const reply = await runCommand(commandText, {
                backend,
                openid: actor ?? "",
                peer,
                reset: async () => {
                    dropTurn(key);
                    return router.reset(key);
                },
                receivedAt: Date.now(),
                eventTime: undefined,
                members,
                isOwner: actor ? owners.has(actor) : false,
                lastTurn: () => lastTurns.get(key),
                sessions: () => router.listSessions(),
                resume: async (index) => {
                    const list = await router.listSessions();
                    const selected = list[index - 1];
                    if (!selected)
                        return `没有第 ${index} 条历史会话`;
                    dropTurn(key);
                    await router.switchTo(key, selected.path);
                    return `已切换到会话 ${selected.id.slice(0, 8)}`;
                },
                persona: (next) => {
                    const current = personas.get(key) ?? config.persona ?? "";
                    if (next === undefined)
                        return current ? `本会话人设：${current}` : "本会话没有单独的人设";
                    if (next === "" || next === "clear") {
                        personas.delete(key);
                        return "已清除本会话人设";
                    }
                    personas.set(key, next);
                    return `已设置本会话人设（${next.length} 字）`;
                },
            });
            if (reply === undefined)
                return;
            if (typeof reply !== "string") {
                await qqInteractions.sendCard(key, reply);
                return;
            }
            for (const chunk of chunkMarkdown(reply, TEXT_LIMIT))
                await bot.sendText(target, chunk);
        }
        catch (error) {
            log(`处理交互命令失败：${error instanceof Error ? (error.stack ?? error.message) : String(error)}`);
            try {
                await bot.sendText(target, `处理失败：${error instanceof Error ? error.message : String(error)}`);
            }
            catch {
                /* ignore */
            }
        }
    }
    return {
        start: (signal) => bot.start(signal),
        dropTurn,
        stop: () => {
            clearInterval(proactiveTimer);
            for (const turn of turns.values())
                turn.unsubscribe();
            turns.clear();
            bot.stop();
        },
    };
}
