import type { RtcTransportPath } from '../ports/rtcPort';

export interface RtcStatsTotals {
  received: number;
  lost: number;
}

export interface RtcStatsSummary {
  rttMs: number | null;
  packetLossPct: number;
  path: RtcTransportPath;
  nextTotals: RtcStatsTotals;
}

/**
 * Extracts round-trip time, delta packet loss percentage, and Direct vs
 * TURN Relay transport path from one or more RTCStatsReport-compatible iterables.
 */
export function extractRtcStatsSummary(
  reports: Iterable<Record<string, unknown>>[],
  prevTotals: RtcStatsTotals = { received: 0, lost: 0 },
): RtcStatsSummary {
  let rttMs: number | null = null;
  let path: RtcTransportPath = 'Direct';
  let totalReceived = 0;
  let totalLost = 0;

  const candidatesById = new Map<string, Record<string, unknown>>();
  const selectedPairs: Record<string, unknown>[] = [];

  for (const report of reports) {
    for (const stat of report) {
      const type = stat['type'];
      if (type === 'local-candidate' || type === 'remote-candidate') {
        const id = typeof stat['id'] === 'string' ? stat['id'] : '';
        if (id) candidatesById.set(id, stat);
      } else if (type === 'candidate-pair') {
        const succeeded = stat['state'] === 'succeeded' || stat['nominated'] === true;
        if (succeeded) {
          selectedPairs.push(stat);
          const rttSec = stat['currentRoundTripTime'];
          if (typeof rttSec === 'number' && Number.isFinite(rttSec) && rttSec >= 0) {
            const ms = Math.round(rttSec * 1000);
            if (rttMs === null || ms < rttMs) {
              rttMs = ms;
            }
          }
        }
      } else if (type === 'inbound-rtp' || type === 'remote-inbound-rtp') {
        const recv = stat['packetsReceived'];
        const lost = stat['packetsLost'];
        if (typeof recv === 'number' && Number.isFinite(recv) && recv > 0) {
          totalReceived += recv;
        }
        if (typeof lost === 'number' && Number.isFinite(lost) && lost > 0) {
          totalLost += lost;
        }
      }
    }
  }

  for (const pair of selectedPairs) {
    const localId = typeof pair['localCandidateId'] === 'string' ? pair['localCandidateId'] : '';
    const remoteId = typeof pair['remoteCandidateId'] === 'string' ? pair['remoteCandidateId'] : '';
    const localCand = candidatesById.get(localId);
    const remoteCand = candidatesById.get(remoteId);
    if (localCand?.['candidateType'] === 'relay' || remoteCand?.['candidateType'] === 'relay') {
      path = 'TURN Relay';
      break;
    }
  }

  let packetLossPct = 0;
  const deltaReceived = Math.max(0, totalReceived - prevTotals.received);
  const deltaLost = Math.max(0, totalLost - prevTotals.lost);
  const deltaTotal = deltaReceived + deltaLost;
  if (deltaTotal > 0) {
    packetLossPct = Math.round((deltaLost / deltaTotal) * 1000) / 10;
  } else if (totalReceived + totalLost > 0 && prevTotals.received === 0 && prevTotals.lost === 0) {
    packetLossPct = Math.round((totalLost / (totalReceived + totalLost)) * 1000) / 10;
  }

  return {
    rttMs,
    packetLossPct: Math.min(100, Math.max(0, packetLossPct)),
    path,
    nextTotals: {
      received: totalReceived,
      lost: totalLost,
    },
  };
}
