import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

interface NotifyContext {
	ui: { notify(message: string, type?: "info" | "warning" | "error"): void };
}

interface ToolEntry {
	toolCallId: string;
	name: string;
	detail: string;
}

const MAX_DETAIL = 48;
const MAX_ENTRIES = 4;

function clip(text: string | undefined): string {
	if (!text) return "";
	const oneLine = text.replace(/\s+/g, " ").trim();
	if (!oneLine) return "";
	return oneLine.length > MAX_DETAIL ? `${oneLine.slice(0, MAX_DETAIL)}…` : oneLine;
}

function summarizeTool(name: string, args: unknown): string {
	if (!args || typeof args !== "object") return "";
	const a = args as Record<string, unknown>;
	const text = (key: string): string | undefined => (typeof a[key] === "string" ? (a[key] as string) : undefined);
	if (name === "powershell" || name === "bash") return clip(text("command"));
	if (name === "grep" || name === "find") {
		const pattern = clip(text("pattern") ?? text("query"));
		const path = clip(text("path"));
		return [pattern && `“${pattern}”`, path].filter(Boolean).join(" ");
	}
	const path = clip(text("path") ?? text("file_path") ?? text("file"));
	if (name === "edit") {
		const count = Array.isArray(a.edits) ? a.edits.length : 0;
		return count > 1 && path ? `${path}（${count} 处）` : path;
	}
	if (path) return path;
	if (name === "subagent") {
		const agent = clip(text("agent"));
		const task = clip(text("task"));
		return [agent, task].filter(Boolean).join(" · ");
	}
	for (const key of ["query", "url", "task", "prompt", "title"]) {
		const value = clip(text(key));
		if (value) return value;
	}
	return "";
}

export default function progressNotice(pi: ExtensionAPI): void {
	const heartbeatSec = Number(process.env.PI_QQBOT_PROGRESS_HEARTBEAT_SEC ?? "60");
	const heartbeatMs = Number.isFinite(heartbeatSec) && heartbeatSec > 0 ? heartbeatSec * 1000 : 0;
	let ctxRef: NotifyContext | undefined;
	let running = false;
	let startedAt = 0;
	let lastActivityAt = 0;
	let turnNo = 0;
	let turnStartedAt = 0;
	let toolCount = 0;
	let turnCount = 0;
	let lastAction = "";
	let turnEntries: ToolEntry[] = [];
	let heartbeatSent = false;
	const pendingArgs = new Map<string, unknown>();
	let timer: ReturnType<typeof setInterval> | undefined;

	const notify = (text: string): void => {
		ctxRef?.ui.notify(text, "info");
	};

	const stop = (): void => {
		running = false;
		ctxRef = undefined;
		pendingArgs.clear();
		if (timer !== undefined) {
			clearInterval(timer);
			timer = undefined;
		}
	};

	const startHeartbeat = (): void => {
		if (timer !== undefined || heartbeatMs <= 0) return;
		timer = setInterval(() => {
			if (!running) return;
			if (Date.now() - lastActivityAt < heartbeatMs) return;
			const minutes = Math.max(1, Math.floor((Date.now() - startedAt) / 60000));
			const recent = lastAction ? `，最近：${lastAction}` : "";
			notify(`⏳ 仍在处理：已运行 ${minutes} 分钟，工具调用 ${toolCount} 次${recent}`);
			heartbeatSent = true;
			lastActivityAt = Date.now();
		}, Math.min(5000, heartbeatMs));
		timer.unref?.();
	};

	pi.on("agent_start", async (_event, ctx) => {
		ctxRef = ctx as NotifyContext;
		running = true;
		startedAt = Date.now();
		lastActivityAt = startedAt;
		turnNo = 0;
		toolCount = 0;
		turnCount = 0;
		lastAction = "";
		turnEntries = [];
		pendingArgs.clear();
		heartbeatSent = false;
		startHeartbeat();
	});

	pi.on("turn_start", async (event, ctx) => {
		ctxRef = ctx as NotifyContext;
		turnNo = event.turnIndex + 1;
		turnStartedAt = Date.now();
		turnEntries = [];
	});

	pi.on("tool_execution_start", async (event, ctx) => {
		ctxRef = ctx as NotifyContext;
		pendingArgs.set(event.toolCallId, event.args);
	});

	pi.on("tool_execution_end", async (event, ctx) => {
		ctxRef = ctx as NotifyContext;
		const args = pendingArgs.get(event.toolCallId);
		pendingArgs.delete(event.toolCallId);
		const detail = summarizeTool(event.toolName, args);
		toolCount += 1;
		lastAction = detail ? `${event.toolName} · ${detail}` : event.toolName;
		turnEntries.push({ toolCallId: event.toolCallId, name: event.toolName, detail });
		lastActivityAt = Date.now();
	});

	pi.on("turn_end", async (_event, ctx) => {
		ctxRef = ctx as NotifyContext;
		lastActivityAt = Date.now();
		turnCount += 1;
		if (turnEntries.length === 0) return;
		const shown = turnEntries.slice(0, MAX_ENTRIES).map(({ name, detail }) => (detail ? `${name} · ${detail}` : name));
		const rest = turnEntries.length - shown.length;
		const breakdown = shown.join("；") + (rest > 0 ? `；… 另 ${rest} 次` : "");
		const seconds = Math.max(0, Math.round((Date.now() - turnStartedAt) / 100) / 10).toFixed(1);
		notify(`✅ 第 ${turnNo} 轮完成：${breakdown}（${seconds}s）`);
		turnEntries = [];
	});

	pi.on("agent_settled", async () => {
		if (running && !heartbeatSent && toolCount > 0) {
			const seconds = Math.max(0, Math.round((Date.now() - startedAt) / 100) / 10).toFixed(1);
			notify(`✅ 任务结束：共 ${turnCount} 轮，工具调用 ${toolCount} 次（${seconds}s）`);
		}
		stop();
	});

	pi.on("session_shutdown", async () => {
		stop();
	});
}
