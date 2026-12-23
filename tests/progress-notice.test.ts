import { afterEach, describe, expect, it, vi } from "vitest";
import progressNotice from "../extensions/progress-notice.ts";

type Handler = (event: unknown, ctx: unknown) => Promise<unknown> | unknown;

function setup(scope?: string) {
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
			qqPeerScope: scope,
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

	it("不逐轮发消息；延迟 3 秒发开始提示，每个间隔最多一条聚合摘要", async () => {
		vi.useFakeTimers();
		process.env.PI_QQBOT_PROGRESS_HEARTBEAT_SEC = "120";
		const { handlers, notices, ctx } = setup();
		await handlers.get("agent_start")?.({}, ctx);
		await handlers.get("turn_start")?.({ turnIndex: 0 }, ctx);
		await handlers.get("tool_execution_start")?.(
			{ toolCallId: "t1", toolName: "powershell", args: { command: "Get-ChildItem src\nSelect-Object Name" } },
			ctx,
		);
		await handlers.get("tool_execution_end")?.({ toolCallId: "t1", toolName: "powershell" }, ctx);
		await handlers.get("turn_end")?.({}, ctx);
		await handlers.get("turn_start")?.({ turnIndex: 1 }, ctx);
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

		expect(notices).toHaveLength(0);
		await vi.advanceTimersByTimeAsync(3000);
		expect(notices).toHaveLength(1);
		expect(notices[0]).toBe("⏳ 已开始处理");
		await vi.advanceTimersByTimeAsync(114_000);
		expect(notices).toHaveLength(1);
		await vi.advanceTimersByTimeAsync(3000);
		expect(notices).toHaveLength(2);
		expect(notices[1]).toBe(
			"⏳ 已运行 2 分钟 · 2 轮 / 3 次工具\n最近：edit · src/config.ts（2 处）；grep · “extensions” src",
		);

		await vi.advanceTimersByTimeAsync(120_000);
		expect(notices).toHaveLength(3);
		await handlers.get("agent_settled")?.({}, ctx);
		await vi.advanceTimersByTimeAsync(240_000);
		expect(notices).toHaveLength(3);
	});

	it("3 秒内结束的任务不发开始提示", async () => {
		vi.useFakeTimers();
		process.env.PI_QQBOT_PROGRESS_HEARTBEAT_SEC = "120";
		const { handlers, notices, ctx } = setup();
		await handlers.get("agent_start")?.({}, ctx);
		await handlers.get("turn_start")?.({ turnIndex: 0 }, ctx);
		await handlers.get("tool_execution_end")?.({ toolCallId: "t1", toolName: "read" }, ctx);
		await handlers.get("turn_end")?.({}, ctx);
		await vi.advanceTimersByTimeAsync(1000);
		await handlers.get("agent_settled")?.({}, ctx);
		await vi.advanceTimersByTimeAsync(10_000);
		expect(notices).toHaveLength(0);
	});

	it("群聊不发开始提示，但仍发聚合进度", async () => {
		vi.useFakeTimers();
		process.env.PI_QQBOT_PROGRESS_HEARTBEAT_SEC = "120";
		const { handlers, notices, ctx } = setup("group");
		await handlers.get("agent_start")?.({}, ctx);
		await vi.advanceTimersByTimeAsync(3000);
		expect(notices).toHaveLength(0);
		await handlers.get("turn_start")?.({ turnIndex: 0 }, ctx);
		await handlers.get("tool_execution_end")?.({ toolCallId: "t1", toolName: "read" }, ctx);
		await handlers.get("turn_end")?.({}, ctx);
		await vi.advanceTimersByTimeAsync(117_000);
		expect(notices).toHaveLength(1);
		expect(notices[0]).toMatch(/^⏳ 已运行 2 分钟 · 1 轮 \/ 1 次工具/);
		await handlers.get("agent_settled")?.({}, ctx);
	});

	it("窗口内没有完成的工具时发心跳并显示正在执行的工具", async () => {
		vi.useFakeTimers();
		process.env.PI_QQBOT_PROGRESS_HEARTBEAT_SEC = "120";
		const { handlers, notices, ctx } = setup();
		await handlers.get("agent_start")?.({}, ctx);
		await handlers.get("tool_execution_start")?.(
			{ toolCallId: "t1", toolName: "powershell", args: { command: "Start-Sleep -Seconds 300" } },
			ctx,
		);
		await vi.advanceTimersByTimeAsync(3000);
		expect(notices).toHaveLength(1);
		await vi.advanceTimersByTimeAsync(122_000);
		expect(notices).toHaveLength(2);
		expect(notices[1]).toBe(
			"⏳ 仍在处理：已运行 2 分钟 · 0 轮 / 0 次工具\n正在执行：powershell · Start-Sleep -Seconds 300",
		);
		await handlers.get("agent_settled")?.({}, ctx);
	});

	it("progressHeartbeatSec 为 0 时不发任何进度", async () => {
		vi.useFakeTimers();
		process.env.PI_QQBOT_PROGRESS_HEARTBEAT_SEC = "0";
		const { handlers, notices, ctx } = setup();
		await handlers.get("agent_start")?.({}, ctx);
		await handlers.get("turn_start")?.({ turnIndex: 0 }, ctx);
		await handlers.get("tool_execution_end")?.({ toolCallId: "t1", toolName: "read" }, ctx);
		await handlers.get("turn_end")?.({}, ctx);
		await vi.advanceTimersByTimeAsync(600_000);
		expect(notices).toHaveLength(0);
		await handlers.get("agent_settled")?.({}, ctx);
	});
});
