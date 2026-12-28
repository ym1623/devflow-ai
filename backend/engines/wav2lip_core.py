"""Self-owned headless Wav2Lip ONNX core (CPU only).

This module implements the math needed by the lip-sync runner:
- SCRFD face detection and landmark decoding;
- keypoint-based affine alignment and face precheck heuristics;
- librosa-based mel chunking compatible with the Wav2Lip 96x96 model;
- ONNX inference with the CPU execution provider;
- affine paste-back blending into the static photo frame.

It intentionally contains no GUI calls, no CUDA assumptions and no code copied
from the upstream application repository; only the public ONNX model contracts
and mathematical preprocessing constants are implemented here.
"""
from __future__ import annotations

import math
from typing import Any

import cv2
import numpy as np

REQUIRED_MODEL_FILES = (
    "wav2lip.onnx",
    "recognition.onnx",
    "scrfd_2.5g_bnkps.onnx",
)

# 5-point FFHQ-style template in a 256x256 aligned head crop.
_TEMPLATE_256 = np.array(
    [
        [96.49069, 119.97354],
        [159.45139, 120.09683],
        [128.31708, 157.00967],
        [100.63059, 185.70522],
        [156.54453, 185.57559],
    ],
    dtype=np.float32,
)

MEL_CONFIG = {
    "sample_rate": 16000,
    "n_mels": 80,
    "n_fft": 800,
    "hop_length": 200,
    "win_length": 800,
    "fmin": 55.0,
    "fmax": 7600.0,
    "preemphasis": 0.97,
    "ref_level_db": 20.0,
    "min_level_db": -100.0,
    "max_abs_value": 4.0,
    "mel_step_size": 16,
}


def _softmax_rows(values: np.ndarray) -> np.ndarray:
    shifted = values - np.max(values, axis=1, keepdims=True)
    exp = np.exp(shifted)
    return exp / np.sum(exp, axis=1, keepdims=True)


def _decode_distance_to_box(centers: np.ndarray, distances: np.ndarray) -> np.ndarray:
    x1 = centers[:, 0] - distances[:, 0]
    y1 = centers[:, 1] - distances[:, 1]
    x2 = centers[:, 0] + distances[:, 2]
    y2 = centers[:, 1] + distances[:, 3]
    return np.stack([x1, y1, x2, y2], axis=1).astype(np.float32)


def _decode_distance_to_kps(centers: np.ndarray, distances: np.ndarray) -> np.ndarray:
    count = distances.shape[1] // 2
    points = distances.reshape((-1, count, 2))
    return points + centers[:, None, :]


def _greedy_nms(detections: np.ndarray, threshold: float = 0.4) -> list[int]:
    if detections.size == 0:
        return []
    x1 = detections[:, 0]
    y1 = detections[:, 1]
    x2 = detections[:, 2]
    y2 = detections[:, 3]
    scores = detections[:, 4]
    areas = np.maximum(0.0, x2 - x1 + 1.0) * np.maximum(0.0, y2 - y1 + 1.0)
    order = scores.argsort()[::-1]
    keep: list[int] = []
    while order.size > 0:
        current = int(order[0])
        keep.append(current)
        if order.size == 1:
            break
        rest = order[1:]
        inter_x1 = np.maximum(x1[current], x1[rest])
        inter_y1 = np.maximum(y1[current], y1[rest])
        inter_x2 = np.minimum(x2[current], x2[rest])
        inter_y2 = np.minimum(y2[current], y2[rest])
        inter_w = np.maximum(0.0, inter_x2 - inter_x1 + 1.0)
        inter_h = np.maximum(0.0, inter_y2 - inter_y1 + 1.0)
        intersection = inter_w * inter_h
        union = areas[current] + areas[rest] - intersection
        overlap = np.where(union > 0, intersection / np.maximum(union, 1e-9), 0.0)
        order = rest[overlap <= threshold]
    return keep


