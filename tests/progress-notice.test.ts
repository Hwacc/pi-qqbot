import { afterEach, describe, expect, it, vi } from "vitest";
import progressNotice from "../extensions/progress-notice.ts";

type Handler = (event: unknown, ctx: unknown) => Promise<unknown> | unknown;

function setup() {
	const handlers = new Map<string, Handler>();
	const notices: string[] = [];
	const pi = {
		on(name: string, handler: Handler) {
			handlers.set(name, handler);
		},
	};
	const ctx = {
		ui: {
			notify(message: string) {
				notices.push(message);
			},
		},
	};
	progressNotice(pi as never);
	return { handlers, notices, ctx };
}

describe("progress-notice extension", () => {
	afterEach(() => {
		vi.useRealTimers();
		delete process.env.PI_QQBOT_PROGRESS_HEARTBEAT_SEC;
	});

	it("每个用过工具的回合结束后发一条简报", async () => {
		const { handlers, notices, ctx } = setup();
		await handlers.get("agent_start")?.({}, ctx);
		await handlers.get("turn_start")?.({ turnIndex: 1, timestamp: Date.now() }, ctx);
		await handlers.get("tool_execution_end")?.({ toolName: "powershell" }, ctx);
		await handlers.get("tool_execution_end")?.({ toolName: "read" }, ctx);
		await handlers.get("tool_execution_end")?.({ toolName: "read" }, ctx);
		await handlers.get("turn_end")?.({}, ctx);
		expect(notices).toHaveLength(1);
		expect(notices[0]).toMatch(/^✅ 第 1 轮完成：.*read ×2.*powershell/);
		await handlers.get("agent_settled")?.({}, ctx);

		await handlers.get("turn_start")?.({ turnIndex: 2, timestamp: Date.now() }, ctx);
		await handlers.get("turn_end")?.({}, ctx);
		expect(notices).toHaveLength(1);
	});

	it("运行中静默超过心跳间隔才发一条仍在处理", async () => {
		vi.useFakeTimers();
		process.env.PI_QQBOT_PROGRESS_HEARTBEAT_SEC = "60";
		const { handlers, notices, ctx } = setup();
		await handlers.get("agent_start")?.({}, ctx);
		await vi.advanceTimersByTimeAsync(55_000);
		expect(notices).toHaveLength(0);
		await vi.advanceTimersByTimeAsync(10_000);
		expect(notices).toHaveLength(1);
		expect(notices[0]).toMatch(/^⏳ 仍在处理：已运行 1 分钟，工具调用 0 次/);
		await vi.advanceTimersByTimeAsync(60_000);
		expect(notices).toHaveLength(2);
		await handlers.get("agent_settled")?.({}, ctx);
		await vi.advanceTimersByTimeAsync(120_000);
		expect(notices).toHaveLength(2);
	});
});
