import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

interface NotifyContext {
	ui: { notify(message: string, type?: "info" | "warning" | "error"): void; qqPeerScope?: string };
}

const START_NOTICE_DELAY_MS = 3000;

interface ToolEntry {
	name: string;
	detail: string;
}

const MAX_DETAIL = 48;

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

function formatTool(name: string, detail: string): string {
	return detail ? `${name} · ${detail}` : name;
}

function formatDuration(ms: number): string {
	const totalSeconds = Math.max(0, Math.round(ms / 1000));
	if (totalSeconds < 60) return `${totalSeconds} 秒`;
	const minutes = Math.floor(totalSeconds / 60);
	const seconds = totalSeconds % 60;
	return seconds === 0 ? `${minutes} 分钟` : `${minutes} 分 ${seconds} 秒`;
}

export default function progressNotice(pi: ExtensionAPI): void {
	const heartbeatSec = Number(process.env.PI_QQBOT_PROGRESS_HEARTBEAT_SEC ?? "60");
	const heartbeatMs = Number.isFinite(heartbeatSec) && heartbeatSec > 0 ? heartbeatSec * 1000 : 0;
	let ctxRef: NotifyContext | undefined;
	let running = false;
	let startedAt = 0;
	let lastReportAt = 0;
	let turnCount = 0;
	let toolCount = 0;
	let lastAction = "";
	let windowEntries: ToolEntry[] = [];
	const activeTools = new Map<string, string>();
	const pendingArgs = new Map<string, unknown>();
	let startTimer: ReturnType<typeof setTimeout> | undefined;
	let timer: ReturnType<typeof setInterval> | undefined;

	const notify = (text: string): void => {
		ctxRef?.ui.notify(text, "info");
	};

	const stop = (): void => {
		running = false;
		ctxRef = undefined;
		activeTools.clear();
		pendingArgs.clear();
		if (startTimer !== undefined) {
			clearTimeout(startTimer);
			startTimer = undefined;
		}
		if (timer !== undefined) {
			clearInterval(timer);
			timer = undefined;
		}
	};

	const report = (): void => {
		const elapsed = formatDuration(Date.now() - startedAt);
		const totals = `${turnCount} 轮 / ${toolCount} 次工具`;
		let body: string;
		if (windowEntries.length > 0) {
			const recent = windowEntries.slice(-2).map(({ name, detail }) => formatTool(name, detail)).join("；");
			body = `⏳ 已运行 ${elapsed} · ${totals}\n最近：${recent}`;
			windowEntries = [];
		} else {
			const active = [...activeTools.values()].pop();
			const tail = active ? `正在执行：${active}` : lastAction ? `最近：${lastAction}` : "";
			body = `⏳ 仍在处理：已运行 ${elapsed} · ${totals}` + (tail ? `\n${tail}` : "");
		}
		notify(body);
		lastReportAt = Date.now();
	};

	const startHeartbeat = (): void => {
		if (timer !== undefined || heartbeatMs <= 0) return;
		timer = setInterval(() => {
			if (!running) return;
			if (Date.now() - lastReportAt < heartbeatMs) return;
			report();
		}, Math.min(5000, heartbeatMs));
		timer.unref?.();
	};

	pi.on("agent_start", async (_event, ctx) => {
		ctxRef = ctx as NotifyContext;
		running = true;
		startedAt = Date.now();
		lastReportAt = startedAt;
		turnCount = 0;
		toolCount = 0;
		lastAction = "";
		windowEntries = [];
		activeTools.clear();
		pendingArgs.clear();
		if (startTimer !== undefined) {
			clearTimeout(startTimer);
			startTimer = undefined;
		}
		if (heartbeatMs > 0 && ctxRef.ui.qqPeerScope !== "group") {
			startTimer = setTimeout(() => {
				startTimer = undefined;
				if (running) notify("⏳ 已开始处理");
			}, START_NOTICE_DELAY_MS);
			startTimer.unref?.();
		}
		startHeartbeat();
	});

	pi.on("turn_start", async (_event, ctx) => {
		ctxRef = ctx as NotifyContext;
	});

	pi.on("turn_end", async (_event, ctx) => {
		ctxRef = ctx as NotifyContext;
		turnCount += 1;
	});

	pi.on("tool_execution_start", async (event, ctx) => {
		ctxRef = ctx as NotifyContext;
		pendingArgs.set(event.toolCallId, event.args);
		activeTools.set(event.toolCallId, formatTool(event.toolName, summarizeTool(event.toolName, event.args)));
	});

	pi.on("tool_execution_end", async (event, ctx) => {
		ctxRef = ctx as NotifyContext;
		const args = pendingArgs.get(event.toolCallId);
		pendingArgs.delete(event.toolCallId);
		activeTools.delete(event.toolCallId);
		const detail = summarizeTool(event.toolName, args);
		toolCount += 1;
		lastAction = formatTool(event.toolName, detail);
		windowEntries.push({ name: event.toolName, detail });
	});

	pi.on("agent_settled", async () => {
		stop();
	});

	pi.on("session_shutdown", async () => {
		stop();
	});
}
