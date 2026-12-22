import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@tencent-connect/qqbot-nodejs", () => {
	const middleware = () => () => {};
	class QQBot {
		static instances: QQBot[] = [];
		readonly handlers = new Map<string, Array<(...args: unknown[]) => unknown>>();
		readonly sent: Record<string, unknown>[] = [];
		readonly acks: Array<{ id: string; code?: number }> = [];
		constructor(readonly options: Record<string, unknown>) {
			QQBot.instances.push(this);
		}
		use(): void {}
		on(event: string, handler: (...args: unknown[]) => unknown): void {
			const list = this.handlers.get(event) ?? [];
			list.push(handler);
			this.handlers.set(event, list);
		}
		async sendText(target: unknown, text: string): Promise<object> {
			this.sent.push({ api: "sendText", target, text });
			return {};
		}
		async sendMarkdown(target: unknown, text: string): Promise<object> {
			this.sent.push({ api: "sendMarkdown", target, text });
			return {};
		}
		async send(options: Record<string, unknown>): Promise<object> {
			this.sent.push({ api: "send", ...options });
			return {};
		}
		openStream(): { update: () => Promise<void>; complete: () => Promise<void> } {
			return { update: async () => {}, complete: async () => {} };
		}
		async acknowledgeInteraction(id: string, code?: number): Promise<void> {
			this.acks.push({ id, code });
		}
		async start(): Promise<void> {}
		stop(): void {}
		async emit(event: string, ...args: unknown[]): Promise<void> {
			for (const handler of this.handlers.get(event) ?? []) await handler(...args);
		}
	}
	return {
		QQBot,
		quoteRef: middleware,
		errorHandler: middleware,
		messageFilter: middleware,
		contentSanitizer: middleware,
		mentionGate: middleware,
		rateLimiter: middleware,
		typingIndicator: middleware,
	};
});

import type { Config } from "../src/config.ts";
import { startGateway } from "../src/gateway.ts";
import { qqInteractions } from "../src/qq-interactions.ts";
import type { SessionRouter } from "../src/router.ts";
import { testConfig } from "./config-fixture.ts";
import { FakeBackend } from "./fake-backend.ts";

const OWNER = "OWNER_OPENID";
const STRANGER = "STRANGER_OPENID";

interface MockBot {
	readonly sent: Record<string, unknown>[];
	readonly acks: Array<{ id: string; code?: number }>;
	emit(event: string, ...args: unknown[]): Promise<void>;
}

interface TestRouter {
	acquire(key: string): Promise<FakeBackend>;
	reset(key: string): Promise<FakeBackend>;
	switchTo(key: string, path: string): Promise<FakeBackend>;
	listSessions(): Promise<Array<{ id: string; path: string; firstMessage: string; modified: Date; messageCount: number }>>;
	forceBackend(key: string, backend: FakeBackend): void;
}

const cleanups: Array<() => void> = [];

afterEach(() => {
	for (const cleanup of cleanups.splice(0)) cleanup();
	vi.useRealTimers();
});

async function setup(overrides: Partial<Config> = {}) {
	const { QQBot } = await import("@tencent-connect/qqbot-nodejs");
	const dir = mkdtempSync(join(tmpdir(), "qqbot-gw-"));
	const config = testConfig({
		cwd: dir,
		stateDir: dir,
		allow: new Set([OWNER]),
		owner: new Set([OWNER]),
		markdown: false,
		typing: false,
		...overrides,
	});
	const byKey = new Map<string, FakeBackend>();
	const backends: FakeBackend[] = [];
	let index = 0;
	const router: TestRouter = {
		acquire: async (key) => {
			let backend = byKey.get(key);
			if (!backend) {
				backend = new FakeBackend(`/sessions/${index++}.jsonl`);
				byKey.set(key, backend);
				backends.push(backend);
			}
			return backend;
		},
		reset: async (key) => {
			const backend = new FakeBackend(`/sessions/${index++}.jsonl`);
			byKey.set(key, backend);
			backends.push(backend);
			return backend;
		},
		switchTo: async (key, path) => {
			const backend = new FakeBackend(path);
			byKey.set(key, backend);
			backends.push(backend);
			return backend;
		},
		listSessions: async () => [],
		forceBackend: (key, backend) => {
			byKey.set(key, backend);
			backends.push(backend);
		},
	};
	const logs: string[] = [];
	const gateway = startGateway({
		config,
		router: router as unknown as SessionRouter,
		log: (message: string) => logs.push(message),
	});
	const bots = (QQBot as unknown as { instances: MockBot[] }).instances;
	const bot = bots[bots.length - 1];
	cleanups.push(() => {
		gateway.stop();
		rmSync(dir, { recursive: true, force: true });
	});
	return { dir, config, router, gateway, bot, backends, logs };
}

function incoming(content: string, author = OWNER): Record<string, unknown> {
	return {
		kind: "c2c",
		content,
		author: { id: author },
		replyTarget: { scope: "c2c", targetId: author, msgId: "MSG1" },
		attachments: [],
		timestamp: new Date().toISOString(),
	};
}

async function send(bot: MockBot, content: string, author = OWNER): Promise<void> {
	await bot.emit("message", { state: {} }, incoming(content, author));
}

async function flush(): Promise<void> {
	await new Promise((resolve) => setTimeout(resolve, 0));
	await new Promise((resolve) => setTimeout(resolve, 0));
}

const textSent = (bot: MockBot): string[] =>
	bot.sent.filter((item) => item.api === "sendText" || item.api === "sendMarkdown").map((item) => String(item.text));

