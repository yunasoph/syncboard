import { describe, expect, it, vi } from 'vitest';
import type { BoardSyncPort, BoardSyncStatus, RemotePeerPresence } from '../src/ports/boardSyncPort';
import { LiveKitRtcAdapter } from '../src/rtc/livekitRtcAdapter';
import {
  applySenderBitrateCap,
  CAMERA_MAX_BITRATE_BPS,
  SCREEN_MAX_BITRATE_BPS,
} from '../src/rtc/mediaCaps';
import { extractRtcStatsSummary } from '../src/rtc/networkStats';

class FakeSyncPort implements BoardSyncPort {
  sentPackets: Array<Record<string, unknown>> = [];
  private packetListeners = new Set<(msg: Record<string, unknown>) => void>();

  connect(): void {}
  disconnect(): void {}
  publishLocalOps(): void {}
  publishPresence(): void {}
  getStatus(): BoardSyncStatus {
    return { state: 'synced', pendingOps: 0, lastSavedAt: null, label: 'Synced' };
  }
  getPeers(): readonly RemotePeerPresence[] {
    return [];
  }
  subscribeStatus(): () => void {
    return () => {};
  }
  subscribePeers(): () => void {
    return () => {};
  }
  sendPacket(payload: Record<string, unknown>): boolean {
    this.sentPackets.push(payload);
    return true;
  }
  subscribePackets(listener: (msg: Record<string, unknown>) => void): () => void {
    this.packetListeners.add(listener);
    return () => this.packetListeners.delete(listener);
  }
  getSelfPeerId(): string {
    return 'p-self';
  }
  emitPacket(msg: Record<string, unknown>): void {
    for (const l of this.packetListeners) l(msg);
  }
}

describe('Phase 6 WebRTC helpers & LiveKitRtcAdapter', () => {
  it('stays strictly opt-in on start() while tracking remote roomCallCount passively', () => {
    const sync = new FakeSyncPort();
    const fetchSpy = vi.fn();
    const adapter = new LiveKitRtcAdapter({
      roomCode: 'SYNC-3KQ8M',
      displayName: 'Maya',
      syncPort: sync,
      getToken: () => null,
      fetchFn: fetchSpy as unknown as typeof fetch,
    });

    adapter.start();
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(adapter.getSnapshot().status).toBe('idle');
    expect(adapter.getSnapshot().roomCallCount).toBe(0);

    // Passive peer count updates via WS signaling without requesting camera/mic
    sync.emitPacket({
      type: 'RTC_EVENT',
      event: 'CALL_JOINED',
      callPeers: [
        {
          peerId: 'p-other-1',
          userId: 'u1',
          displayName: 'Priya',
          color: '#c9324a',
          muted: false,
          cameraOff: false,
          screenSharing: false,
          handRaised: false,
          isSpeaking: true,
        },
        {
          peerId: 'p-other-2',
          userId: 'u2',
          displayName: 'Arjun',
          color: '#1f9d55',
          muted: true,
          cameraOff: true,
          screenSharing: false,
          handRaised: false,
          isSpeaking: false,
        },
      ],
    });

    expect(adapter.getSnapshot().roomCallCount).toBe(2);
    expect(adapter.getSnapshot().status).toBe('idle');
    expect(fetchSpy).not.toHaveBeenCalled();
    adapter.stop();
  });

  it('applies camera and screen-share bitrate ceilings via RTCRtpSender.setParameters', async () => {
    const params: RTCRtpSendParameters = {
      transactionId: 'tx-1',
      codecs: [],
      headerExtensions: [],
      rtcp: {},
      encodings: [{}],
    };
    const setParameters = vi.fn(async () => {});
    const sender = {
      getParameters: () => params,
      setParameters,
    };

    const okCam = await applySenderBitrateCap(sender, CAMERA_MAX_BITRATE_BPS, 24);
    expect(okCam).toBe(true);
    expect(params.encodings[0]?.maxBitrate).toBe(900_000);
    expect(params.encodings[0]?.maxFramerate).toBe(24);
    expect(setParameters).toHaveBeenCalledTimes(1);

    const okScreen = await applySenderBitrateCap(sender, SCREEN_MAX_BITRATE_BPS, 15);
    expect(okScreen).toBe(true);
    expect(params.encodings[0]?.maxBitrate).toBe(1_500_000);
    expect(params.encodings[0]?.maxFramerate).toBe(15);
    expect(setParameters).toHaveBeenCalledTimes(2);
  });

  it('extracts RTT ms, delta packet loss %, and Direct vs TURN Relay path from RTCStatsReport', () => {
    const report1: Array<Record<string, unknown>> = [
      { type: 'local-candidate', id: 'lc1', candidateType: 'host' },
      { type: 'remote-candidate', id: 'rc1', candidateType: 'relay' },
      {
        type: 'candidate-pair',
        state: 'succeeded',
        nominated: true,
        localCandidateId: 'lc1',
        remoteCandidateId: 'rc1',
        currentRoundTripTime: 0.042,
      },
      { type: 'inbound-rtp', packetsReceived: 100, packetsLost: 2 },
    ];

    const s1 = extractRtcStatsSummary([report1], { received: 0, lost: 0 });
    expect(s1.rttMs).toBe(42);
    expect(s1.path).toBe('TURN Relay');
    expect(s1.packetLossPct).toBeCloseTo(2.0, 1);

    const report2: Array<Record<string, unknown>> = [
      { type: 'local-candidate', id: 'lc2', candidateType: 'srflx' },
      { type: 'remote-candidate', id: 'rc2', candidateType: 'host' },
      {
        type: 'candidate-pair',
        state: 'succeeded',
        nominated: true,
        localCandidateId: 'lc2',
        remoteCandidateId: 'rc2',
        currentRoundTripTime: 0.018,
      },
      { type: 'inbound-rtp', packetsReceived: 200, packetsLost: 2 },
    ];

    const s2 = extractRtcStatsSummary([report2], s1.nextTotals);
    expect(s2.rttMs).toBe(18);
    expect(s2.path).toBe('Direct');
    expect(s2.packetLossPct).toBe(0);
  });
});
