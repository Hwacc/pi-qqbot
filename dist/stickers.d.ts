export interface Sticker {
    name: string;
    path: string;
}
/** 扫描表情目录；目录不存在时返回空数组，不报错。 */
export declare function loadStickers(dir: string | undefined): Sticker[];
/**
 * 抽出文本里的表情标记并剥离。
 * 所有标记都会从文本里去掉；只有目录里真实存在的名字才会被发送，
 * 模型写错名字时最多不发表情，不会把标记原样发给用户。
 */
export declare function extractStickers(text: string, available: readonly Sticker[], max: number): {
    text: string;
    names: string[];
};
/** 给模型的可用表情清单，空目录返回 undefined。 */
export declare function stickerPrompt(available: readonly Sticker[]): string | undefined;
