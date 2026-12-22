const DEFAULT_TIMEOUT_MS = Number(process.env.PI_QQ_APPROVAL_TIMEOUT_MS ?? 3600000);
const MAX_SNOOZE_SEC = 3600;
function prettyOption(option) {
    const raw = String(option ?? "").trim();
    const lower = raw.toLowerCase();
    if (lower === "yes")
        return { text: "允许本次", emoji: "✅" };
    if (lower.startsWith("yes, for this session"))
        return { text: "允许本次会话", emoji: "🟢" };
    if (lower.startsWith("yes"))
        return { text: raw, emoji: "✅" };
    if (lower === "no")
        return { text: "拒绝", emoji: "❌" };
    if (lower.startsWith("no, provide reason"))
        return { text: "拒绝并说明", emoji: "✏️" };
    if (lower.startsWith("edit pattern"))
        return { text: "修改规则", emoji: "✏️" };
    if (lower.startsWith("save"))
        return { text: "保存规则", emoji: "💾" };
    return { text: raw, emoji: "🔹" };
}
function makeButton(requestId, key, label, data, style = 1) {
    return {
        id: `approve-${requestId}-${key}`.slice(0, 40),
        render_data: { label: label.slice(0, 28), visited_label: label.slice(0, 28), style },
        action: { type: 1, permission: { type: 2 }, data: `qqappr:${requestId}:${data}` },
    };
}
function buildOptionKeyboard(requestId, optionRaws, allowSnooze) {
    const rows = [];
    const buttons = [];
    const perRow = optionRaws.length <= 2 ? Math.max(1, optionRaws.length) : 2;
    for (let i = 0; i < optionRaws.length; i++) {
        const { text, emoji } = prettyOption(optionRaws[i]);
        buttons.push(makeButton(requestId, `opt-${i}`, `${emoji} ${text}`, `opt:${i}`, i === optionRaws.length - 1 ? 0 : 1));
    }
    for (let i = 0; i < buttons.length; i += perRow)
        rows.push({ buttons: buttons.slice(i, i + perRow) });
    if (allowSnooze) {
        rows.push({ buttons: [makeButton(requestId, "snooze", "⏰ 稍后再问", "snooze", 0)] });
    }
    return { content: { rows } };
}
function buildDelayKeyboard(requestId) {
    return {
        content: {
            rows: [
                {
                    buttons: [
                        makeButton(requestId, "d60", "⏱️ 1 分钟后", "delay:60", 1),
                        makeButton(requestId, "d300", "⏱️ 5 分钟后", "delay:300", 1),
                    ],
                },
                {
                    buttons: [
                        makeButton(requestId, "d600", "⏱️ 10 分钟后", "delay:600", 1),
                        makeButton(requestId, "dcustom", "✏️ 自定义时间", "custom", 1),
                    ],
                },
                { buttons: [makeButton(requestId, "dback", "↩️ 返回审批", "resume", 0)] },
            ],
        },
    };
}
function parseDelay(text) {
    const raw = String(text ?? "").trim().toLowerCase();
    const m = /^(\d+(?:\.\d+)?)\s*(s|sec|秒|m|min|分钟|h|小时)?$/i.exec(raw);
    if (!m)
        return null;
    const n = Number(m[1]);
    const unit = (m[2] ?? "m").toLowerCase();
    let sec = unit === "s" || unit === "sec" || unit === "秒" ? n : unit === "h" || unit === "小时" ? n * 3600 : n * 60;
    if (!Number.isFinite(sec) || sec < 1)
        return null;
    if (sec > MAX_SNOOZE_SEC)
        sec = MAX_SNOOZE_SEC;
    return Math.round(sec);
}
function formatDelay(sec) {
    if (sec % 3600 === 0 && sec >= 3600)
        return `${sec / 3600} 小时`;
    if (sec % 60 === 0 && sec >= 60)
        return `${sec / 60} 分钟`;
    return `${sec} 秒`;
}
export class QQInteractionBroker {
    senders = new Map();
    /** peer key → pending request (also read by the gateway for membership bypass). */
    pending = new Map();
    pendingById = new Map();
    seq = 0;
    registerPeer(key, sendText, sendRich) {
        this.senders.set(key, { text: sendText, rich: sendRich });
    }
    async sendText(key, text) {
        const s = this.senders.get(key);
        if (!s?.text)
            return;
        try {
            await s.text(text);
        }
        catch {
            /* peer may have gone away */
        }
    }
    async sendRich(key, payload) {
        const s = this.senders.get(key);
        if (s?.rich) {
            try {
                await s.rich(payload);
                return;
            }
            catch {
                /* fall back to text */
            }
        }
        if (s?.text && payload.fallbackText) {
            try {
                await s.text(payload.fallbackText);
            }
            catch {
                /* ignore */
            }
        }
    }
    clearTimer(entry) {
        if (entry.timer) {
            clearTimeout(entry.timer);
            entry.timer = null;
        }
    }
    armTimeout(entry, ms, onFire) {
        this.clearTimer(entry);
        entry.timer = setTimeout(onFire, ms);
    }
    finish(key, value, ack) {
        const p = this.pending.get(key);
        if (!p)
            return;
        this.pending.delete(key);
        this.pendingById.delete(p.requestId);
        this.clearTimer(p);
        if (p.signal && p.abortHandler) {
            try {
                p.signal.removeEventListener("abort", p.abortHandler);
            }
            catch {
                /* ignore */
            }
        }
        p.resolve(value);
        if (ack)
            void this.sendText(key, ack);
    }
    /** Render the original permission prompt, optionally with a reminder banner. */
    renderPrompt(entry, reminder) {
        const lines = `${entry.title || ""}\n${entry.message || ""}`
            .split(/\r?\n/)
            .map((line) => line.trim())
            .filter(Boolean);
        const heading = lines.shift() || "操作审批";
        const details = lines.map((line) => {
            const m = /^([^:：]{1,24})\s*[:：]\s*(.+)$/.exec(line);
            if (m)
                return `- **${m[1].trim()}**: ${m[2].trim()}`;
            return `- ${line}`;
        });
        const mins = Math.round(DEFAULT_TIMEOUT_MS / 60000);
        const kindTitle = entry.kind === "confirm" ? "⚠️ 需要你的确认" : entry.kind === "select" ? "🛡️ 需要你选择操作" : "📝 需要你输入";
        let md = `## ${kindTitle}\n\n`;
        if (reminder)
            md += `> ⏰ ${reminder}\n\n`;
        md += `**${heading}**`;
        if (details.length)
            md += `\n\n${details.join("\n")}`;
        let fallback;
        let keyboard;
        if (entry.kind === "select") {
            const opts = entry.options;
            md += `\n\n### 可选操作\n\n` + opts.map((o) => `**${o.index + 1}.** ${o.emoji} ${o.label}`).join("\n\n");
            md += `\n\n> 点击下方按钮，或回复序号 / approve / deny（${mins} 分钟内有效）`;
            fallback =
                `【需要选择】\n${heading}\n${details.join("\n")}\n\n` +
                    opts.map((o) => `${o.index + 1}. ${o.raw}`).join("\n") +
                    `\n\n回复序号，/approve 或 /deny（${mins} 分钟内有效）`;
            keyboard = buildOptionKeyboard(entry.requestId, opts.map((o) => o.raw), true);
        }
        else if (entry.kind === "confirm") {
            md += `\n\n> 点击下方按钮，或回复 approve / deny（${mins} 分钟内有效）`;
            fallback = `【需要确认】\n${heading}\n${details.join("\n")}\n\n回复 /approve 同意，回复 /deny 拒绝（${mins} 分钟内有效）`;
            keyboard = buildOptionKeyboard(entry.requestId, ["Yes", "No"], true);
        }
        else {
            md += `\n\n> 直接回复内容，或回复 deny 取消（${mins} 分钟内有效）`;
            fallback = `【需要输入】\n${heading}\n${details.join("\n")}\n\n直接回复内容，/deny 取消（${mins} 分钟内有效）`;
        }
        return { markdown: md, keyboard, fallbackText: fallback };
    }
    sendPrompt(entry, reminder) {
        const payload = this.renderPrompt(entry, reminder);
        void this.sendRich(entry.key, payload);
        this.armTimeout(entry, DEFAULT_TIMEOUT_MS, () => {
            if (this.pending.get(entry.key)?.requestId === entry.requestId) {
                this.finish(entry.key, entry.kind === "confirm" ? false : undefined, "⏰ 审批超时，已自动拒绝。");
            }
        });
    }
    scheduleSnooze(entry, sec) {
        this.clearTimer(entry);
        entry.mode = "snoozed";
        const delayMs = sec * 1000;
        void this.sendText(entry.key, `⏰ 好的，将在 **${formatDelay(sec)}** 后再次询问。`);
        this.armTimeout(entry, delayMs, () => {
            if (this.pending.get(entry.key)?.requestId !== entry.requestId)
                return;
            entry.mode = "asking";
            this.sendPrompt(entry, `${formatDelay(sec)}已到，重新询问：`);
        });
    }
    /** Returns true when text was consumed as an approval answer. */
    handleReply(key, text) {
        const p = this.pending.get(key);
        if (!p)
            return false;
        const raw = String(text ?? "").trim();
        if (p.mode === "chooseDelay") {
            const sec = parseDelay(raw);
            if (sec !== null) {
                p.mode = "asking";
                this.scheduleSnooze(p, sec);
            }
            else {
                void this.sendText(key, "⚠️ 无法识别延迟时间，请输入例如 30s、5m、1h（最长 60 分钟），或回复 /deny 取消。");
                return true;
            }
            return true;
        }
        if (raw.startsWith("qqappr:")) {
            if (this.handleButton(key, raw))
                return true;
            void this.sendText(key, "⚠️ 该审批已失效或已处理。");
            return true;
        }
        const lower = raw.toLowerCase();
        const deny = ["/deny", "deny", "拒绝", "取消", "n", "no", "不允许"].includes(lower);
        const approve = ["/approve", "approve", "同意", "允许", "y", "yes", "ok", "可以"].includes(lower);
        if (deny) {
            const v = p.kind === "confirm" ? false : p.kind === "select" ? p.options.find((o) => /^no$/i.test(o.raw))?.value : undefined;
            this.finish(key, v ?? (p.kind === "confirm" ? false : undefined), "❌ 已拒绝本次操作。");
            return true;
        }
        if (p.kind === "confirm") {
            if (approve) {
                this.finish(key, true, "✅ 已同意本次操作。");
                return true;
            }
            return true;
        }
        if (p.kind === "select") {
            if (/^\d+$/.test(raw)) {
                const idx = Number(raw) - 1;
                if (idx >= 0 && idx < p.options.length) {
                    this.finish(key, p.options[idx].value, `✅ 已选择：${p.options[idx].label}`);
                    return true;
                }
            }
            const exact = p.options.find((o) => o.raw === raw) || p.options.find((o) => o.raw.toLowerCase() === lower);
            if (exact) {
                this.finish(key, exact.value, `✅ 已选择：${exact.label}`);
                return true;
            }
            if (approve) {
                const allow = p.options.find((o) => /^(yes|allow|approve|同意|允许)/i.test(o.raw.trim())) ?? p.options[0];
                if (allow) {
                    this.finish(key, allow.value, `✅ 已选择：${allow.label}`);
                    return true;
                }
            }
            return true;
        }
        // input
        if (raw.startsWith("/")) {
            if (deny)
                this.finish(key, undefined, "❌ 已拒绝本次操作。");
            return true;
        }
        this.finish(key, raw, "✅ 已收到输入。");
        return true;
    }
    /** Handle an inline keyboard click. Returns true when it matched a pending ask. */
    handleButton(key, buttonData) {
        const m = /^qqappr:([^:]+):(.+)$/.exec(String(buttonData ?? ""));
        if (!m)
            return false;
        const [, requestId, action] = m;
        const p = this.pendingById.get(requestId);
        if (!p || p.key !== key)
            return false;
        // legacy numeric format qqappr:<id>:<idx>
        if (/^\d+$/.test(action)) {
            const idx = Number(action);
            if (idx >= 0 && idx < p.options.length) {
                const opt = p.options[idx];
                const val = opt.value;
                const ack = p.kind === "confirm" ? (val ? "✅ 已同意本次操作。" : "❌ 已拒绝本次操作。") : `✅ 已选择：${opt.label}`;
                this.finish(key, val, ack);
                return true;
            }
            return false;
        }
        if (action.startsWith("opt:")) {
            const idx = Number(action.slice(4));
            if (!Number.isInteger(idx) || idx < 0 || idx >= p.options.length)
                return false;
            const opt = p.options[idx];
            const val = opt.value;
            const ack = p.kind === "confirm" ? (val ? "✅ 已同意本次操作。" : "❌ 已拒绝本次操作。") : `✅ 已选择：${opt.label}`;
            this.finish(key, val, ack);
            return true;
        }
        if (action === "snooze") {
            p.mode = "chooseDelay";
            this.clearTimer(p);
            // Give the user time to pick a delay without letting the ask time out.
            this.armTimeout(p, DEFAULT_TIMEOUT_MS, () => {
                if (this.pending.get(key)?.requestId === p.requestId) {
                    this.finish(key, p.kind === "confirm" ? false : undefined, "⏰ 审批超时，已自动拒绝。");
                }
            });
            const md = `## ⏰ 稍后再问\n\n请选择多久后重新询问这次审批：\n\n- **1** 分钟后\n- **5** 分钟后\n- **10** 分钟后\n- 自定义时间（如 30s / 5m / 1h）\n\n> 原审批仍保持挂起，稍后会自动重新推送。`;
            void this.sendRich(key, {
                markdown: md,
                keyboard: buildDelayKeyboard(requestId),
                fallbackText: "【稍后再问】请选择延迟：1 分钟 / 5 分钟 / 10 分钟 / 自定义（如 5m），或回复 /deny 取消。",
            });
            return true;
        }
        if (action.startsWith("delay:")) {
            const sec = Number(action.slice(6));
            if (!Number.isFinite(sec) || sec < 1)
                return false;
            p.mode = "asking";
            this.scheduleSnooze(p, Math.min(Math.round(sec), MAX_SNOOZE_SEC));
            return true;
        }
        if (action === "custom") {
            p.mode = "chooseDelay";
            void this.sendText(key, "✏️ 请输入延迟时间（例如 30s、5m、1h，最长 60 分钟），或回复 /deny 取消：");
            return true;
        }
        if (action === "resume") {
            p.mode = "asking";
            this.sendPrompt(p, "继续审批：");
            return true;
        }
        return false;
    }
    buildCardKeyboard(buttons) {
        const flat = (buttons ?? []).slice(0, 25);
        const rows = [];
        for (let i = 0; i < flat.length; i += 2) {
            const row = [];
            for (let j = i; j < Math.min(i + 2, flat.length); j++) {
                const b = flat[j];
                const emoji = b.emoji ? `${b.emoji} ` : "";
                const label = `${emoji}${b.label ?? ""}`.slice(0, 28);
                const data = b.command ? `qqcmd:${b.command}` : String(b.data ?? "");
                row.push({
                    id: `card-${Date.now().toString(36)}-${j}`.slice(0, 40),
                    render_data: { label, visited_label: label, style: b.style ?? 1 },
                    action: { type: 1, permission: { type: 2 }, data },
                });
            }
            rows.push({ buttons: row });
        }
        return { content: { rows } };
    }
    async sendCard(key, card) {
        const keyboard = card.keyboard ?? (card.buttons ? this.buildCardKeyboard(card.buttons) : undefined);
        await this.sendRich(key, {
            markdown: String(card.markdown ?? ""),
            keyboard,
            fallbackText: card.fallbackText || String(card.markdown ?? "").replace(/[*#`>]/g, ""),
        });
    }
    ask(key, kind, title, message, options = [], opts) {
        if (this.pending.has(key))
            this.finish(key, kind === "confirm" ? false : undefined);
        return new Promise((resolve) => {
            const requestId = `${Date.now().toString(36)}${++this.seq}`;
            const entry = {
                key,
                requestId,
                kind,
                title: title || "操作审批",
                message: message || "",
                resolve,
                options: [],
                timer: null,
                signal: opts?.signal,
                abortHandler: null,
                mode: "asking",
            };
            if (opts?.signal) {
                if (opts.signal.aborted) {
                    resolve(undefined);
                    return;
                }
                entry.abortHandler = () => this.finish(key, kind === "confirm" ? false : undefined);
                try {
                    opts.signal.addEventListener("abort", entry.abortHandler, { once: true });
                }
                catch {
                    /* ignore */
                }
            }
            if (kind === "select") {
                entry.options = (options ?? []).map((raw, i) => {
                    const pretty = prettyOption(raw);
                    return { raw: String(raw), value: raw, label: pretty.text, emoji: pretty.emoji, index: i };
                });
            }
            else if (kind === "confirm") {
                entry.options = [
                    { raw: "Yes", value: true, label: "允许", emoji: "✅", index: 0 },
                    { raw: "No", value: false, label: "拒绝", emoji: "❌", index: 1 },
                ];
            }
            this.pending.set(key, entry);
            this.pendingById.set(requestId, entry);
            this.sendPrompt(entry);
        });
    }
    createUiContext(key, log = () => { }) {
        const ask = (kind, title, message, options, opts) => this.ask(key, kind, title, message, options, opts);
        const context = {
            select: (title, options, opts) => ask("select", title, "", options, opts),
            confirm: (title, message, opts) => ask("confirm", title, message, [], opts),
            input: (title, placeholder, opts) => ask("input", title, placeholder ?? "", [], opts),
            notify: (message, type) => {
                try {
                    log(`[ui${type ? `:${type}` : ""}] ${message}`);
                }
                catch {
                    /* ignore */
                }
                if (type === "error" || type === "warning")
                    void this.sendText(key, `⚠️ ${message}`);
            },
            onTerminalInput: () => () => { },
            setStatus: () => { },
            setWorkingMessage: () => { },
            setWorkingVisible: () => { },
            setWorkingIndicator: () => { },
            setHiddenThinkingLabel: () => { },
            setWidget: () => { },
            setFooter: () => { },
            setHeader: () => { },
            setTitle: () => { },
            pasteToEditor: () => { },
            setEditorText: () => { },
            getEditorText: () => "",
            editor: async () => undefined,
            custom: async () => undefined,
            addAutocompleteProvider: () => { },
            setEditorComponent: () => { },
            getEditorComponent: () => undefined,
            getAllThemes: () => [],
            getTheme: () => undefined,
            setTheme: () => ({ success: false }),
            getToolsExpanded: () => false,
            setToolsExpanded: () => { },
        };
        // The headless QQ session only exercises select/confirm/input/notify; the rest are no-op stubs.
        return context;
    }
}
export const qqInteractions = new QQInteractionBroker();
export const qqApprovals = qqInteractions;
