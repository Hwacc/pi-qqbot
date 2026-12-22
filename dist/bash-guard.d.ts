/**
 * headless QQ 会话的 bash 兜底守卫：
 * - 没写 timeout 的 bash 调用补一个默认上限，避免命令无声挂死把整轮拖到看门狗超时；
 * - 拦截没有显式 timeout 的「全盘扫描 $HOME」命令（macOS TCC 保护目录会让 find ~ / du ~/* 无限挂起）。
 */
import type { ExtensionFactory } from "@earendil-works/pi-coding-agent";
/** 未显式指定超时的 bash 调用默认上限（秒）：给编译/安装留余量，又不至于无声挂死。 */
export declare const DEFAULT_BASH_TIMEOUT_SEC = 600;
export interface BashGuardInput {
    command: string;
    timeout?: number;
}
export interface BashGuardBlock {
    block: true;
    reason: string;
}
/** 返回 block 表示拦截；返回 undefined 时可能已给 input.timeout 补上默认值。 */
export declare function guardBashCall(input: BashGuardInput): BashGuardBlock | undefined;
/** 作为 headless QQ 会话的内联扩展加载。 */
export declare const bashGuardExtension: ExtensionFactory;
