import { describe, expect, it, vi } from "vitest";
import { QQInteractionBroker, type InteractionCard } from "../src/qq-interactions.ts";

function setup() {
	const broker = new QQInteractionBroker();
	const cards: InteractionCard[] = [];
	const texts: string[] = [];
	broker.registerPeer(
		"c2c:U1",
		async (text) => {
			texts.push(text);
		},
		async (payload) => {
			cards.push(payload);
		},
	);
	return { broker, cards, texts };
}

describe("QQInteractionBroker", () => {
	it("select 渲染带按钮的卡片，点击按钮返回对应选项", async () => {
		const { broker, cards, texts } = setup();
		const pending = broker.ask("c2c:U1", "select", "需要权限", "命令: ls -la", ["Yes", "Yes, for this session", "No"]);
		expect(cards).toHaveLength(1);
		const rows = cards[0].keyboard?.content.rows ?? [];
		expect(rows.length).toBeGreaterThan(1);
		const data = rows[0].buttons[1].action.data;
		expect(data).toMatch(/^qqappr:/);
		expect(broker.handleButton("c2c:U1", data)).toBe(true);
		await expect(pending).resolves.toBe("Yes, for this session");
		expect(texts.at(-1)).toContain("已选择");
		expect(broker.pending.has("c2c:U1")).toBe(false);
	});

	it("confirm 用文本 approve / deny 回答，并被 handleReply 消费", async () => {
		const { broker } = setup();
		const pending = broker.ask("c2c:U1", "confirm", "确认删除", "rm -rf /tmp/x");
		expect(broker.handleReply("c2c:U1", "approve")).toBe(true);
		await expect(pending).resolves.toBe(true);
		expect(broker.handleReply("c2c:U1", "无关消息")).toBe(false);

		const denied = broker.ask("c2c:U1", "confirm", "确认删除", "rm -rf /tmp/y");
		expect(broker.handleReply("c2c:U1", "/deny")).toBe(true);
		await expect(denied).resolves.toBe(false);
	});

	it("别的 peer 点按钮不会命中审批", async () => {
		const { broker, cards } = setup();
		const pending = broker.ask("c2c:U1", "confirm", "确认", "内容");
		const data = cards[0].keyboard?.content.rows[0].buttons[0].action.data ?? "";
		expect(broker.handleButton("c2c:OTHER", data)).toBe(false);
		expect(broker.handleReply("c2c:OTHER", "approve")).toBe(false);
		expect(broker.handleReply("c2c:U1", "yes")).toBe(true);
		await expect(pending).resolves.toBe(true);
	});

	it("uiContext 的 select/confirm/input 走同一套 broker", async () => {
		const { broker, cards } = setup();
		const ui = broker.createUiContext("c2c:U1");
		const selected = ui.select("选择", ["Yes", "No"]);
		const data = cards[0].keyboard?.content.rows[0].buttons[1].action.data ?? "";
		broker.handleButton("c2c:U1", data);
		await expect(selected).resolves.toBe("No");

		const confirmed = ui.confirm("确认", "要执行吗");
		broker.handleReply("c2c:U1", "approve");
		await expect(confirmed).resolves.toBe(true);

		const input = ui.input("输入说明", "请输入原因");
		broker.handleReply("c2c:U1", "手滑了");
		await expect(input).resolves.toBe("手滑了");
	});

	it("稍后再问：按钮选延迟/自定义时间/非法输入，到点重新询问", async () => {
		vi.useFakeTimers();
		try {
			const { broker, cards, texts } = setup();
			const pending = broker.ask("c2c:U1", "confirm", "确认操作", "内容");
			const requestId = String(cards[0].keyboard?.content.rows[0].buttons[0].action.data).split(":")[1];
			expect(broker.handleButton("c2c:U1", `qqappr:${requestId}:snooze`)).toBe(true);
			expect(cards[1].markdown).toContain("稍后再问");
			expect(broker.handleButton("c2c:U1", `qqappr:${requestId}:delay:60`)).toBe(true);
			expect(texts.at(-1)).toContain("1 分钟");
			await vi.advanceTimersByTimeAsync(60_000);
			expect(cards.at(-1)?.markdown).toContain("重新询问");

			expect(broker.handleButton("c2c:U1", `qqappr:${requestId}:snooze`)).toBe(true);
			expect(broker.handleReply("c2c:U1", "abc")).toBe(true);
			expect(texts.at(-1)).toContain("无法识别");
			expect(broker.handleReply("c2c:U1", "45s")).toBe(true);
			expect(texts.at(-1)).toContain("45 秒");

			expect(broker.handleReply("c2c:U1", "approve")).toBe(true);
			await expect(pending).resolves.toBe(true);
		} finally {
			vi.useRealTimers();
		}
	});

	it("sendCard 把命令按钮转成 qqcmd: 数据，fallbackText 缺省剥离 Markdown", async () => {
		const { broker, cards } = setup();
		await broker.sendCard("c2c:U1", {
			markdown: "## 标题\n\n正文",
			buttons: [{ emoji: "🆕", label: "新会话", command: "/new", style: 1 }],
		});
		const keyboard = cards[0].keyboard?.content.rows[0].buttons[0];
		expect(keyboard?.action.data).toBe("qqcmd:/new");
		expect(keyboard?.render_data.label).toBe("🆕 新会话");
		await broker.sendCard("c2c:U1", { markdown: "# 只有文本" });
		expect(cards[1].fallbackText).toBe(" 只有文本");
	});
});
