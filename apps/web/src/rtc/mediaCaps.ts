export const MAX_VIDEO_PARTICIPANTS = 6;
export const CAMERA_MAX_BITRATE_BPS = 900_000;
export const SCREEN_MAX_BITRATE_BPS = 1_500_000;

export const CAMERA_CONSTRAINTS: MediaTrackConstraints = {
  width: { ideal: 1280, max: 1280 },
  height: { ideal: 720, max: 720 },
  frameRate: { ideal: 24, max: 24 },
};

export interface SenderLike {
  getParameters(): RTCRtpSendParameters;
  setParameters(parameters: RTCRtpSendParameters): Promise<void>;
}

/**
 * Applies resolution/bitrate ceilings on an RTCRtpSender safely without
 * crashing on browser implementations that restrict certain encoding fields.
 */
export async function applySenderBitrateCap(
  sender: SenderLike | null | undefined,
  maxBitrateBps: number,
  maxFramerate?: number,
): Promise<boolean> {
  if (!sender || typeof sender.getParameters !== 'function' || typeof sender.setParameters !== 'function') {
    return false;
  }
  try {
    const params = sender.getParameters();
    if (!params.encodings || params.encodings.length === 0) {
      params.encodings = [{}];
    }
    for (const encoding of params.encodings) {
      encoding.maxBitrate = maxBitrateBps;
      if (maxFramerate !== undefined) {
        encoding.maxFramerate = maxFramerate;
      }
    }
    await sender.setParameters(params);
    return true;
  } catch {
    return false;
  }
}
