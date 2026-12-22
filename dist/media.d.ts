import type { ResolvedQuote } from "@tencent-connect/qqbot-nodejs";
import type { ImageAttachment } from "./types.ts";
/** 单张图片送入模型的上限。 */
export declare const MAX_IMAGE_BYTES: number;
/** 单附件下载超时：慢链接不该把整轮对话卡住。 */
export declare const DOWNLOAD_TIMEOUT_MS = 15000;
/** QQ 附件里图片相关的字段。 */
export interface AttachmentLike {
    content_type?: string;
    url: string;
    size?: number;
    filename?: string;
    /** 语音消息的平台转写文本。 */
    asr_refer_text?: string;
    /** 语音消息的 WAV 地址，有值即视为语音。 */
    voice_wav_url?: string;
}
/**
 * QQ 语音消息自带平台侧识别文本（`asr_refer_text`），直接当用户输入用，
 * 不必自己跑 ASR。
 */
export declare function transcribeVoice(attachments: readonly AttachmentLike[]): string | undefined;
/** 非图片附件（文件、语音等）目前不处理，但要让发送者知道东西收到了。 */
export declare function describeSkippedAttachments(attachments: readonly AttachmentLike[]): string | undefined;
/** 被引用消息的附件（quoteRef 解析结果）转成项目附件结构。 */
export declare function quotedAttachments(quote: ResolvedQuote | undefined): AttachmentLike[];
/** 图片被跳过时报告原因，供日志与用户提示使用。 */
export type ImageSkipReason = "超过声明大小上限" | "下载失败" | "内容为空" | "实际大小超限";
/** 下载消息中的图片；非图片、超大、下载失败的一律跳过，不阻断对话。 */
export declare function downloadImages(attachments: readonly AttachmentLike[], maxBytes?: number, onSkip?: (attachment: AttachmentLike, reason: ImageSkipReason) => void): Promise<ImageAttachment[]>;
/**
 * 按文件头识别真实格式。
 * QQ 网关把图片统一标成 image/png，实际多为 GIF/JPEG；照搬标注会让读图工具解码失败。
 */
export declare function sniffImageMime(buffer: Buffer): string | undefined;
