"use client";

import { useCallback, useEffect, useRef, useState } from "react";

type Props = {
  onClose: () => void;
};

type OcrRegion = {
  bbox: number[][];
  text: string;
  confidence: number;
};

type DetectionResult = {
  detected_text: string;
  answer: string;
  ocr_regions?: OcrRegion[];
  image_width?: number;
  image_height?: number;
};

type RuntimeConfig = {
  camera_scan_interval_ms?: number;
  camera_jpeg_quality?: number;
};

export default function CameraView({ onClose }: Props) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const [cameraActive, setCameraActive] = useState(false);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<DetectionResult | null>(null);
  const [overlayText, setOverlayText] = useState("");
  const [runtimeConfig, setRuntimeConfig] = useState<RuntimeConfig>({
    camera_scan_interval_ms: 3500,
    camera_jpeg_quality: 0.72,
  });
  const loadingRef = useRef(false);

  const getRegionStyle = (region: OcrRegion, imageWidth?: number, imageHeight?: number) => {
    if (!imageWidth || !imageHeight || region.bbox.length < 4) {
      return undefined;
    }

    const xs = region.bbox.map((point) => point[0]);
    const ys = region.bbox.map((point) => point[1]);
    const left = Math.min(...xs);
    const top = Math.min(...ys);
    const width = Math.max(...xs) - left;
    const height = Math.max(...ys) - top;

    return {
      left: `${(left / imageWidth) * 100}%`,
      top: `${(top / imageHeight) * 100}%`,
      width: `${(width / imageWidth) * 100}%`,
      height: `${(height / imageHeight) * 100}%`,
    };
  };

  const ocrRegions = (result?.ocr_regions || [])
    .filter((region) => region.confidence >= 0.12)
    .slice(0, 10);

  // -----------------------------
  // START CAMERA
  // -----------------------------
  const startCamera = useCallback(async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          width: 1280,
          height: 720,
          facingMode: "environment",
        },
        audio: false,
      });

      if (videoRef.current) {
        videoRef.current.srcObject = stream;

        videoRef.current.onloadedmetadata = async () => {
          try {
            await videoRef.current?.play();
          } catch (err) {
            console.error("Play error:", err);
          }
        };
      }

      streamRef.current = stream;
      setCameraActive(true);
    } catch (err) {
      console.error("Camera error:", err);
      alert(
        "Could not access camera.\n\nClose Zoom/Meet/OBS and allow browser permissions.",
      );
    }
  }, []);

  // -----------------------------
  // STOP CAMERA
  // -----------------------------
  const stopCamera = useCallback(() => {
    streamRef.current?.getTracks().forEach((track) => track.stop());

    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }

    setCameraActive(false);
  }, []);

  // -----------------------------
  // CAPTURE FRAME
  // -----------------------------
  const captureFrame = useCallback(async () => {
    if (!videoRef.current || !canvasRef.current) return;
    if (loadingRef.current) return;

    loadingRef.current = true;
    setLoading(true);

    try {
      const video = videoRef.current;
      const canvas = canvasRef.current;

      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;

      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

      const blob: Blob | null = await new Promise((resolve) => {
        canvas.toBlob(
          resolve,
          "image/jpeg",
          runtimeConfig.camera_jpeg_quality || 0.72,
        );
      });

      if (!blob) return;

      const formData = new FormData();
      formData.append("file", blob, "frame.jpg");

      const response = await fetch(
        "http://127.0.0.1:8000/scan-scene",
        {
          method: "POST",
          body: formData,
        },
      );

      const data = await response.json();
      setResult(data);

      if (data.detected_text) {
        setOverlayText(data.detected_text);
      } else {
        setOverlayText("");
      }
    } catch (err) {
      console.error(err);
    } finally {
      loadingRef.current = false;
      setLoading(false);
    }
  }, [runtimeConfig.camera_jpeg_quality]);

  // -----------------------------
  // CAMERA LIFECYCLE
  // -----------------------------
  useEffect(() => {
    const loadRuntimeConfig = async () => {
      try {
        const response = await fetch("http://127.0.0.1:8000/config");
        const data = await response.json();
        setRuntimeConfig(data);
      } catch (err) {
        console.error("Config load error:", err);
      }
    };

    loadRuntimeConfig();
    const timer = window.setTimeout(() => {
      startCamera();
    }, 0);

    return () => {
      window.clearTimeout(timer);
      stopCamera();
    };
  }, [startCamera, stopCamera]);

  useEffect(() => {
    const interval = setInterval(() => {
      captureFrame();
    }, runtimeConfig.camera_scan_interval_ms || 3500);

    return () => {
      clearInterval(interval);
    };
  }, [captureFrame, runtimeConfig.camera_scan_interval_ms]);

  return (
    <>
      <style>{`
        /* ═══════════════════════════════════════════
           CAMERA VIEW — VisionOS Theme
           ═══════════════════════════════════════════ */

        .cam-shell {
          width: 100%;
          display: flex;
          flex-direction: column;
          gap: 16px;
          animation: floatIn 0.5s cubic-bezier(0.16, 1, 0.3, 1);
        }

        @keyframes floatIn {
          from {
            opacity: 0;
            transform: translateY(20px) scale(0.97);
          }
          to {
            opacity: 1;
            transform: translateY(0) scale(1);
          }
        }

        @keyframes camFadeIn {
          from {
            opacity: 0;
            transform: translateY(8px);
          }
          to {
            opacity: 1;
            transform: translateY(0);
          }
        }

        @keyframes camScanLine {
          0% { top: 0%; }
          100% { top: 100%; }
        }

        @keyframes camPulse {
          0%, 100% { opacity: 0.5; transform: scale(1); }
          50% { opacity: 1; transform: scale(1.03); }
        }

        @keyframes camRegionPulse {
          0%, 100% { box-shadow: 0 0 0 rgba(52, 211, 153, 0), inset 0 0 18px rgba(52, 211, 153, 0.08); }
          50% { box-shadow: 0 0 24px rgba(52, 211, 153, 0.28), inset 0 0 24px rgba(52, 211, 153, 0.14); }
        }

        @keyframes camStarPop {
          0%, 100% { transform: rotate(18deg) scale(0.9); opacity: 0.75; }
          50% { transform: rotate(18deg) scale(1.15); opacity: 1; }
        }

        /* ── Top Bar ── */
        .cam-topbar {
          display: flex;
          gap: 10px;
          align-items: center;
        }

        .cam-btn {
          padding: 10px 20px;
          border-radius: 16px;
          border: 1px solid rgba(255, 255, 255, 0.07);
          font-family: 'Inter', sans-serif;
          font-size: 0.82rem;
          font-weight: 500;
          cursor: pointer;
          transition: all 0.3s cubic-bezier(0.16, 1, 0.3, 1);
          backdrop-filter: blur(40px) saturate(180%);
          display: flex;
          align-items: center;
          gap: 8px;
        }

        .cam-btn:hover {
          transform: translateY(-1px);
        }

        .cam-btn--close {
          background: rgba(248, 113, 113, 0.1);
          border-color: rgba(248, 113, 113, 0.2);
          color: #f87171;
        }

        .cam-btn--close:hover {
          background: rgba(248, 113, 113, 0.18);
          border-color: rgba(248, 113, 113, 0.35);
          box-shadow: 0 4px 16px rgba(248, 113, 113, 0.1);
        }

        .cam-btn--scan {
          background: rgba(52, 211, 153, 0.1);
          border-color: rgba(52, 211, 153, 0.2);
          color: #34d399;
        }

        .cam-btn--scan:hover {
          background: rgba(52, 211, 153, 0.18);
          border-color: rgba(52, 211, 153, 0.35);
          box-shadow: 0 4px 16px rgba(52, 211, 153, 0.1);
        }

        .cam-btn--scan:disabled {
          opacity: 0.4;
          cursor: not-allowed;
          transform: none;
        }

        .cam-btn svg {
          width: 14px;
          height: 14px;
        }

        /* ── Camera Window ── */
        .cam-window {
          position: relative;
          width: 100%;
          max-width: 1100px;
          border-radius: 24px;
          overflow: hidden;
          background: #000;
          border: 1px solid rgba(255, 255, 255, 0.06);
          box-shadow:
            0 16px 64px rgba(0, 0, 0, 0.5),
            0 0 0 1px rgba(255, 255, 255, 0.04),
            0 0 60px rgba(74, 122, 255, 0.04);
        }

        .cam-video {
          width: 100%;
          height: auto;
          display: block;
          object-fit: cover;
          border-radius: 24px;
        }

        .cam-hidden-canvas {
          display: none;
        }

        /* ── Overlays ── */
        .cam-overlay {
          position: absolute;
          inset: 0;
          pointer-events: none;
          border-radius: 24px;
        }

        .cam-glow {
          position: absolute;
          inset: 0;
          background: radial-gradient(
            circle at center,
            rgba(74, 122, 255, 0.04),
            transparent 60%
          );
          pointer-events: none;
        }

        .cam-scan-line {
          position: absolute;
          width: 100%;
          height: 2px;
          background: linear-gradient(90deg,
            transparent,
            rgba(74, 122, 255, 0.5),
            rgba(139, 92, 246, 0.5),
            transparent
          );
          top: 0;
          animation: camScanLine 2.5s linear infinite;
          box-shadow: 0 0 12px rgba(74, 122, 255, 0.3);
        }

        .cam-reticle {
          position: absolute;
          top: 50%;
          left: 50%;
          transform: translate(-50%, -50%);
          width: 160px;
          height: 160px;
          border: 1px solid rgba(255, 255, 255, 0.15);
          border-radius: 20px;
        }

        .cam-reticle::before,
        .cam-reticle::after {
          content: '';
          position: absolute;
          width: 28px;
          height: 28px;
          border-style: solid;
        }

        .cam-reticle::before {
          top: -1px;
          left: -1px;
          border-width: 2px 0 0 2px;
          border-color: var(--blue-400);
          border-top-left-radius: 14px;
        }

        .cam-reticle::after {
          bottom: -1px;
          right: -1px;
          border-width: 0 2px 2px 0;
          border-color: var(--purple-500);
          border-bottom-right-radius: 14px;
        }

        .cam-ocr-region {
          position: absolute;
          min-width: 32px;
          min-height: 16px;
          border: 2px solid rgba(52, 211, 153, 0.82);
          border-radius: 8px;
          background: rgba(52, 211, 153, 0.08);
          animation: camRegionPulse 2s ease-in-out infinite;
        }

        .cam-ocr-region::before,
        .cam-ocr-region::after {
          content: '';
          position: absolute;
          width: 10px;
          height: 10px;
          border-color: rgba(255, 255, 255, 0.95);
          border-style: solid;
        }

        .cam-ocr-region::before {
          top: -4px;
          left: -4px;
          border-width: 2px 0 0 2px;
          border-top-left-radius: 6px;
        }

        .cam-ocr-region::after {
          right: -4px;
          bottom: -4px;
          border-width: 0 2px 2px 0;
          border-bottom-right-radius: 6px;
        }

        .cam-ocr-region--best {
          border-color: rgba(251, 191, 36, 0.95);
          background: rgba(251, 191, 36, 0.12);
        }

        .cam-ocr-label {
          position: absolute;
          left: 0;
          bottom: calc(100% + 6px);
          max-width: 240px;
          padding: 5px 8px;
          border-radius: 8px;
          background: rgba(0, 0, 0, 0.72);
          border: 1px solid rgba(255, 255, 255, 0.1);
          color: rgba(255, 255, 255, 0.92);
          font-size: 0.68rem;
          line-height: 1.2;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
          backdrop-filter: blur(12px);
        }

        .cam-ocr-confidence {
          color: rgba(52, 211, 153, 0.95);
          margin-left: 6px;
          font-variant-numeric: tabular-nums;
        }

        .cam-ocr-arrow {
          position: absolute;
          left: calc(100% + 7px);
          top: 50%;
          width: 34px;
          height: 2px;
          background: linear-gradient(90deg, rgba(52, 211, 153, 0.9), transparent);
          transform: translateY(-50%);
        }

        .cam-ocr-arrow::after {
          content: '';
          position: absolute;
          right: -1px;
          top: -5px;
          width: 0;
          height: 0;
          border-top: 6px solid transparent;
          border-bottom: 6px solid transparent;
          border-left: 9px solid rgba(52, 211, 153, 0.9);
        }

        .cam-ocr-star {
          position: absolute;
          right: -9px;
          top: -12px;
          width: 18px;
          height: 18px;
          background: #fbbf24;
          clip-path: polygon(50% 0%, 61% 34%, 98% 35%, 68% 56%, 79% 91%, 50% 70%, 21% 91%, 32% 56%, 2% 35%, 39% 34%);
          filter: drop-shadow(0 0 8px rgba(251, 191, 36, 0.65));
          animation: camStarPop 1.8s ease-in-out infinite;
        }

        /* ── HUD Elements ── */
        .cam-hud {
          position: absolute;
          padding: 8px 14px;
          background: rgba(0, 0, 0, 0.55);
          border: 1px solid rgba(255, 255, 255, 0.06);
          border-radius: 12px;
          backdrop-filter: blur(16px);
          font-size: 0.65rem;
          letter-spacing: 0.15em;
          text-transform: uppercase;
          font-weight: 500;
        }

        .cam-hud--tl {
          top: 16px;
          left: 16px;
          color: rgba(255, 255, 255, 0.55);
          display: flex;
          flex-direction: column;
          gap: 2px;
        }

        .cam-hud--tr {
          top: 16px;
          right: 16px;
          color: var(--blue-300);
          border-color: rgba(74, 122, 255, 0.2);
        }

        /* ── Detected Text Overlay ── */
        .cam-detected {
          position: absolute;
          left: 50%;
          top: 80px;
          transform: translateX(-50%);
          min-width: 280px;
          max-width: 65%;
          background: rgba(0, 0, 0, 0.65);
          border: 1px solid rgba(74, 122, 255, 0.2);
          border-radius: 18px;
          padding: 14px 18px;
          backdrop-filter: blur(20px);
          animation: camFadeIn 0.3s ease;
          box-shadow: 0 8px 32px rgba(0, 0, 0, 0.4);
        }

        .cam-detected-label {
          font-size: 0.6rem;
          letter-spacing: 0.15em;
          text-transform: uppercase;
          color: rgba(74, 122, 255, 0.65);
          margin-bottom: 6px;
          font-weight: 500;
        }

        .cam-detected-text {
          color: rgba(255, 255, 255, 0.9);
          font-size: 0.85rem;
          line-height: 1.5;
          word-break: break-word;
        }

        /* ── AI Overlay ── */
        .cam-ai-box {
          position: absolute;
          bottom: 24px;
          left: 50%;
          transform: translateX(-50%);
          width: 82%;
          max-width: 680px;
          background: rgba(0, 0, 0, 0.7);
          border: 1px solid rgba(74, 122, 255, 0.15);
          border-radius: 24px;
          padding: 18px 22px;
          backdrop-filter: blur(24px);
          box-shadow:
            0 16px 48px rgba(0, 0, 0, 0.4),
            0 0 40px rgba(74, 122, 255, 0.04);
          animation: camFadeIn 0.35s ease;
        }

        .cam-ai-label {
          font-size: 0.6rem;
          letter-spacing: 0.15em;
          text-transform: uppercase;
          color: rgba(139, 92, 246, 0.7);
          margin-bottom: 8px;
          font-weight: 500;
        }

        .cam-ai-text {
          color: rgba(255, 255, 255, 0.88);
          font-size: 0.85rem;
          line-height: 1.7;
        }

        /* ── Loading ── */
        .cam-loading {
          position: absolute;
          bottom: 16px;
          left: 16px;
          background: rgba(0, 0, 0, 0.6);
          border: 1px solid rgba(255, 255, 255, 0.06);
          color: rgba(255, 255, 255, 0.75);
          padding: 8px 14px;
          border-radius: 12px;
          font-size: 0.75rem;
          backdrop-filter: blur(16px);
          animation: camPulse 2s ease-in-out infinite;
        }

        /* ── AI Panel Below Camera ── */
        .cam-result-panel {
          background: rgba(255, 255, 255, 0.035);
          border: 1px solid rgba(255, 255, 255, 0.07);
          border-radius: 24px;
          padding: 24px;
          backdrop-filter: blur(40px) saturate(180%);
          color: rgba(255, 255, 255, 0.88);
          line-height: 1.8;
          box-shadow:
            0 8px 32px rgba(0, 0, 0, 0.4),
            0 0 0 1px rgba(255, 255, 255, 0.04);
          animation: camFadeIn 0.4s ease;
        }

        .cam-result-heading {
          font-size: 1.1rem;
          font-weight: 600;
          margin-bottom: 12px;
          background: linear-gradient(135deg, var(--blue-200), var(--purple-300));
          -webkit-background-clip: text;
          -webkit-text-fill-color: transparent;
          background-clip: text;
        }

        .cam-result-sub {
          font-size: 0.75rem;
          color: rgba(255, 255, 255, 0.35);
          margin-bottom: 14px;
        }

        .cam-result-chip {
          display: inline-flex;
          background: rgba(74, 122, 255, 0.08);
          color: var(--blue-300);
          padding: 6px 14px;
          border-radius: 999px;
          font-size: 0.75rem;
          margin-bottom: 16px;
          border: 1px solid rgba(74, 122, 255, 0.15);
        }

        .cam-result-text {
          white-space: pre-wrap;
          font-size: 0.87rem;
          line-height: 1.8;
          font-weight: 300;
        }
      `}</style>

      <div className="cam-shell">
        {/* Top Bar */}
        <div className="cam-topbar">
          <button
            className="cam-btn cam-btn--close"
            onClick={() => {
              stopCamera();
              onClose();
            }}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
            Close Camera
          </button>

          <button
            className="cam-btn cam-btn--scan"
            onClick={captureFrame}
            disabled={loading}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="3" />
              <path d="M12 1v2M12 21v2M4.22 4.22l1.42 1.42M18.36 18.36l1.42 1.42M1 12h2M21 12h2M4.22 19.78l1.42-1.42M18.36 5.64l1.42-1.42" />
            </svg>
            {loading ? "Scanning…" : "Scan Scene"}
          </button>
        </div>

        {/* Camera Window */}
        <div className="cam-window">
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            className="cam-video"
          />

          <canvas
            ref={canvasRef}
            className="cam-hidden-canvas"
          />

          {/* Overlays */}
          <div className="cam-overlay">
            {/* Ambient glow */}
            <div className="cam-glow" />

            {/* Scan line */}
            <div className="cam-scan-line" />

            {/* Reticle */}
            <div className="cam-reticle" />

            {ocrRegions.map((region, index) => {
              const style = getRegionStyle(
                region,
                result?.image_width,
                result?.image_height,
              );

              if (!style) return null;

              const confidence = Math.round(region.confidence * 100);
              const isBest = index === 0 || region.confidence >= 0.65;

              return (
                <div
                  key={`${region.text}-${index}`}
                  className={`cam-ocr-region ${isBest ? "cam-ocr-region--best" : ""}`}
                  style={style}
                >
                  <div className="cam-ocr-label">
                    {region.text}
                    <span className="cam-ocr-confidence">{confidence}%</span>
                  </div>
                  {isBest && <div className="cam-ocr-star" />}
                  {region.confidence >= 0.4 && <div className="cam-ocr-arrow" />}
                </div>
              );
            })}

            {/* HUD - Top Left */}
            <div className="cam-hud cam-hud--tl">
              <div>AR MODE</div>
              <div>LIVE SCAN</div>
            </div>

            {/* HUD - Top Right */}
            <div className="cam-hud cam-hud--tr">
              {cameraActive ? "CAM ACTIVE" : "CAM OFF"}
            </div>

            {/* Detected Text */}
            {overlayText && (
              <div className="cam-detected">
                <div className="cam-detected-label">Detected Text</div>
                <div className="cam-detected-text">{overlayText}</div>
              </div>
            )}

            {/* AI Answer Overlay */}
            {result?.answer && (
              <div className="cam-ai-box">
                <div className="cam-ai-label">AI Analysis</div>
                <div className="cam-ai-text">{result.answer}</div>
              </div>
            )}

            {/* Loading */}
            {loading && (
              <div className="cam-loading">
                Analyzing environment…
              </div>
            )}
          </div>
        </div>

        {/* AI Response Panel */}
        {result && (
          <div className="cam-result-panel">
            <div className="cam-result-heading">AR AI Analysis</div>
            <div className="cam-result-sub">
              Context-aware explanation generated from your uploaded documents.
            </div>

            {result.detected_text && (
              <div className="cam-result-chip">
                Detected: {result.detected_text}
              </div>
            )}

            <div className="cam-result-text">
              {result.answer}
            </div>
          </div>
        )}
      </div>
    </>
  );
}