describe("gateway", () => {
	it("普通消息交给 backend，text_delta + settled 后回复发到 QQ", async () => {
		const { bot, backends } = await setup();
		await send(bot, "你好");
		expect(backends[0].sent[0].text).toContain("你好");

		backends[0].emit({ type: "text_delta", delta: "你好呀" });
		backends[0].emit({ type: "settled", aborted: false });
		await flush();
		expect(textSent(bot)).toContain("你好呀");
	});

	it("回归：settled 之后同一 backend 继续跑下一轮，回复仍然发出", async () => {
		const { bot, backends } = await setup();
		await send(bot, "第一问");
		backends[0].emit({ type: "text_delta", delta: "第一答" });
		backends[0].emit({ type: "settled", aborted: false });
		await flush();
		expect(textSent(bot)).toContain("第一答");

		// 看门狗中止 + 排队消息继续跑：backend 没有换，只是又跑了一轮
		backends[0].emit({ type: "text_delta", delta: "续跑答复" });
		backends[0].emit({ type: "settled", aborted: false });
		await flush();
		expect(textSent(bot)).toContain("续跑答复");
	});

	it("回归：/new 摘掉旧 turn，旧 backend 后续事件不会再回复", async () => {
		const { bot, backends } = await setup();
		await send(bot, "旧会话");
		const oldBackend = backends[0];
		await send(bot, "/new");
		const countAfterNew = bot.sent.length;

		oldBackend.emit({ type: "text_delta", delta: "旧 backend 的迟到回复" });
		oldBackend.emit({ type: "settled", aborted: false });
		await flush();
		expect(bot.sent.length).toBe(countAfterNew);
		expect(textSent(bot)).not.toContain("旧 backend 的迟到回复");

		const newBackend = backends[backends.length - 1];
		await send(bot, "新会话提问");
		expect(newBackend.sent[0].text).toContain("新会话提问");
		newBackend.emit({ type: "text_delta", delta: "新会话答复" });
		newBackend.emit({ type: "settled", aborted: false });
		await flush();
		expect(textSent(bot)).toContain("新会话答复");
	});

	it("backend 被悄悄换掉时重建 turn，不会绑在死 backend 上", async () => {
		const { bot, backends, router } = await setup();
		await send(bot, "第一问");
		backends[0].emit({ type: "text_delta", delta: "第一答" });
		backends[0].emit({ type: "settled", aborted: false });
		await flush();

		const swapped = new FakeBackend("/sessions/swapped.jsonl");
		router.forceBackend(`c2c:${OWNER}`, swapped);
		await send(bot, "换后端后的提问");
		expect(swapped.sent[0].text).toContain("换后端后的提问");
		swapped.emit({ type: "text_delta", delta: "换后端后的答复" });
		swapped.emit({ type: "settled", aborted: false });
		await flush();
		expect(textSent(bot)).toContain("换后端后的答复");
	});

	it("/help 卡片通过按钮点击（qqcmd:）执行命令并回卡片，非成员被拒且不回复", async () => {
		const { bot, backends } = await setup();
		await send(bot, "你好");

		const client = { replyTarget: { scope: "c2c", targetId: OWNER }, state: {} };
		await bot.emit("interaction", client, {
			id: "evt-1",
			type: 11,
			user_openid: OWNER,
			data: { resolved: { button_data: "qqcmd:/status" } },
		});
		expect(bot.acks[0]).toEqual({ id: "evt-1", code: 0 });
		const card = bot.sent.find((item) => item.api === "send" && String((item.markdown as { content?: string })?.content ?? "").includes("会话状态"));
		expect(card).toBeDefined();
		expect(backends).toHaveLength(1);

		const before = bot.sent.length;
		await bot.emit("interaction", client, {
			id: "evt-2",
			type: 11,
			user_openid: STRANGER,
			data: { resolved: { button_data: "qqcmd:/status" } },
		});
		expect(bot.acks[1]).toEqual({ id: "evt-2", code: 4 });
		expect(bot.sent.length).toBe(before);
	});

	it("失效的 qqappr 按钮回调会收到失效提示", async () => {
		const { bot, logs } = await setup();
		await send(bot, "你好");
		await bot.emit(
			"interaction",
			{ replyTarget: { scope: "c2c", targetId: OWNER }, state: {} },
			{ id: "evt-3", type: 11, user_openid: OWNER, data: { resolved: { button_data: "qqappr:missing:opt:0" } } },
		);
		expect(textSent(bot).some((text) => text.includes("失效"))).toBe(true);
		expect(logs.some((line) => line.includes("审批回调未匹配"))).toBe(true);
	});

	it("待处理审批时文本回复被消费，不发给 backend；可正常回答", async () => {
		const { bot, backends } = await setup();
		await send(bot, "你好");
		const pending = qqInteractions.ask(`c2c:${OWNER}`, "confirm", "确认操作", "rm -rf /tmp/x");
		const before = backends[0].sent.length;
		await send(bot, "approve");
		await expect(pending).resolves.toBe(true);
		expect(backends[0].sent.length).toBe(before);

		await send(bot, "继续");
		expect(backends[0].sent.length).toBe(before + 1);
	});

	it("proactive 目录里的 JSON 会触发一轮对话并把回复发到 QQ", async () => {
		vi.useFakeTimers();
		const { bot, backends, dir } = await setup();
		mkdirSync(join(dir, "proactive"), { recursive: true });
		writeFileSync(join(dir, "proactive", "ping.json"), JSON.stringify({ text: "主动消息", peer: `c2c:${OWNER}`, author: OWNER }));
		await vi.advanceTimersByTimeAsync(1_100);
		expect(backends).toHaveLength(1);
		expect(backends[0].sent[0].text).toContain("主动消息");

		backends[0].emit({ type: "text_delta", delta: "主动回复" });
		backends[0].emit({ type: "settled", aborted: false });
		vi.useRealTimers();
		await flush();
		expect(textSent(bot)).toContain("主动回复");
	});
});
