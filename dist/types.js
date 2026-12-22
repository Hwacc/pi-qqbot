/** 渠道侧与 agent 侧之间的最小契约；两侧各自实现，互不引用对方的库。 */
/** 会话键，落盘映射表与 Map 都用它，避免与 openid 里的字符冲突。 */
export function peerKey(peer) {
    return `${peer.scope}:${peer.peerId}`;
}
