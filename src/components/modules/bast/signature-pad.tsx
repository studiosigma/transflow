"use client";

import { Eraser, PenTool } from "lucide-react";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";

export function SignaturePad({
  disabled,
  onSaveSignature,
}: {
  disabled?: boolean;
  onSaveSignature: (file: File) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);
  const [hasStrokes, setHasStrokes] = useState(false);

  function getPoint(e: React.PointerEvent<HTMLCanvasElement>) {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY,
    };
  }

  function handlePointerDown(e: React.PointerEvent<HTMLCanvasElement>) {
    if (disabled) return;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;

    canvas.setPointerCapture(e.pointerId);
    const pt = getPoint(e);
    ctx.lineWidth = 2.2;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.strokeStyle = "#0f172a";
    ctx.beginPath();
    ctx.moveTo(pt.x, pt.y);
    drawingRef.current = true;
  }

  function handlePointerMove(e: React.PointerEvent<HTMLCanvasElement>) {
    if (!drawingRef.current || disabled) return;
    const ctx = canvasRef.current?.getContext("2d");
    if (!ctx) return;
    const pt = getPoint(e);
    ctx.lineTo(pt.x, pt.y);
    ctx.stroke();
    if (!hasStrokes) setHasStrokes(true);
  }

  function handlePointerUp(e: React.PointerEvent<HTMLCanvasElement>) {
    if (!drawingRef.current) return;
    drawingRef.current = false;
    try {
      canvasRef.current?.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore if pointer capture already ended
    }
  }

  function clearCanvas() {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    setHasStrokes(false);
  }

  function exportSignaturePng() {
    const src = canvasRef.current;
    if (!src || !hasStrokes) return;

    // Composite onto solid white background so exported PNG is crisp when printed
    const exportCanvas = document.createElement("canvas");
    exportCanvas.width = src.width;
    exportCanvas.height = src.height;
    const outCtx = exportCanvas.getContext("2d");
    if (!outCtx) return;
    outCtx.fillStyle = "#ffffff";
    outCtx.fillRect(0, 0, exportCanvas.width, exportCanvas.height);
    outCtx.drawImage(src, 0, 0);

    exportCanvas.toBlob((blob) => {
      if (!blob) return;
      const file = new File([blob], "bast-receiver-signature.png", {
        type: "image/png",
      });
      onSaveSignature(file);
    }, "image/png");
  }

  return (
    <div className="space-y-2">
      <div className="overflow-hidden rounded-lg border border-dashed border-slate-300 bg-white">
        <canvas
          ref={canvasRef}
          width={480}
          height={160}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          className="h-36 w-full touch-none cursor-crosshair"
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[11px] text-slate-500">
          Draw receiver signature above, or upload a scan file.
        </p>
        <div className="flex gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={disabled || !hasStrokes}
            onClick={clearCanvas}
          >
            <Eraser className="h-3.5 w-3.5" />
            Clear
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={disabled || !hasStrokes}
            onClick={exportSignaturePng}
          >
            <PenTool className="h-3.5 w-3.5" />
            Save Signature
          </Button>
        </div>
      </div>
    </div>
  );
}
