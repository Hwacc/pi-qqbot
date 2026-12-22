/**
 * QQ approval bridge for pi extensions.
 *
 * Sends structured Markdown approval prompts with inline keyboard buttons
 * (allow / session allow / deny / snooze ...) to the peer's QQ chat.
 * Supports both button clicks (INTERACTION_CREATE) and text replies.
 */
import type { ExtensionUIContext } from "@earendil-works/pi-coding-agent";
/** Inline keyboard payload (mirrors the QQ Open Platform InlineKeyboard shape). */
export interface KeyboardButtonPayload {
    id: string;
    render_data: {
        label: string;
        visited_label: string;
        style: number;
    };
    action: {
        type: number;
        permission: {
            type: number;
        };
        data: string;
    };
}
export interface KeyboardPayload {
    content: {
        rows: Array<{
            buttons: KeyboardButtonPayload[];
        }>;
    };
}
/** A button on a generic Markdown card (`qqcmd:` commands). */
export interface CardButton {
    emoji?: string;
    label?: string;
    command?: string;
    data?: string;
    style?: number;
}
/** A generic Markdown card with optional inline keyboard buttons. */
export interface InteractionCard {
    markdown?: string;
    keyboard?: KeyboardPayload;
    buttons?: readonly CardButton[];
    fallbackText?: string;
}
type TextSend = (text: string) => Promise<void>;
type RichSend = (payload: InteractionCard) => Promise<void>;
interface PendingOption {
    raw: string;
    value: unknown;
    label: string;
    emoji: string;
    index: number;
}
type AskKind = "confirm" | "select" | "input";
interface PendingRequest {
    key: string;
    requestId: string;
    kind: AskKind;
    title: string;
    message: string;
    resolve: (value: unknown) => void;
    options: PendingOption[];
    timer: NodeJS.Timeout | null;
    signal?: AbortSignal;
    abortHandler: (() => void) | null;
    mode: "asking" | "snoozed" | "chooseDelay";
}
interface AskOptions {
    signal?: AbortSignal;
}
export declare class QQInteractionBroker {
    private readonly senders;
    /** peer key → pending request (also read by the gateway for membership bypass). */
    readonly pending: Map<string, PendingRequest>;
    private readonly pendingById;
    private seq;
    registerPeer(key: string, sendText: TextSend, sendRich: RichSend): void;
    sendText(key: string, text: string): Promise<void>;
    sendRich(key: string, payload: InteractionCard): Promise<void>;
    private clearTimer;
    private armTimeout;
    private finish;
    /** Render the original permission prompt, optionally with a reminder banner. */
    private renderPrompt;
    private sendPrompt;
    private scheduleSnooze;
    /** Returns true when text was consumed as an approval answer. */
    handleReply(key: string, text: string): boolean;
    /** Handle an inline keyboard click. Returns true when it matched a pending ask. */
    handleButton(key: string, buttonData: string): boolean;
    buildCardKeyboard(buttons: readonly CardButton[]): KeyboardPayload;
    sendCard(key: string, card: InteractionCard): Promise<void>;
    ask(key: string, kind: AskKind, title: string, message: string, options?: readonly string[], opts?: AskOptions): Promise<unknown>;
    createUiContext(key: string, log?: (message: string) => void): ExtensionUIContext;
}
export declare const qqInteractions: QQInteractionBroker;
export declare const qqApprovals: QQInteractionBroker;
export {};
