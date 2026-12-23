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

	it("每个用过工具的回合结束后发一条带动作摘要的简报", async () => {
		const { handlers, notices, ctx } = setup();
		await handlers.get("agent_start")?.({}, ctx);
		await handlers.get("turn_start")?.({ turnIndex: 0, timestamp: Date.now() }, ctx);
		await handlers.get("tool_execution_start")?.(
			{ toolCallId: "t1", toolName: "powershell", args: { command: "Get-ChildItem src\nSelect-Object Name" } },
			ctx,
		);
		await handlers.get("tool_execution_end")?.({ toolCallId: "t1", toolName: "powershell" }, ctx);
		await handlers.get("tool_execution_start")?.(
			{ toolCallId: "t2", toolName: "edit", args: { path: "src/config.ts", edits: [{}, {}] } },
			ctx,
		);
		await handlers.get("tool_execution_end")?.({ toolCallId: "t2", toolName: "edit" }, ctx);
		await handlers.get("tool_execution_start")?.(
			{ toolCallId: "t3", toolName: "grep", args: { pattern: "extensions", path: "src" } },
			ctx,
		);
		await handlers.get("tool_execution_end")?.({ toolCallId: "t3", toolName: "grep" }, ctx);
		await handlers.get("turn_end")?.({}, ctx);

		expect(notices).toHaveLength(1);
		expect(notices[0]).toMatch(/^✅ 第 1 轮完成：powershell · Get-ChildItem src Select-Object Name；edit · src\/config\.ts（2 处）/);
		expect(notices[0]).toContain("grep · “extensions” src");

		await handlers.get("turn_start")?.({ turnIndex: 1, timestamp: Date.now() }, ctx);
		await handlers.get("turn_end")?.({}, ctx);
		expect(notices).toHaveLength(1);

		await handlers.get("agent_settled")?.({}, ctx);
		expect(notices).toHaveLength(2);
		expect(notices[1]).toMatch(/^✅ 任务结束：共 2 轮，工具调用 3 次（/);

		await handlers.get("turn_start")?.({ turnIndex: 2, timestamp: Date.now() }, ctx);
		await handlers.get("turn_end")?.({}, ctx);
		expect(notices).toHaveLength(2);
	});

	it("短任务没发过心跳时，结束时补一条任务结束简报", async () => {
		vi.useFakeTimers();
		process.env.PI_QQBOT_PROGRESS_HEARTBEAT_SEC = "120";
		const { handlers, notices, ctx } = setup();
		await handlers.get("agent_start")?.({}, ctx);
		await handlers.get("turn_start")?.({ turnIndex: 0, timestamp: Date.now() }, ctx);
		await handlers.get("tool_execution_start")?.(
			{ toolCallId: "t1", toolName: "powershell", args: { command: "Start-Sleep -Seconds 90" } },
			ctx,
		);
		await handlers.get("tool_execution_end")?.({ toolCallId: "t1", toolName: "powershell" }, ctx);
		await vi.advanceTimersByTimeAsync(90_000);
		expect(notices).toHaveLength(0);
		await handlers.get("turn_end")?.({}, ctx);
		await handlers.get("turn_start")?.({ turnIndex: 1, timestamp: Date.now() }, ctx);
		await handlers.get("turn_end")?.({}, ctx);
		await handlers.get("agent_settled")?.({}, ctx);
		expect(notices).toHaveLength(2);
		expect(notices[0]).toMatch(/^✅ 第 1 轮完成：powershell · Start-Sleep -Seconds 90（90\.0s）$/);
		expect(notices[1]).toBe("✅ 任务结束：共 2 轮，工具调用 1 次（90.0s）");
	});

	it("运行中静默超过心跳间隔才发一条仍在处理", async () => {
		vi.useFakeTimers();
		process.env.PI_QQBOT_PROGRESS_HEARTBEAT_SEC = "60";
		const { handlers, notices, ctx } = setup();
		await handlers.get("agent_start")?.({}, ctx);
		await handlers.get("tool_execution_start")?.(
			{ toolCallId: "t1", toolName: "powershell", args: { command: "npm run typecheck" } },
			ctx,
		);
		await handlers.get("tool_execution_end")?.({ toolCallId: "t1", toolName: "powershell" }, ctx);
		await vi.advanceTimersByTimeAsync(55_000);
		expect(notices).toHaveLength(0);
		await vi.advanceTimersByTimeAsync(10_000);
		expect(notices).toHaveLength(1);
		expect(notices[0]).toBe("⏳ 仍在处理：已运行 1 分钟，工具调用 1 次，最近：powershell · npm run typecheck");
		await vi.advanceTimersByTimeAsync(60_000);
		expect(notices).toHaveLength(2);
		await handlers.get("agent_settled")?.({}, ctx);
		await vi.advanceTimersByTimeAsync(120_000);
		expect(notices).toHaveLength(2);
	});
});