class ScrfdDetector:
    """Minimal SCRFD ONNX detector supporting 3/5 stride heads with 1-2 anchors."""

    def __init__(self, session: Any, nms_thresh: float = 0.4):
        self.session = session
        self.nms_thresh = float(nms_thresh)
        self.input_name = session.get_inputs()[0].name
        self.output_names = [item.name for item in session.get_outputs()]
        count = len(self.output_names)
        if count == 6:
            self.fmc = 3
            self.strides = (8, 16, 32)
            self.num_anchors = 2
            self.use_kps = False
        elif count == 9:
            self.fmc = 3
            self.strides = (8, 16, 32)
            self.num_anchors = 2
            self.use_kps = True
        elif count == 10:
            self.fmc = 5
            self.strides = (8, 16, 32, 64, 128)
            self.num_anchors = 1
            self.use_kps = False
        elif count == 15:
            self.fmc = 5
            self.strides = (8, 16, 32, 64, 128)
            self.num_anchors = 1
            self.use_kps = True
        else:
            raise ValueError(f"unsupported SCRFD output count: {count}")
        self._center_cache: dict[tuple[int, int, int], np.ndarray] = {}

    @classmethod
    def from_model(cls, model_path: str, nms_thresh: float = 0.4) -> "ScrfdDetector":
        import onnxruntime

        options = onnxruntime.SessionOptions()
        options.log_severity_level = 3
        session = onnxruntime.InferenceSession(
            model_path,
            sess_options=options,
            providers=["CPUExecutionProvider"],
        )
        return cls(session, nms_thresh=nms_thresh)

    def _anchors(self, height: int, width: int, stride: int) -> np.ndarray:
        key = (height, width, stride)
        cached = self._center_cache.get(key)
        if cached is not None:
            return cached
        grid = np.stack(np.mgrid[:height, :width][::-1], axis=-1).astype(np.float32)
        centers = (grid * stride).reshape((-1, 2))
        if self.num_anchors > 1:
            centers = np.repeat(centers, self.num_anchors, axis=0)
        if len(self._center_cache) < 64:
            self._center_cache[key] = centers
        return centers

    def _forward(self, image: np.ndarray, threshold: float) -> tuple[list[np.ndarray], list[np.ndarray], list[np.ndarray]]:
        input_h, input_w = image.shape[:2]
        blob = cv2.dnn.blobFromImage(
            image,
            1.0 / 128.0,
            (input_w, input_h),
            (127.5, 127.5, 127.5),
            swapRB=True,
            crop=False,
        )
        raw = self.session.run(self.output_names, {self.input_name: blob})
        scores_out: list[np.ndarray] = []
        boxes_out: list[np.ndarray] = []
        kps_out: list[np.ndarray] = []
        for index, stride in enumerate(self.strides):
            scores = np.asarray(raw[index]).reshape(-1)
            distances = np.asarray(raw[index + self.fmc]).reshape(-1, 4) * stride
            height = input_h // stride
            width = input_w // stride
            centers = self._anchors(height, width, stride)
            keep = np.where(scores >= threshold)[0]
            if keep.size == 0:
                continue
            boxes = _decode_distance_to_box(centers[keep], distances[keep])
            scores_out.append(scores[keep])
            boxes_out.append(boxes)
            if self.use_kps:
                kp_distances = np.asarray(raw[index + self.fmc * 2]).reshape(-1, 10) * stride
                kps_out.append(_decode_distance_to_kps(centers[keep], kp_distances[keep]))
        return scores_out, boxes_out, kps_out

    def detect(
        self,
        image: np.ndarray,
        det_thresh: float = 0.3,
        input_size: tuple[int, int] = (320, 320),
    ) -> tuple[np.ndarray, np.ndarray]:
        """Return (detections[N,5], landmarks[N,5,2]) in original image space."""
        if image is None or image.size == 0:
            return np.zeros((0, 5), dtype=np.float32), np.zeros((0, 5, 2), dtype=np.float32)
        height, width = image.shape[:2]
        input_w, input_h = input_size
        image_ratio = float(height) / float(width)
        model_ratio = float(input_h) / float(input_w)
        if image_ratio > model_ratio:
            new_h = input_h
            new_w = max(1, int(round(new_h / image_ratio)))
        else:
            new_w = input_w
            new_h = max(1, int(round(new_w * image_ratio)))
        scale = float(new_h) / float(height)
        resized = cv2.resize(image, (new_w, new_h))
        canvas = np.zeros((input_h, input_w, 3), dtype=np.uint8)
        canvas[:new_h, :new_w] = resized
        scores_list, boxes_list, kps_list = self._forward(canvas, det_thresh)
        if not boxes_list:
            return np.zeros((0, 5), dtype=np.float32), np.zeros((0, 5, 2), dtype=np.float32)
        scores = np.concatenate(scores_list, axis=0)
        boxes = np.concatenate(boxes_list, axis=0) / scale
        kps = np.concatenate(kps_list, axis=0) / scale if self.use_kps else None
        order = scores.argsort()[::-1]
        boxes = boxes[order]
        scores = scores[order]
        if kps is not None:
            kps = kps[order]
        detections = np.concatenate([boxes.astype(np.float32), scores[:, None].astype(np.float32)], axis=1)
        keep = _greedy_nms(detections, self.nms_thresh)
        detections = detections[keep]
        if kps is not None:
            kps = kps[keep]
        else:
            kps = np.zeros((detections.shape[0], 5, 2), dtype=np.float32)
        return detections, kps.astype(np.float32)


def _patch_std(gray: np.ndarray, x: float, y: float, radius: int) -> float:
    height, width = gray.shape[:2]
    cx = int(round(x))
    cy = int(round(y))
    r = max(2, int(radius))
    x0 = max(0, cx - r)
    y0 = max(0, cy - r)
    x1 = min(width, cx + r + 1)
    y1 = min(height, cy + r + 1)
    if x1 <= x0 or y1 <= y0:
        return 0.0
    patch = gray[y0:y1, x0:x1].astype(np.float32)
    return float(np.std(patch))


