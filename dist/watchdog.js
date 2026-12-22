export function createWatchdog(timeoutMs) {
    let timer;
    const disarm = () => {
        if (timer === undefined)
            return;
        clearTimeout(timer);
        timer = undefined;
    };
    return {
        arm(onTimeout) {
            if (timeoutMs <= 0)
                return;
            disarm();
            timer = setTimeout(() => {
                timer = undefined;
                onTimeout();
            }, timeoutMs);
            // 不要因为看门狗把进程钉住
            timer.unref();
        },
        disarm,
        get armed() {
            return timer !== undefined;
        },
    };
}
