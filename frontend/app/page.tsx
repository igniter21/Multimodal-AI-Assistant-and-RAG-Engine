"use client";

import { useState, useRef, useEffect } from "react";
import ReactMarkdown from "react-markdown";
import "katex/dist/katex.min.css";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import CameraView from "./components/cameraView";

type Message = {
  id: string;
  type: "text" | "voice";
  audioUrl?: string;
  question?: string;
  answer: string;
  sources: number[];
};

export default function Home() {
  const [files, setFiles] = useState<File[]>([]);
  const [question, setQuestion] = useState("");
  const [messages, setMessages] = useState<Message[]>([]);
  const [uploading, setUploading] = useState(false);
  const [asking, setAsking] = useState(false);
  const [uploaded, setUploaded] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const chatBottomRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [recording, setRecording] = useState(false);
  const [openAR, setOpenAR] = useState(false);

  const streamRef = useRef<MediaStream | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);

  useEffect(() => {
    chatBottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, asking]);

  useEffect(() => {
    return () => {
      streamRef.current?.getTracks().forEach((track) => track.stop());
    };
  }, []);

  const handleUpload = async () => {
    if (files.length === 0) return;
    setUploading(true);
    const formData = new FormData();
    files.forEach((file) => formData.append("files", file));
    await fetch("http://127.0.0.1:8000/upload", {
      method: "POST",
      body: formData,
    });
    setUploading(false);
    setUploaded(true);
  };

  const handleAsk = async () => {
    if (!uploaded) {
      alert("Please upload and index a PDF first.");
      return;
    }
    if (!question.trim()) return;
    const q = question;
    setQuestion("");
    setAsking(true);
    if (textareaRef.current) textareaRef.current.style.height = "auto";

    const newMessage: Message = {
      id: Date.now().toString(),
      type: "text",
      question: q,
      answer: "",
      sources: [],
    };
    setMessages((prev) => [...prev, newMessage]);

    try {
      const response = await fetch("http://127.0.0.1:8000/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: q, history: messages }),
      });
      const reader = response.body?.getReader();
      if (!reader) return;
      const decoder = new TextDecoder();
      let done = false;
      while (!done) {
        const result = await reader.read();
        done = result.done;
        const chunk = decoder.decode(result.value || new Uint8Array());
        setMessages((prev) =>
          prev.map((msg) =>
            msg.id === newMessage.id
              ? { ...msg, answer: msg.answer + chunk }
              : msg,
          ),
        );
      }
    } catch (error) {
      console.error(error);
    } finally {
      setAsking(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    const pdfFiles = Array.from(e.dataTransfer.files).filter(
      (file) => file.type === "application/pdf",
    );
    if (pdfFiles.length > 0) setFiles(pdfFiles);
  };

  const autoResize = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    setQuestion(e.target.value);
    e.target.style.height = "auto";
    e.target.style.height = Math.min(e.target.scrollHeight, 160) + "px";
  };

  const startRecording = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const mediaRecorder = new MediaRecorder(stream);
      mediaRecorderRef.current = mediaRecorder;
      audioChunksRef.current = [];
      mediaRecorder.ondataavailable = (event) => {
        audioChunksRef.current.push(event.data);
      };
      mediaRecorder.start();
      setRecording(true);
    } catch (error) {
      console.error(error);
    }
  };

  const stopRecording = async () => {
    if (!mediaRecorderRef.current) return;
    mediaRecorderRef.current.stop();
    mediaRecorderRef.current.onstop = async () => {
      const audioBlob = new Blob(audioChunksRef.current, { type: "audio/webm" });
      const audioUrl = URL.createObjectURL(audioBlob);
      streamRef.current?.getTracks().forEach((track) => track.stop());
      const voiceMessage = {
        id: Date.now().toString(),
        type: "voice" as const,
        audioUrl,
        answer: "",
        sources: [],
      };
      setMessages((prev) => [...prev, voiceMessage]);
      await sendVoiceMessage(audioBlob, voiceMessage.id);
    };
    setRecording(false);
  };

  const sendVoiceMessage = async (audioBlob: Blob, messageId: string) => {
    try {
      setAsking(true);
      const formData = new FormData();
      formData.append("file", audioBlob, "recording.webm");
      formData.append("history", JSON.stringify(messages));
      const response = await fetch("http://127.0.0.1:8000/voice-chat", {
        method: "POST",
        body: formData,
      });
      const reader = response.body?.getReader();
      if (!reader) return;
      const decoder = new TextDecoder();
      let done = false;
      while (!done) {
        const result = await reader.read();
        done = result.done;
        const chunk = decoder.decode(result.value || new Uint8Array());
        setMessages((prev) =>
          prev.map((msg) =>
            msg.id === messageId
              ? { ...msg, answer: msg.answer + chunk }
              : msg,
          ),
        );
      }
    } catch (error) {
      console.error(error);
    } finally {
      setAsking(false);
    }
  };

  return (
    <>
      <style>{`
        /* ═══════════════════════════════════════════
           SPACE BACKGROUND
           ═══════════════════════════════════════════ */

        .vos-space {
          position: fixed;
          inset: 0;
          z-index: 0;
          background:
            radial-gradient(ellipse 80% 60% at 50% 120%, rgba(30, 30, 80, 0.4), transparent),
            radial-gradient(ellipse 60% 50% at 80% 20%, rgba(40, 20, 80, 0.25), transparent),
            radial-gradient(ellipse 50% 40% at 10% 60%, rgba(10, 40, 80, 0.2), transparent),
            #000;
        }

        /* ═══════════════════════════════════════════
           LAYOUT
           ═══════════════════════════════════════════ */

        .vos-shell {
          position: relative;
          z-index: 1;
          display: flex;
          height: 100vh;
          padding: 12px;
          gap: 12px;
        }

        /* ═══════════════════════════════════════════
           SIDEBAR — VisionOS Window
           ═══════════════════════════════════════════ */

        .vos-sidebar {
          width: 300px;
          flex-shrink: 0;
          display: flex;
          flex-direction: column;
          background: var(--glass-material);
          border: 0.5px solid var(--glass-border);
          border-radius: var(--r-window);
          backdrop-filter: var(--glass-blur);
          -webkit-backdrop-filter: var(--glass-blur);
          box-shadow: var(--shadow-window), var(--glass-inner-glow);
          padding: 24px 20px;
          gap: 20px;
          overflow-y: auto;
          animation: vos-slide-in 0.5s var(--ease-out);
        }

        /* ── Header ── */
        .vos-header {
          display: flex;
          align-items: center;
          gap: 12px;
          padding-bottom: 16px;
          border-bottom: 0.5px solid rgba(255,255,255,0.06);
        }

        .vos-app-icon {
          width: 36px;
          height: 36px;
          border-radius: var(--r-sm);
          background: linear-gradient(135deg, #0A84FF, #BF5AF2);
          display: flex;
          align-items: center;
          justify-content: center;
          box-shadow: 0 2px 8px rgba(10, 132, 255, 0.3);
        }

        .vos-app-icon svg {
          width: 18px;
          height: 18px;
          color: #fff;
          fill: none;
          stroke: currentColor;
          stroke-width: 1.5;
          stroke-linecap: round;
          stroke-linejoin: round;
        }

        .vos-app-title {
          font-size: 1.05rem;
          font-weight: 600;
          color: var(--label-primary);
          letter-spacing: -0.01em;
        }

        /* ── Section Labels ── */
        .vos-label {
          font-size: 0.68rem;
          font-weight: 600;
          letter-spacing: 0.04em;
          text-transform: uppercase;
          color: var(--label-tertiary);
        }

        /* ── Upload Zone ── */
        .vos-upload {
          border: 1.5px dashed rgba(255,255,255,0.12);
          border-radius: var(--r-lg);
          padding: 28px 16px;
          text-align: center;
          cursor: pointer;
          transition: all 0.3s var(--ease);
          background: rgba(255,255,255,0.02);
        }

        .vos-upload:hover,
        .vos-upload.drag-over {
          border-color: var(--accent);
          background: var(--accent-muted);
          transform: scale(1.01);
          box-shadow: 0 0 20px rgba(10, 132, 255, 0.1), 0 0 40px rgba(10, 132, 255, 0.05);
        }

        .vos-upload.has-file {
          border-style: solid;
          border-color: rgba(255,255,255,0.15);
        }

        .vos-upload-icon {
          width: 40px;
          height: 40px;
          margin: 0 auto 10px;
          border-radius: 50%;
          background: rgba(255,255,255,0.06);
          display: flex;
          align-items: center;
          justify-content: center;
        }

        .vos-upload-icon svg {
          width: 18px;
          height: 18px;
          color: var(--label-secondary);
          fill: none;
          stroke: currentColor;
          stroke-width: 1.5;
          stroke-linecap: round;
          stroke-linejoin: round;
        }

        .vos-upload-title {
          font-size: 0.82rem;
          font-weight: 500;
          color: var(--label-primary);
          margin-bottom: 4px;
        }

        .vos-upload-sub {
          font-size: 0.72rem;
          color: var(--label-tertiary);
        }

        .vos-file-tag {
          margin-top: 10px;
          display: inline-flex;
          align-items: center;
          gap: 6px;
          background: rgba(255,255,255,0.06);
          padding: 4px 12px;
          border-radius: var(--r-pill);
          font-size: 0.7rem;
          color: var(--label-secondary);
          max-width: 230px;
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
        }

        .vos-file-tag svg {
          width: 12px;
          height: 12px;
          flex-shrink: 0;
          fill: none;
          stroke: currentColor;
          stroke-width: 1.5;
        }

        /* ── Buttons ── */
        .vos-btn {
          width: 100%;
          padding: 11px;
          background: rgba(255,255,255,0.06);
          color: var(--label-secondary);
          border: 0.5px solid rgba(255,255,255,0.08);
          border-radius: var(--r-md);
          font-family: inherit;
          font-size: 0.8rem;
          font-weight: 500;
          cursor: pointer;
          transition: all 0.25s var(--ease);
          display: flex;
          align-items: center;
          justify-content: center;
          gap: 8px;
        }

        .vos-btn svg {
          width: 15px;
          height: 15px;
          fill: none;
          stroke: currentColor;
          stroke-width: 1.5;
          stroke-linecap: round;
          stroke-linejoin: round;
        }

        .vos-btn:hover:not(:disabled) {
          background: rgba(255,255,255,0.1);
          color: var(--label-primary);
          box-shadow: 0 0 16px rgba(255, 255, 255, 0.06), 0 2px 8px rgba(0, 0, 0, 0.2);
          transform: translateY(-1px);
        }

        .vos-btn:disabled {
          opacity: 0.3;
          cursor: not-allowed;
        }

        .vos-btn--accent {
          background: var(--accent-muted);
          color: var(--accent);
          border-color: rgba(10, 132, 255, 0.15);
        }

        .vos-btn--accent:hover:not(:disabled) {
          background: rgba(10, 132, 255, 0.25);
          color: var(--accent-hover);
          box-shadow: 0 0 20px rgba(10, 132, 255, 0.15), 0 4px 12px rgba(10, 132, 255, 0.08);
          transform: translateY(-1px);
        }

        .vos-btn--done {
          background: var(--green-muted);
          color: var(--green);
          border-color: rgba(48, 209, 88, 0.12);
        }

        /* ── Status ── */
        .vos-status {
          display: flex;
          align-items: center;
          gap: 8px;
          font-size: 0.72rem;
          color: var(--green);
          padding: 0 4px;
        }

        .vos-status-dot {
          width: 6px;
          height: 6px;
          border-radius: 50%;
          background: var(--green);
          animation: vos-breathe 2.5s ease-in-out infinite;
        }

        /* ── Document Cards ── */
        .vos-doc {
          display: flex;
          align-items: center;
          gap: 12px;
          padding: 12px 14px;
          background: rgba(255,255,255,0.04);
          border: 0.5px solid rgba(255,255,255,0.06);
          border-radius: var(--r-md);
          transition: all 0.25s var(--ease);
          animation: vos-fade-up 0.4s var(--ease-out);
        }

        .vos-doc:hover {
          background: rgba(255,255,255,0.07);
          border-color: rgba(255,255,255,0.1);
          box-shadow: 0 0 14px rgba(255, 255, 255, 0.04), 0 2px 8px rgba(0, 0, 0, 0.15);
          transform: translateY(-1px);
        }

        .vos-doc-icon {
          width: 32px;
          height: 32px;
          border-radius: 8px;
          background: rgba(255,255,255,0.06);
          display: flex;
          align-items: center;
          justify-content: center;
          flex-shrink: 0;
        }

        .vos-doc-icon svg {
          width: 15px;
          height: 15px;
          color: var(--label-tertiary);
          fill: none;
          stroke: currentColor;
          stroke-width: 1.5;
        }

        .vos-doc-name {
          font-size: 0.78rem;
          font-weight: 500;
          color: var(--label-primary);
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
          flex: 1;
          min-width: 0;
        }

        .vos-doc-size {
          font-size: 0.66rem;
          color: var(--label-quaternary);
          flex-shrink: 0;
        }

        .vos-spacer { flex: 1; }

        /* ═══════════════════════════════════════════
           MAIN — Chat Window
           ═══════════════════════════════════════════ */

        .vos-main {
          flex: 1;
          display: flex;
          flex-direction: column;
          background: var(--glass-material-thin);
          border: 0.5px solid var(--glass-border-light);
          border-radius: var(--r-window);
          backdrop-filter: var(--glass-blur);
          -webkit-backdrop-filter: var(--glass-blur);
          box-shadow: var(--shadow-window), var(--glass-inner-glow);
          overflow: hidden;
          min-width: 0;
          animation: vos-float-in 0.6s var(--ease-out);
        }

        /* ── Chat Scroll ── */
        .vos-chat {
          flex: 1;
          overflow-y: auto;
          padding: 36px 52px 24px;
        }

        /* ── Empty State ── */
        .vos-empty {
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          min-height: 55vh;
          gap: 14px;
          text-align: center;
          animation: vos-float-in 0.8s var(--ease-out);
        }

        .vos-empty-icon {
          width: 72px;
          height: 72px;
          border-radius: 50%;
          background: rgba(255,255,255,0.04);
          border: 0.5px solid rgba(255,255,255,0.06);
          display: flex;
          align-items: center;
          justify-content: center;
          margin-bottom: 4px;
        }

        .vos-empty-icon svg {
          width: 28px;
          height: 28px;
          color: var(--label-tertiary);
          fill: none;
          stroke: currentColor;
          stroke-width: 1.2;
        }

        .vos-empty h2 {
          font-size: 1.2rem;
          font-weight: 400;
          color: var(--label-secondary);
          letter-spacing: -0.02em;
        }

        .vos-empty p {
          font-size: 0.82rem;
          color: var(--label-tertiary);
          max-width: 320px;
          line-height: 1.55;
        }

        /* ── Messages ── */
        .vos-msg {
          margin-bottom: 32px;
          animation: vos-fade-up 0.35s var(--ease-out);
        }

        .vos-q-row {
          display: flex;
          justify-content: flex-end;
          margin-bottom: 14px;
        }

        .vos-q-bubble {
          background: var(--accent-muted);
          border: 0.5px solid rgba(10, 132, 255, 0.2);
          border-radius: 20px 20px 6px 20px;
          padding: 12px 18px;
          font-size: 0.86rem;
          color: var(--accent-hover);
          max-width: 65%;
          line-height: 1.55;
        }

        .vos-voice-bubble {
          background: rgba(255,255,255,0.04);
          border: 0.5px solid rgba(255,255,255,0.08);
          border-radius: 20px 20px 6px 20px;
          padding: 12px 14px;
          max-width: 280px;
        }

        .vos-voice-label {
          font-size: 0.65rem;
          font-weight: 500;
          letter-spacing: 0.04em;
          text-transform: uppercase;
          color: var(--label-tertiary);
          margin-bottom: 8px;
        }

        .vos-voice-bubble audio {
          width: 100%;
          height: 34px;
          opacity: 0.8;
          border-radius: 8px;
        }

        .vos-a-row {
          display: flex;
          gap: 12px;
          align-items: flex-start;
        }

        .vos-avatar {
          width: 30px;
          height: 30px;
          border-radius: 50%;
          background: linear-gradient(135deg, rgba(10, 132, 255, 0.15), rgba(191, 90, 242, 0.15));
          border: 0.5px solid rgba(255,255,255,0.1);
          display: flex;
          align-items: center;
          justify-content: center;
          flex-shrink: 0;
          margin-top: 2px;
        }

        .vos-avatar svg {
          width: 14px;
          height: 14px;
          color: var(--label-secondary);
          fill: none;
          stroke: currentColor;
          stroke-width: 1.5;
        }

        .vos-a-card {
          flex: 1;
          min-width: 0;
          background: rgba(255,255,255,0.04);
          border: 0.5px solid rgba(255,255,255,0.07);
          border-radius: var(--r-lg);
          padding: 18px 22px;
          box-shadow: var(--shadow-card);
          transition: all 0.3s var(--ease);
        }

        .vos-a-card:hover {
          border-color: rgba(255,255,255,0.12);
          box-shadow: var(--shadow-card), 0 0 24px rgba(10, 132, 255, 0.06);
        }

        /* ── Markdown ── */
        .md-body {
          font-size: 0.88rem;
          line-height: 1.8;
          color: rgba(255,255,255,0.82);
          font-weight: 300;
        }

        .md-body h1 { font-size: 1.2rem; font-weight: 600; margin: 8px 0 12px; color: var(--label-primary); }
        .md-body h2 { font-size: 1rem; font-weight: 600; margin: 18px 0 10px; color: rgba(255,255,255,0.88); }
        .md-body h3 { font-size: 0.92rem; font-weight: 600; margin: 14px 0 8px; color: rgba(255,255,255,0.85); }
        .md-body p { margin-bottom: 12px; }
        .md-body ul { padding-left: 18px; margin-bottom: 12px; }
        .md-body li { margin-bottom: 5px; line-height: 1.7; }
        .md-body strong { color: #fff; font-weight: 600; }
        .md-body code {
          background: rgba(255,255,255,0.06);
          padding: 2px 6px;
          border-radius: 5px;
          font-size: 0.82rem;
          font-family: 'SF Mono', 'Fira Code', monospace;
        }
        .md-body pre {
          background: rgba(255,255,255,0.03);
          border: 0.5px solid rgba(255,255,255,0.06);
          padding: 14px;
          border-radius: var(--r-sm);
          overflow-x: auto;
          margin-bottom: 14px;
        }
        .md-body blockquote {
          border-left: 2px solid rgba(10, 132, 255, 0.35);
          padding-left: 14px;
          margin: 12px 0;
          color: var(--label-secondary);
          font-style: italic;
        }

        /* ── Thinking ── */
        .vos-thinking {
          display: flex;
          gap: 12px;
          align-items: flex-start;
          margin-bottom: 24px;
          animation: vos-fade-up 0.3s var(--ease-out);
        }

        .vos-dots {
          display: flex;
          gap: 6px;
          padding: 14px 18px;
          background: rgba(255,255,255,0.04);
          border: 0.5px solid rgba(255,255,255,0.07);
          border-radius: var(--r-lg);
        }

        .vos-dot {
          width: 7px;
          height: 7px;
          border-radius: 50%;
          background: var(--accent);
          animation: vos-dot-pulse 1.4s infinite;
        }
        .vos-dot:nth-child(2) { animation-delay: 0.15s; }
        .vos-dot:nth-child(3) { animation-delay: 0.3s; }

        /* ═══════════════════════════════════════════
           INPUT BAR
           ═══════════════════════════════════════════ */

        .vos-input-area {
          padding: 10px 24px 20px;
        }

        .vos-input-bar {
          display: flex;
          align-items: flex-end;
          gap: 8px;
          background: rgba(255,255,255,0.06);
          border: 0.5px solid rgba(255,255,255,0.1);
          border-radius: 22px;
          padding: 8px 12px;
          transition: all 0.3s var(--ease);
          box-shadow: var(--shadow-card), var(--glass-inner-glow);
        }

        .vos-input-bar:focus-within {
          border-color: rgba(10, 132, 255, 0.3);
          background: rgba(255,255,255,0.08);
          box-shadow: var(--shadow-float), 0 0 0 2px rgba(10, 132, 255, 0.08);
        }

        .vos-textarea {
          flex: 1;
          background: transparent;
          border: none;
          outline: none;
          resize: none;
          font-family: inherit;
          font-size: 0.86rem;
          font-weight: 300;
          color: var(--label-primary);
          line-height: 1.55;
          min-height: 22px;
          max-height: 160px;
          overflow-y: auto;
          padding: 4px 0;
        }

        .vos-textarea::placeholder {
          color: var(--label-quaternary);
        }

        .vos-input-btn {
          width: 34px;
          height: 34px;
          border-radius: 50%;
          border: none;
          background: rgba(255,255,255,0.05);
          cursor: pointer;
          display: flex;
          align-items: center;
          justify-content: center;
          flex-shrink: 0;
          transition: all 0.2s var(--ease);
          color: var(--label-tertiary);
        }

        .vos-input-btn svg {
          width: 16px;
          height: 16px;
          fill: none;
          stroke: currentColor;
          stroke-width: 1.5;
          stroke-linecap: round;
          stroke-linejoin: round;
        }

        .vos-input-btn:hover:not(:disabled) {
          background: rgba(255,255,255,0.1);
          color: var(--label-primary);
          box-shadow: 0 0 12px rgba(255, 255, 255, 0.06);
          transform: scale(1.08);
        }

        .vos-input-btn:disabled {
          opacity: 0.2;
          cursor: not-allowed;
        }

        .vos-input-btn--send {
          background: var(--accent);
          color: #fff;
        }

        .vos-input-btn--send:hover:not(:disabled) {
          background: var(--accent-hover);
          color: #fff;
          transform: scale(1.08);
          box-shadow: 0 0 18px rgba(10, 132, 255, 0.35), 0 0 36px rgba(10, 132, 255, 0.12);
        }

        .vos-input-btn--rec {
          background: var(--red-muted);
          color: var(--red);
          animation: vos-breathe 1.5s ease-in-out infinite;
        }

        .vos-input-hint {
          margin-top: 8px;
          text-align: center;
          font-size: 0.63rem;
          color: var(--label-quaternary);
          letter-spacing: 0.02em;
        }

        .vos-rec-badge {
          margin-top: 8px;
          display: flex;
          align-items: center;
          justify-content: center;
          gap: 6px;
          font-size: 0.7rem;
          color: var(--red);
        }

        .vos-rec-dot {
          width: 6px;
          height: 6px;
          border-radius: 50%;
          background: var(--red);
          animation: vos-breathe 1s ease-in-out infinite;
        }

        /* ── AR Container ── */
        .vos-ar-wrap {
          padding: 16px 24px 0;
        }
      `}</style>

      {/* ═══ Space Background ═══ */}
      <div className="vos-space" />

      <div className="vos-shell">
        {/* ═══════════════════════════════════════════
            SIDEBAR
            ═══════════════════════════════════════════ */}
        <aside className="vos-sidebar">
          {/* Header */}
          <div className="vos-header">
            <div className="vos-app-icon">
              <svg viewBox="0 0 24 24">
                <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
                <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
              </svg>
            </div>
            <div className="vos-app-title">Notebook AI</div>
          </div>

          {/* Sources */}
          <div className="vos-label">Sources</div>

          <div
            className={`vos-upload${dragOver ? " drag-over" : ""}${files.length > 0 ? " has-file" : ""}`}
            onClick={() => fileInputRef.current?.click()}
            onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
            onDragLeave={() => setDragOver(false)}
            onDrop={handleDrop}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf"
              multiple
              onChange={(e) => {
                if (e.target.files) setFiles(Array.from(e.target.files));
              }}
            />
            <div className="vos-upload-icon">
              <svg viewBox="0 0 24 24">
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                <polyline points="17 8 12 3 7 8" />
                <line x1="12" y1="3" x2="12" y2="15" />
              </svg>
            </div>
            <div className="vos-upload-title">
              {files.length > 0 ? "PDF(s) selected" : "Add a PDF"}
            </div>
            <div className="vos-upload-sub">
              {files.length > 0 ? "Click to change" : "Drop or click to browse"}
            </div>
            {files.map((file, idx) => (
              <div key={idx} className="vos-file-tag">
                <svg viewBox="0 0 24 24">
                  <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                  <polyline points="14 2 14 8 20 8" />
                </svg>
                {file.name}
              </div>
            ))}
          </div>

          {/* Index Button */}
          <button
            className={`vos-btn${uploaded ? " vos-btn--done" : " vos-btn--accent"}`}
            onClick={handleUpload}
            disabled={files.length === 0 || uploading}
          >
            {uploading ? "Indexing…" : uploaded ? (
              <>
                <svg viewBox="0 0 24 24"><polyline points="20 6 9 17 4 12" /></svg>
                Document ready
              </>
            ) : "Index document"}
          </button>

          {uploaded && (
            <div className="vos-status">
              <div className="vos-status-dot" />
              Indexed and ready
            </div>
          )}

          {/* Document List */}
          {files.length > 0 && uploaded && (
            <>
              <div className="vos-label">Documents</div>
              {files.map((file, idx) => (
                <div key={idx} className="vos-doc">
                  <div className="vos-doc-icon">
                    <svg viewBox="0 0 24 24">
                      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                      <polyline points="14 2 14 8 20 8" />
                    </svg>
                  </div>
                  <div className="vos-doc-name">{file.name}</div>
                  <div className="vos-doc-size">{(file.size / 1024).toFixed(0)} KB</div>
                </div>
              ))}
            </>
          )}

          <div className="vos-spacer" />

          {/* AR Toggle */}
          <button
            className={`vos-btn${openAR ? " vos-btn--accent" : ""}`}
            onClick={() => setOpenAR(!openAR)}
          >
            <svg viewBox="0 0 24 24">
              <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />
              <circle cx="12" cy="13" r="4" />
            </svg>
            {openAR ? "Close AR Mode" : "AR Mode"}
          </button>
        </aside>

        {/* ═══════════════════════════════════════════
            MAIN — Chat
            ═══════════════════════════════════════════ */}
        <main className="vos-main">
          {/* AR Camera */}
          {openAR && (
            <div className="vos-ar-wrap">
              <CameraView onClose={() => setOpenAR(false)} />
            </div>
          )}

          {/* Chat */}
          <div className="vos-chat">
            {messages.length === 0 && !asking ? (
              <div className="vos-empty">
                <div className="vos-empty-icon">
                  <svg viewBox="0 0 24 24" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M12 2l2.4 7.2L22 12l-7.6 2.8L12 22l-2.4-7.2L2 12l7.6-2.8L12 2z" />
                  </svg>
                </div>
                <h2>Ask anything about your document</h2>
                <p>Upload a PDF, index it, then start a conversation with AI.</p>
              </div>
            ) : (
              <>
                {messages.map((msg) => (
                  <div key={msg.id} className="vos-msg">
                    <div className="vos-q-row">
                      {msg.type === "text" && (
                        <div className="vos-q-bubble">{msg.question}</div>
                      )}
                      {msg.type === "voice" && (
                        <div className="vos-voice-bubble">
                          <div className="vos-voice-label">Voice message</div>
                          <audio controls src={msg.audioUrl} />
                        </div>
                      )}
                    </div>

                    <div className="vos-a-row">
                      <div className="vos-avatar">
                        <svg viewBox="0 0 24 24" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M12 2l2.4 7.2L22 12l-7.6 2.8L12 22l-2.4-7.2L2 12l7.6-2.8L12 2z" />
                        </svg>
                      </div>
                      <div className="vos-a-card">
                        <div className="md-body">
                          <ReactMarkdown
                            remarkPlugins={[remarkMath]}
                            rehypePlugins={[rehypeKatex]}
                          >
                            {msg.answer}
                          </ReactMarkdown>
                        </div>
                      </div>
                    </div>
                  </div>
                ))}

                {asking && (
                  <div className="vos-thinking">
                    <div className="vos-avatar">
                      <svg viewBox="0 0 24 24" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M12 2l2.4 7.2L22 12l-7.6 2.8L12 22l-2.4-7.2L2 12l7.6-2.8L12 2z" />
                      </svg>
                    </div>
                    <div className="vos-dots">
                      <div className="vos-dot" />
                      <div className="vos-dot" />
                      <div className="vos-dot" />
                    </div>
                  </div>
                )}
              </>
            )}
            <div ref={chatBottomRef} />
          </div>

          {/* Input */}
          <div className="vos-input-area">
            <div className="vos-input-bar">
              <textarea
                ref={textareaRef}
                className="vos-textarea"
                placeholder="Ask a question about your document…"
                value={question}
                rows={1}
                onChange={autoResize}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    handleAsk();
                  }
                }}
              />

              <button
                className={`vos-input-btn${recording ? " vos-input-btn--rec" : ""}`}
                onClick={recording ? stopRecording : startRecording}
                title={recording ? "Stop recording" : "Voice input"}
              >
                {recording ? (
                  <svg viewBox="0 0 24 24"><rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor" stroke="none" /></svg>
                ) : (
                  <svg viewBox="0 0 24 24">
                    <path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z" />
                    <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
                    <line x1="12" y1="19" x2="12" y2="23" />
                    <line x1="8" y1="23" x2="16" y2="23" />
                  </svg>
                )}
              </button>

              <button
                className="vos-input-btn vos-input-btn--send"
                onClick={handleAsk}
                disabled={!question.trim() || asking}
                title="Send"
              >
                <svg viewBox="0 0 24 24">
                  <line x1="22" y1="2" x2="11" y2="13" />
                  <polygon points="22 2 15 22 11 13 2 9 22 2" />
                </svg>
              </button>
            </div>

            <div className="vos-input-hint">
              Enter to send · Shift+Enter for new line
            </div>

            {recording && (
              <div className="vos-rec-badge">
                <div className="vos-rec-dot" />
                Recording…
              </div>
            )}
          </div>
        </main>
      </div>
    </>
  );
}
