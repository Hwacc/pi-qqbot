import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

interface NotifyContext {
	ui: { notify(message: string, type?: "info" | "warning" | "error"): void };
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
	let lastTool = "";
	let turnTools: string[] = [];
	let timer: ReturnType<typeof setInterval> | undefined;

	const notify = (text: string): void => {
		ctxRef?.ui.notify(text, "info");
	};

	const stop = (): void => {
		running = false;
		ctxRef = undefined;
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
			const recent = lastTool ? `，最近：${lastTool}` : "";
			notify(`⏳ 仍在处理：已运行 ${minutes} 分钟，工具调用 ${toolCount} 次${recent}`);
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
		lastTool = "";
		turnTools = [];
		startHeartbeat();
	});

	pi.on("turn_start", async (event, ctx) => {
		ctxRef = ctx as NotifyContext;
		turnNo = event.turnIndex;
		turnStartedAt = Date.now();
		turnTools = [];
	});

	pi.on("tool_execution_end", async (event, ctx) => {
		ctxRef = ctx as NotifyContext;
		toolCount += 1;
		lastTool = event.toolName;
		turnTools.push(event.toolName);
		lastActivityAt = Date.now();
	});

	pi.on("turn_end", async (_event, ctx) => {
		ctxRef = ctx as NotifyContext;
		lastActivityAt = Date.now();
		if (turnTools.length === 0) return;
		const counts = new Map<string, number>();
		for (const name of turnTools) counts.set(name, (counts.get(name) ?? 0) + 1);
		const breakdown = [...counts.entries()]
			.sort((left, right) => right[1] - left[1])
			.map(([name, count]) => (count > 1 ? `${name} ×${count}` : name))
			.join("、");
		const seconds = Math.max(0, Math.round((Date.now() - turnStartedAt) / 100) / 10).toFixed(1);
		notify(`✅ 第 ${turnNo} 轮完成：${breakdown}（${seconds}s）`);
		turnTools = [];
	});

	pi.on("agent_settled", async () => {
		stop();
	});

	pi.on("session_shutdown", async () => {
		stop();
	});
}