def _face_occlusion_suspected(gray: np.ndarray, kps: np.ndarray, aligned_face: np.ndarray) -> bool:
    eye_distance = float(np.linalg.norm(kps[1] - kps[0]))
    mouth_span = float(np.linalg.norm(kps[4] - kps[3]))
    eye_r = int(np.clip(eye_distance * 0.18, 5, 48))
    mouth_r = int(np.clip(mouth_span * 0.12, 4, 36))
    left_eye = _patch_std(gray, kps[0][0], kps[0][1], eye_r)
    right_eye = _patch_std(gray, kps[1][0], kps[1][1], eye_r)
    left_mouth = _patch_std(gray, kps[3][0], kps[3][1], mouth_r)
    right_mouth = _patch_std(gray, kps[4][0], kps[4][1], mouth_r)
    for left, right in ((left_eye, right_eye), (left_mouth, right_mouth)):
        larger = max(left, right)
        smaller = min(left, right)
        if larger < 2.0:
            return True
        if larger >= 6.0 and smaller / larger < 0.36:
            return True
    # Aligned crop symmetry: a half-face/occluded input loses edge structure on
    # one side even when the detector still returns plausible landmarks.
    aligned_gray = cv2.cvtColor(aligned_face, cv2.COLOR_BGR2GRAY)
    edges = cv2.Canny(aligned_gray, 50, 120)
    left_density = float(np.mean(edges[:, : edges.shape[1] // 2] > 0))
    right_density = float(np.mean(edges[:, edges.shape[1] // 2 :] > 0))
    larger_density = max(left_density, right_density)
    smaller_density = min(left_density, right_density)
    if larger_density >= 0.02 and (smaller_density / larger_density) < 0.56:
        return True
    return False


def precheck_face(image: np.ndarray, detections: np.ndarray, keypoints: np.ndarray) -> dict[str, Any]:
    """Apply the product face gate before loading Wav2Lip/mel."""
    faces = int(detections.shape[0]) if detections is not None else 0
    result: dict[str, Any] = {
        "ok": False,
        "faces": faces,
        "reason": None,
        "detail": None,
    }
    if faces == 0:
        result["reason"] = "no_face"
        result["detail"] = "未检测到人脸"
        return result
    if faces > 1:
        result["reason"] = "multiple_faces"
        result["detail"] = f"检测到 {faces} 张人脸，需要恰好 1 张正脸"
        return result
    det = detections[0]
    score = float(det[4])
    bbox = [float(det[0]), float(det[1]), float(det[2]), float(det[3])]
    kps = np.asarray(keypoints[0], dtype=np.float32)
    result.update({"score": score, "bbox": bbox})
    if kps.shape != (5, 2) or not np.isfinite(kps).all():
        result["reason"] = "tilted_or_side_face"
        result["detail"] = "人脸关键点不完整"
        return result
    eye_vec = kps[1] - kps[0]
    eye_distance = float(np.linalg.norm(eye_vec))
    mouth_vec = kps[4] - kps[3]
    mouth_span = float(np.linalg.norm(mouth_vec))
    eye_angle = abs(math.degrees(math.atan2(float(eye_vec[1]), float(eye_vec[0]))))
    result.update(
        {
            "eyeAngleDeg": round(eye_angle, 3),
            "mouthSpanPx": round(mouth_span, 2),
        }
    )
    height, width = image.shape[:2]
    box_w = float(max(0.0, det[2] - det[0]))
    box_h = float(max(0.0, det[3] - det[1]))
    if score < 0.5:
        result["reason"] = "low_face_score"
        result["detail"] = f"人脸检测置信度 {score:.3f} < 0.5"
        return result
    if eye_distance < 1e-3 or mouth_span < 1e-3:
        result["reason"] = "face_too_small"
        result["detail"] = "眼睛或嘴部关键点跨度过小"
        return result
    if eye_angle > 15.0:
        result["reason"] = "tilted_or_side_face"
        result["detail"] = f"双眼连线倾角 {eye_angle:.1f}° > 15°"
        return result
    min_face_w = max(24.0, 0.08 * width)
    min_face_h = max(24.0, 0.08 * height)
    if (
        box_w < min_face_w
        or box_h < min_face_h
        or eye_distance < max(10.0, 0.025 * width)
        or mouth_span < max(8.0, 0.02 * width)
    ):
        result["reason"] = "face_too_small"
        result["detail"] = f"人脸或关键点尺寸过小（框 {box_w:.0f}x{box_h:.0f}，画面 {width}x{height}）"
        return result
    gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
    aligned_face, _ = align_face(image, kps, size=256, scale=1.4)
    if _face_occlusion_suspected(gray, kps, aligned_face):
        result["reason"] = "tilted_or_side_face"
        result["detail"] = "半脸/遮挡或侧脸：左右眼或嘴角区域纹理显著不对称"
        return result
    result["ok"] = True
    return result


def align_face(
    image: np.ndarray,
    landmarks: np.ndarray,
    size: int = 256,
    scale: float = 1.4,
) -> tuple[np.ndarray, np.ndarray]:
    """Warp the head around the 5-point landmarks into an upright crop."""
    pts = np.asarray(landmarks, dtype=np.float32).reshape((5, 2))
    center = np.mean(pts, axis=0)
    scaled = center + (pts - center) * float(scale)
    template = _TEMPLATE_256 * (float(size) / 256.0)
    matrix = None
    try:
        matrix = cv2.estimateAffinePartial2D(
            scaled.astype(np.float32),
            template.astype(np.float32),
            method=cv2.RANSAC,
            ransacReprojThreshold=100.0,
            maxIters=2000,
            confidence=0.99,
        )[0]
    except Exception:
        matrix = None
    if matrix is None:
        try:
            matrix = cv2.estimateAffine2D(
                scaled.astype(np.float32),
                template.astype(np.float32),
                method=cv2.LMEDS,
            )[0]
        except Exception:
            matrix = None
    if matrix is None:
        try:
            matrix = cv2.getAffineTransform(scaled[:3].astype(np.float32), template[:3].astype(np.float32))
        except Exception:
            matrix = np.array([[1.0, 0.0, 0.0], [0.0, 1.0, 0.0]], dtype=np.float32)
    matrix = np.asarray(matrix, dtype=np.float32)
    warped = cv2.warpAffine(
        image,
        matrix,
        (int(size), int(size)),
        flags=cv2.INTER_LINEAR,
        borderMode=cv2.BORDER_REPLICATE,
    )
    return warped, matrix


def _preemphasis(samples: np.ndarray, coefficient: float) -> np.ndarray:
    if samples.size == 0:
        return samples.astype(np.float32)
    result = samples.astype(np.float32).copy()
    result[1:] = samples[1:] - coefficient * samples[:-1]
    return result


def compute_mel_chunks(
    wav16k: np.ndarray,
    fps: float = 25.0,
    step_size: int = MEL_CONFIG["mel_step_size"],
) -> np.ndarray:
    """Compute normalized 80x16 mel chunks shaped (chunks, 80, 16, 1)."""
    import librosa

    wav = np.asarray(wav16k, dtype=np.float32).reshape(-1)
    if wav.size == 0:
        wav = np.zeros(int(MEL_CONFIG["sample_rate"] * 0.2), dtype=np.float32)
    emphasized = _preemphasis(wav, float(MEL_CONFIG["preemphasis"]))
    stft = librosa.stft(
        emphasized,
        n_fft=int(MEL_CONFIG["n_fft"]),
        hop_length=int(MEL_CONFIG["hop_length"]),
        win_length=int(MEL_CONFIG["win_length"]),
    )
    basis = librosa.filters.mel(
        sr=int(MEL_CONFIG["sample_rate"]),
        n_fft=int(MEL_CONFIG["n_fft"]),
        n_mels=int(MEL_CONFIG["n_mels"]),
        fmin=float(MEL_CONFIG["fmin"]),
        fmax=float(MEL_CONFIG["fmax"]),
    )
    magnitude = np.dot(basis, np.abs(stft))
    min_level = float(10.0 ** (float(MEL_CONFIG["min_level_db"]) / 20.0))
    db = 20.0 * np.log10(np.maximum(min_level, magnitude)) - float(MEL_CONFIG["ref_level_db"])
    low = float(MEL_CONFIG["min_level_db"])
    high = float(MEL_CONFIG["max_abs_value"])
    normalized = (2.0 * high) * ((db - low) / (-low)) - high
    normalized = np.clip(normalized, -high, high).astype(np.float32)

    frames = normalized.shape[1]
    if frames < step_size:
        normalized = np.pad(normalized, ((0, 0), (0, step_size - frames)), mode="edge")
        frames = step_size
    frames_per_second = float(MEL_CONFIG["sample_rate"]) / float(MEL_CONFIG["hop_length"])
    multiplier = frames_per_second / float(fps)
    chunks: list[np.ndarray] = []
    index = 0
    while True:
        start = int(index * multiplier)
        end = start + step_size
        if end > frames:
            chunks.append(normalized[:, frames - step_size : frames])
            break
        chunks.append(normalized[:, start:end])
        index += 1
        if index > 200_000:  # guard against pathological fps values
            break
    stacked = np.stack(chunks, axis=0)[..., None]
    return stacked.astype(np.float32)


def create_inference_session(model_path: str) -> Any:
    import onnxruntime

    options = onnxruntime.SessionOptions()
    options.log_severity_level = 3
    options.graph_optimization_level = onnxruntime.GraphOptimizationLevel.ORT_ENABLE_ALL
    return onnxruntime.InferenceSession(
        model_path,
        sess_options=options,
        providers=["CPUExecutionProvider"],
    )


def _paste_window(face_mode: int = 0, pads: int = 4) -> tuple[int, int, int, int]:
    """Aligned 256x256 paste-back window as (top, bottom, left, right).

    ``pads`` shifts the lower-face crop vertically (-15..15) and ``face_mode``
    selects the portrait (0: 132px wide) or square (1: 172px wide) crop. The
    model input crop and every paste-back path share this single geometry.
    """
    pad_y = max(-15, min(int(pads), 15))
    top = 65 - pad_y
    bottom = 241 - pad_y
    if int(face_mode) == 0:
        left, right = 62, 194
    else:
        left, right = 42, 214
    return top, bottom, left, right


def _sub_face_from_aligned(aligned_face: np.ndarray, face_mode: int, pads: int, img_size: int = 96) -> np.ndarray:
    top, bottom, left, right = _paste_window(face_mode, pads)
    cropped = aligned_face[top:bottom, left:right]
    return cv2.resize(cropped, (img_size, img_size))


def sub_face_for(alignment: np.ndarray, face_mode: int = 0, pads: int = 4, img_size: int = 96) -> np.ndarray:
    return _sub_face_from_aligned(alignment, face_mode, pads, img_size)


def match_source_chroma(predicted_bgr: np.ndarray, source_bgr: np.ndarray) -> np.ndarray:
    """Keep predicted luminance/motion, replace Cr/Cb with the source face chroma."""
    pred_ycc = cv2.cvtColor(predicted_bgr, cv2.COLOR_BGR2YCrCb)
    src_ycc = cv2.cvtColor(source_bgr, cv2.COLOR_BGR2YCrCb)
    pred_ycc[:, :, 1] = src_ycc[:, :, 1]
    pred_ycc[:, :, 2] = src_ycc[:, :, 2]
    return cv2.cvtColor(pred_ycc, cv2.COLOR_YCrCb2BGR)


def run_wav2lip(
    session: Any,
    sub_faces: Any,
    mel_chunks: np.ndarray,
    img_size: int = 96,
    on_progress: Any | None = None,
) -> list[np.ndarray]:
    """Run per-chunk Wav2Lip inference and return 96x96 BGR frames.

    Input contract (matches upstream inference_onnxModel.py): 6-channel BGR in
    [0, 1] with channels 0..2 = masked face (lower half zeroed) and channels
    3..5 = full face; output is BGR in [0, 1]. Empirically the deployed ONNX
    weights produce purple/yellow-green chroma bias in generated mouth/chin
    (upstream baseline frames show the same when the mouth opens), so generated
    luminance/motion is kept while chroma is taken from the source aligned face.
    """
    inputs = session.get_inputs()
    input_names = [item.name for item in inputs]
    mel_name = "mel_spectrogram" if "mel_spectrogram" in input_names else None
    video_name = "video_frames" if "video_frames" in input_names else None
    if mel_name is None or video_name is None:
        if len(input_names) == 2:
            # Fallback for re-exported models with renamed inputs: identify by
            # the expected channel counts (6 image channels vs 1 mel channel).
            for item in inputs:
                shape = list(item.shape)
                if len(shape) == 4 and shape[1] in (6, "6"):
                    video_name = item.name
                elif len(shape) == 4:
                    mel_name = item.name
        if mel_name is None or video_name is None:
            raise RuntimeError(f"unexpected Wav2Lip ONNX inputs: {input_names}")

    faces = np.asarray(sub_faces)
    if faces.ndim == 3:
        faces = faces[None, ...]
    mels = np.asarray(mel_chunks)
    if mels.ndim == 3:
        mels = mels[..., None]
    frames: list[np.ndarray] = []
    for index in range(mels.shape[0]):
        face = faces[0] if faces.shape[0] == 1 else faces[index % faces.shape[0]]
        # Upstream contract: masked face first (lower half zeroed), full face second, BGR.
        masked = face.copy()
        masked[img_size // 2 :, :, :] = 0
        video_batch = np.concatenate([masked, face], axis=2).astype(np.float32) / 255.0
        video_tensor = np.transpose(video_batch, (2, 0, 1))[None, ...]
        mel_chunk = np.asarray(mels[index], dtype=np.float32).reshape(
            (1, 1, int(MEL_CONFIG["n_mels"]), int(MEL_CONFIG["mel_step_size"]))
        )
        prediction = session.run(None, {mel_name: mel_chunk, video_name: video_tensor})[0]
        array = np.asarray(prediction)
        if array.ndim == 4:
            array = array[0]
        if array.shape[0] == 3:
            frame = np.transpose(array, (1, 2, 0))
        else:
            frame = array
        frame = np.clip(frame * 255.0, 0.0, 255.0).astype(np.uint8)
        if frame.shape[0] != img_size or frame.shape[1] != img_size:
            frame = cv2.resize(frame, (img_size, img_size))
        frame = match_source_chroma(frame, face)
        frames.append(frame)
        if on_progress is not None:
            on_progress(index + 1, int(mels.shape[0]))
    return frames


def build_blend_masks(pads: int = 4) -> tuple[np.ndarray, np.ndarray]:
    pad_y = max(-15, min(int(pads), 15))
    static_mask = np.zeros((224, 224), dtype=np.uint8)
    cv2.ellipse(static_mask, (112, 162), (62, 54), 0, 0, 360, 255, -1)
    cv2.ellipse(static_mask, (112, 122), (46, 23), 0, 0, 360, 0, -1)
    static_mask = cv2.resize(static_mask, (256, 256))
    cv2.rectangle(static_mask, (0, 246), (246, 246), 0, -1)
    static_blur = cv2.GaussianBlur(static_mask.astype(np.float32), (19, 19), 0.0)
    static_rgb = np.repeat((static_blur / 255.0)[:, :, None], 3, axis=2).astype(np.float32)

    sub_mask = np.zeros((256, 256), dtype=np.uint8)
    cv2.rectangle(sub_mask, (42, 65 - pad_y), (214, 249), 255, -1)
    sub_blur = cv2.GaussianBlur(sub_mask.astype(np.float32), (29, 29), 0.0)
    sub_rgb = np.repeat((sub_blur / 255.0)[:, :, None], 3, axis=2).astype(np.float32)
    return static_rgb, sub_rgb


def blend_frame(
    base_frame: np.ndarray,
    aligned_face: np.ndarray,
    predicted_face: np.ndarray,
    matrix: np.ndarray,
    static_mask: np.ndarray,
    sub_mask: np.ndarray,
    face_mode: int = 0,
    pads: int = 4,
) -> np.ndarray:
    top, bottom, left, right = _paste_window(face_mode, pads)
    resized = cv2.resize(predicted_face, (right - left, bottom - top))
    pasted = aligned_face.copy()
    pasted[top:bottom, left:right] = resized
    blended_aligned = (
        sub_mask * pasted.astype(np.float32)
        + (1.0 - sub_mask) * aligned_face.astype(np.float32)
    )
    blended_aligned = np.clip(blended_aligned, 0.0, 255.0).astype(np.uint8)
    inverse = cv2.invertAffineTransform(matrix)
    height, width = base_frame.shape[:2]
    dealigned = cv2.warpAffine(blended_aligned, inverse, (width, height))
    full_mask = cv2.warpAffine(static_mask, inverse, (width, height))
    output = (
        full_mask * dealigned.astype(np.float32)
        + (1.0 - full_mask) * base_frame.astype(np.float32)
    )
    return np.clip(output, 0.0, 255.0).astype(np.uint8)


# Quality preset for the mouth-focused composite (CPU, no new dependencies).
# The Wav2Lip 96x96 generator is intentionally low resolution; the legacy
# paste-back replaced almost the whole lower face with that 96px prediction,
# which blurred skin, stubble, glasses rims and teeth. The preset keeps the
# generated mouth motion but:
#   * transfers high-frequency luminance detail from the source face where the
#     model did not change the pixel (closed lips/cheeks/chin);
#   * sharpens the generated luminance slightly to offset the 96->132 upscale;
#   * restricts paste-back to a feathered mouth/chin ellipse so the rest of the
#     aligned face stays source-sharp;
#   * light temporal blending on near-static mouth frames to suppress shimmer.
ENHANCE_CONFIG = {
    "detail_strength": 0.9,
    "detail_sigma": 1.4,
    "detail_gate": 26.0,
    "sharpen_amount": 0.32,
    "sharpen_sigma": 1.0,
    # Tightened mouth/chin ellipse anchored on the 5-point template mouth
    # (the old (54, 42) ellipse at (128, 188) reached deep into the left-cheek
    # ROI). The horizontal axis scales with the face_mode crop width.
    "mask_center": (128, 192),
    "mask_axes": (44, 28),
    "mask_blur": 5.0,
    "mask_ref_crop_width": 132.0,
    # Gamma on the warped lower-face full_mask for the enhanced path only.
    # 1.0 keeps the legacy blend; lifting it reduces sharp base-frame leakage
    # through the feathered outer lower face (cheek Laplacian spill).
    "full_mask_gamma": 0.6,
    "post_sharpen_amount": 0.55,
    "post_sharpen_sigma": 1.2,
    "temporal_strength": 0.25,
    "temporal_gate": 3.0,
}


def _source_detail_cache(source_bgr: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    src = np.asarray(source_bgr, dtype=np.float32)
    src_ycc = cv2.cvtColor(src, cv2.COLOR_BGR2YCrCb)
    y_src = src_ycc[:, :, 0]
    detail = y_src - cv2.GaussianBlur(y_src, (0, 0), float(ENHANCE_CONFIG["detail_sigma"]))
    return src_ycc, detail


def enhance_prediction(
    predicted_bgr: np.ndarray,
    source_bgr: np.ndarray,
    source_cache: tuple[np.ndarray, np.ndarray] | None = None,
) -> np.ndarray:
    """Restore source luminance detail + crispness on a 96x96 prediction.

    Keeps predicted motion (Y differences dominate when the mouth opens) and
    the already source-matched chroma. High-frequency source detail is gated
    out where the model changed the luminance strongly (open mouth / teeth), so
    closed-mouth lip texture is not ghosted over an open mouth.
    """
    pred = np.asarray(predicted_bgr, dtype=np.float32)
    src_ycc, detail = source_cache if source_cache is not None else _source_detail_cache(source_bgr)
    pred_ycc = cv2.cvtColor(pred, cv2.COLOR_BGR2YCrCb)
    y_pred = pred_ycc[:, :, 0]
    y_src = src_ycc[:, :, 0]
    cfg = ENHANCE_CONFIG
    delta = np.abs(y_pred - y_src)
    gate = np.exp(-((delta / float(cfg["detail_gate"])) ** 2))
    y_out = y_pred + float(cfg["detail_strength"]) * gate * detail
    blur = cv2.GaussianBlur(y_out, (0, 0), float(cfg["sharpen_sigma"]))
    y_out = y_out + float(cfg["sharpen_amount"]) * (y_out - blur)
    pred_ycc[:, :, 0] = np.clip(y_out, 0.0, 255.0)
    # Chroma stays source-matched from run_wav2lip (and is re-anchored here so
    # direct callers cannot introduce the upstream purple/green cast).
    pred_ycc[:, :, 1] = src_ycc[:, :, 1]
    pred_ycc[:, :, 2] = src_ycc[:, :, 2]
    return np.clip(cv2.cvtColor(pred_ycc, cv2.COLOR_YCrCb2BGR), 0.0, 255.0).astype(np.uint8)


def _mouth_mask_geometry(face_mode: int = 0) -> tuple[tuple[int, int], int, int]:
    """(center, ax, ay) of the aligned mouth ellipse for a face_mode.

    The horizontal half-axis scales with the paste-back crop width so portrait
    (132px) and square (172px) crops keep the same covered fraction.
    """
    cfg = ENHANCE_CONFIG
    _, _, left, right = _paste_window(face_mode, 0)
    ax, ay = cfg["mask_axes"]
    ref_width = float(cfg.get("mask_ref_crop_width", 132.0))
    if ref_width > 0:
        ax = float(ax) * float(right - left) / ref_width
    center = tuple(int(v) for v in cfg["mask_center"])
    return center, int(round(float(ax))), int(round(float(ay)))


def build_mouth_mask(face_mode: int = 0, pads: int = 4) -> np.ndarray:
    """Feathered mouth/chin ellipse in aligned 256x256 coordinates (float 0..1).

    The ellipse stays anchored to the template mouth/chin in aligned space;
    its horizontal half-axis scales with the paste-back crop width selected by
    ``face_mode`` (portrait 132px vs square 172px), and the result is clipped
    (soft 2px window edge) to the actual paste-back window for ``(face_mode, pads)``
    so the enhanced blend never post-sharpens source pixels the model did not
    generate. Default ``(0, 4)`` is the tuned production configuration.
    """
    cfg = ENHANCE_CONFIG
    mask = np.zeros((256, 256), dtype=np.uint8)
    center, ax, ay = _mouth_mask_geometry(face_mode)
    top, bottom, left, right = _paste_window(face_mode, pads)
    cv2.ellipse(mask, center, (ax, ay), 0, 0, 360, 255, -1)
    blurred = cv2.GaussianBlur(mask.astype(np.float32), (0, 0), float(cfg["mask_blur"]))
    peak = float(blurred.max())
    if peak > 0:
        blurred = blurred / peak
    binary = np.zeros((256, 256), dtype=np.float32)
    binary[top:bottom, left:right] = 1.0
    soft = cv2.GaussianBlur(binary, (0, 0), 2.0) * binary
    blurred = blurred * soft
    peak = float(blurred.max())
    if peak > 0:
        blurred = blurred / peak
    return blurred.astype(np.float32)


def blend_frame_enhanced(
    base_frame: np.ndarray,
    aligned_face: np.ndarray,
    predicted_face: np.ndarray,
    inverse_matrix: np.ndarray,
    full_mask: np.ndarray,
    base_float: np.ndarray,
    mouth_mask: np.ndarray,
    source_cache: tuple[np.ndarray, np.ndarray] | None = None,
    face_mode: int = 0,
    pads: int = 4,
    prev_enhanced: np.ndarray | None = None,
) -> tuple[np.ndarray, np.ndarray]:
    """Enhanced paste-back; returns (uint8 frame, enhanced 96x96 for temporal state)."""
    if source_cache is not None:
        source_sub = source_cache[0]
    else:
        source_sub = sub_face_for(aligned_face, face_mode=face_mode, pads=pads, img_size=96)
    enhanced = enhance_prediction(predicted_face, source_sub, source_cache)
    cfg = ENHANCE_CONFIG
    if prev_enhanced is not None:
        cur = enhanced.astype(np.float32)
        prev = prev_enhanced.astype(np.float32)
        motion = float(np.mean(np.abs(cur[48:] - prev[48:])))
        if motion < float(cfg["temporal_gate"]):
            s = float(cfg["temporal_strength"])
            enhanced = np.clip(cur * (1.0 - s) + prev * s, 0.0, 255.0).astype(np.uint8)
    top, bottom, left, right = _paste_window(face_mode, pads)
    resized = cv2.resize(enhanced, (right - left, bottom - top), interpolation=cv2.INTER_CUBIC)
    pasted = aligned_face.copy()
    pasted[top:bottom, left:right] = resized
    # Only the feathered mouth ellipse changes; blur/sharpen its local box.
    (cx, cy), ax, ay = _mouth_mask_geometry(face_mode)
    margin = int(math.ceil(float(cfg["mask_blur"]) * 3.0))
    x0 = max(0, cx - ax - margin)
    x1 = min(256, cx + ax + margin + 1)
    y0 = max(0, cy - ay - margin)
    y1 = min(256, cy + ay + margin + 1)
    blended_aligned = aligned_face.copy()
    mask = mouth_mask[y0:y1, x0:x1, None]
    crop_src = aligned_face[y0:y1, x0:x1].astype(np.float32)
    crop = mask * pasted[y0:y1, x0:x1].astype(np.float32) + (1.0 - mask) * crop_src
    if float(cfg["post_sharpen_amount"]) > 0:
        blurred = cv2.GaussianBlur(crop, (0, 0), float(cfg["post_sharpen_sigma"]))
        crop = crop + float(cfg["post_sharpen_amount"]) * (crop - blurred) * mask
    blended_aligned[y0:y1, x0:x1] = np.clip(crop, 0.0, 255.0).astype(np.uint8)
    dealigned = cv2.warpAffine(
        blended_aligned,
        inverse_matrix,
        (base_frame.shape[1], base_frame.shape[0]),
    )
    output = (full_mask[:, :, None] if full_mask.ndim == 2 else full_mask) * dealigned.astype(np.float32) + (1.0 - (full_mask[:, :, None] if full_mask.ndim == 2 else full_mask)) * base_float
    return np.clip(output, 0.0, 255.0).astype(np.uint8), enhanced


def blend_frames(
    base_frame: np.ndarray,
    aligned_face: np.ndarray,
    predictions: list[np.ndarray],
    matrix: np.ndarray,
    face_mode: int = 0,
    pads: int = 4,
    enhance: bool = True,
):
    """Yield blended full-size frames for each predicted 96x96 face.

    ``enhance=False`` keeps the legacy full-lower-face paste path (used for
    A/B evidence and reproducible cache comparisons).
    """
    static_mask, sub_mask = build_blend_masks(pads)
    if not enhance:
        for predicted in predictions:
            yield blend_frame(
                base_frame,
                aligned_face,
                predicted,
                matrix,
                static_mask,
                sub_mask,
                face_mode=face_mode,
                pads=pads,
            )
        return
    inverse = cv2.invertAffineTransform(matrix)
    warped_mask = cv2.warpAffine(static_mask, inverse, (base_frame.shape[1], base_frame.shape[0]))
    full_mask = warped_mask[:, :, 0].astype(np.float32) if warped_mask.ndim == 3 else warped_mask.astype(np.float32)
    gamma = float(ENHANCE_CONFIG.get("full_mask_gamma", 1.0))
    if gamma != 1.0:
        full_mask = np.power(np.clip(full_mask, 0.0, 1.0), gamma)
    base_float = base_frame.astype(np.float32)
    mouth_mask = build_mouth_mask(face_mode=face_mode, pads=pads)
    source_sub = sub_face_for(aligned_face, face_mode=face_mode, pads=pads, img_size=96)
    source_cache = _source_detail_cache(source_sub)
    prev = None
    for predicted in predictions:
        frame, enhanced = blend_frame_enhanced(
            base_frame,
            aligned_face,
            predicted,
            inverse,
            full_mask,
            base_float,
            mouth_mask,
            source_cache=source_cache,
            face_mode=face_mode,
            pads=pads,
            prev_enhanced=prev,
        )
        prev = enhanced
        yield frame
