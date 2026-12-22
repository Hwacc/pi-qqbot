import type { Logger } from "./agent.ts";
import type { Config } from "./config.ts";
import type { SessionRouter } from "./router.ts";
export interface GatewayOptions {
    config: Config;
    router: SessionRouter;
    log: Logger;
}
export interface Gateway {
    start(signal?: AbortSignal): Promise<void>;
    stop(): void;
    /** 会话被重置/切换/回收后，摘掉绑在该 peer 上的 turn。 */
    dropTurn(key: string): void;
}
export declare function startGateway({ config, router, log }: GatewayOptions): Gateway;
