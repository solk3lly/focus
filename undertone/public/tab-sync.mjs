export function createPlaybackCoordinator({
  tabId = globalThis.crypto?.randomUUID?.() ?? String(Math.random()),
  now = Date.now,
  createChannel = () => new BroadcastChannel('undertone.playback'),
  onRemotePlayback = () => {},
} = {}) {
  let channel;
  let latest;
  try {
    channel = createChannel();
  } catch {
    // Local playback also works in contexts with no BroadcastChannel.
  }

  function receive({data}) {
    if (!data || data.type !== 'playing' || typeof data.tabId !== 'string' || data.tabId === tabId) return;
    if (!Number.isSafeInteger(data.stamp)) return;
    if (latest && (data.stamp < latest.stamp || (data.stamp === latest.stamp && data.tabId <= latest.tabId))) return;
    latest = data;
    onRemotePlayback();
  }

  channel?.addEventListener('message', receive);
  return {
    claim() {
      if (!channel) return;
      // Use the clock plus a tie-breaker so simultaneous claims cannot pause both tabs.
      latest = {type: 'playing', tabId, stamp: Math.max(now(), (latest?.stamp ?? -1) + 1)};
      channel.postMessage(latest);
    },
    close() {
      channel?.removeEventListener('message', receive);
      channel?.close();
      channel = undefined;
    },
  };
}
