import { describe, expect, it } from "vitest";
import { bashGuardExtension, DEFAULT_BASH_TIMEOUT_SEC, guardBashCall, type BashGuardInput } from "../src/bash-guard.ts";

describe("guardBashCall", () => {
	it("拦截没有显式 timeout 的全盘扫描 $HOME 命令", () => {
		for (const command of [
			"find ~ -maxdepth 3 -type d -name 'tasks-service'",
			"du -sh ~/*",
			'find "$HOME" -maxdepth 2',
			"grep -r foo ~",
			"ls ~/workspace; find $HOME -name x",
		]) {
			const result = guardBashCall({ command });
			expect(result?.block, command).toBe(true);
			expect(result?.reason).toContain("$HOME");
		}
	});

	it("限定目录、自带 prune 或显式 timeout 的命令放行", () => {
		expect(guardBashCall({ command: "find ~/workspace -maxdepth 3 -name x" })).toBeUndefined();
		expect(guardBashCall({ command: "find ~ -maxdepth 2 -path '*/Library/*' -prune -o -name x -print" })).toBeUndefined();
		const explicit: BashGuardInput = { command: "find ~ -maxdepth 3 -name x", timeout: 30 };
		expect(guardBashCall(explicit)).toBeUndefined();
		expect(explicit.timeout).toBe(30);
	});

	it("普通命令没写 timeout 时补默认上限", () => {
		const input: BashGuardInput = { command: "ls -la" };
		expect(guardBashCall(input)).toBeUndefined();
		expect(input.timeout).toBe(DEFAULT_BASH_TIMEOUT_SEC);

		const withTimeout: BashGuardInput = { command: "npm run build", timeout: 1200 };
		expect(guardBashCall(withTimeout)).toBeUndefined();
		expect(withTimeout.timeout).toBe(1200);
	});

	it("扩展只处理 bash 工具调用", () => {
		type Handler = (event: { toolName: string; input: { command: string; timeout?: number } }) => unknown;
		let handler: Handler | undefined;
		const pi = {
			on: (event: string, h: Handler) => {
				if (event === "tool_call") handler = h;
			},
		};
		bashGuardExtension(pi as never);
		expect(handler).toBeTypeOf("function");
		expect(handler?.({ toolName: "read", input: { command: "find ~" } })).toBeUndefined();
		const blocked = handler?.({ toolName: "bash", input: { command: "find ~ -name x" } }) as { block?: boolean } | undefined;
		expect(blocked?.block).toBe(true);
	});
});
