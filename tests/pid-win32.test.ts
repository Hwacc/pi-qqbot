import { afterEach, describe, expect, it, vi } from "vitest";

const child = vi.hoisted(() => ({ execFileSync: vi.fn() }));
vi.mock("node:child_process", () => ({ execFileSync: child.execFileSync }));

import { isRecordedProcessAlive, processIdentity } from "../src/service/pid.ts";

const originalPlatform = process.platform;

function onWindows(): void {
	Object.defineProperty(process, "platform", { value: "win32", configurable: true });
}

afterEach(() => {
	Object.defineProperty(process, "platform", { value: originalPlatform, configurable: true });
	child.execFileSync.mockReset();
	vi.restoreAllMocks();
});

describe("processIdentity (win32)", () => {
	it("用 process.kill 判存活，再用 CIM 取命令行，startedAt 留空", () => {
		onWindows();
		child.execFileSync.mockReturnValue("node C:\\pi-qqbot\\bin\\pi-qqbot.js run\r\n");
		const identity = processIdentity(process.pid);
		expect(identity).toEqual({ pid: process.pid, startedAt: "", command: "node C:\\pi-qqbot\\bin\\pi-qqbot.js run" });
		expect(child.execFileSync).toHaveBeenCalledWith(
			"powershell.exe",
			expect.arrayContaining(["-NoProfile", "-NonInteractive"]),
			expect.objectContaining({ windowsHide: true, timeout: 5000 }),
		);
	});

	it("不存在的进程返回 undefined，不调用 PowerShell", () => {
		onWindows();
		expect(processIdentity(999_999)).toBeUndefined();
		expect(child.execFileSync).not.toHaveBeenCalled();
	});

	it("CIM 读取失败时命令行留空但进程仍视为存活", () => {
		onWindows();
		child.execFileSync.mockImplementation(() => {
			throw new Error("access denied");
		});
		expect(processIdentity(process.pid)).toEqual({ pid: process.pid, startedAt: "", command: "" });
	});

	it("isRecordedProcessAlive 在拿不到当前命令行时只按存活判断", () => {
		onWindows();
		child.execFileSync.mockReturnValue("");
		expect(isRecordedProcessAlive({ pid: process.pid, startedAt: "", command: "node x", entry: "x" })).toBe(true);
	});
});
