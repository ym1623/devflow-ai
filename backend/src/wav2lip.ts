/**
 * Compatibility facade for the legacy Wav2Lip module path.
 *
 * The real provider (offline CPU ONNX weights, headless self-owned runner,
 * checksum validation, cache and timeout policy) lives in `lip-sync.ts`.
 */
export {
  lipSyncStatus as wav2lipStatus,
  renderLipSync as renderPhotoTalkingHead,
  LipSyncError,
} from './lip-sync.ts';
export type {
  LipSyncInput,
  LipSyncResult,
  LipSyncStatus,
  LipSyncErrorCode,
} from './lip-sync.ts';
