/**
 * headless QQ 会话的 bash 兜底守卫：
 * - 没写 timeout 的 bash 调用补一个默认上限，避免命令无声挂死把整轮拖到看门狗超时；
 * - 拦截没有显式 timeout 的「全盘扫描 $HOME」命令（macOS TCC 保护目录会让 find ~ / du ~/* 无限挂起）。
 */
import type { ExtensionFactory } from "@earendil-works/pi-coding-agent";

/** 未显式指定超时的 bash 调用默认上限（秒）：给编译/安装留余量，又不至于无声挂死。 */
export const DEFAULT_BASH_TIMEOUT_SEC = 600;

export interface BashGuardInput {
	command: string;
	timeout?: number;
}

export interface BashGuardBlock {
	block: true;
	reason: string;
}

const HOME_SCAN_COMMAND = /\b(?:find|du|grep|rg|fd)\b/;
/** `~` / `$HOME` 作为独立路径目标（不含 `~/workspace` 这类明确子目录），可带 `/` 或 `/*`。 */
const HOME_SCAN_TARGET = /(?:^|[\s"'=;(])(?:~|\$\{?HOME\}?)(?:\/\*?)?(?=$|[\s"'`;)|&])/m;
/** 已经自带排除/收敛措施的，放行。 */
const HOME_SCAN_PRUNED = /-prune|--exclude|-not\s+-path|Library|Mobile Documents|Photos|Music|Pictures/i;

function scansWholeHome(command: string): boolean {
	return HOME_SCAN_COMMAND.test(command) && HOME_SCAN_TARGET.test(command) && !HOME_SCAN_PRUNED.test(command);
}

/** 返回 block 表示拦截；返回 undefined 时可能已给 input.timeout 补上默认值。 */
export function guardBashCall(input: BashGuardInput): BashGuardBlock | undefined {
	if (scansWholeHome(input.command)) {
		if (input.timeout === undefined) {
			return {
				block: true,
				reason:
					"已拦截：这条命令会对整个 $HOME 做递归扫描（macOS 的 TCC 隐私目录 ~/Library/Mobile Documents、~/Library/Photos、~/Music/Music 没有授权时 readdir 会无限挂起等待弹窗）。请限定到明确目录（例如 ~/workspace），或用 -prune / --exclude 排除 ~/Library、~/Music、~/Pictures；确实需要全盘扫描时显式设置 timeout（秒）后重试。",
			};
		}
		return undefined;
	}
	if (input.timeout === undefined) input.timeout = DEFAULT_BASH_TIMEOUT_SEC;
	return undefined;
}

/** 作为 headless QQ 会话的内联扩展加载。 */
export const bashGuardExtension: ExtensionFactory = (pi) => {
	pi.on("tool_call", (event) => {
		if (event.toolName !== "bash") return;
		// bash 事件的 input 就是可变的命令参数对象，直接原地补 timeout
		return guardBashCall(event.input as unknown as BashGuardInput);
	});
};
