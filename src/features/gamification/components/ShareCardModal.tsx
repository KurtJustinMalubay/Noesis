import { useEffect, useRef, useState } from "react";
import { Check, Copy, Download } from "lucide-react";
import {
  renderShareCardToCanvas,
  type ShareCardData,
  type ShareCardKind,
} from "../../../lib/shareCardRenderer";
import { Button } from "../../../shared/ui/Button";
import { ModalShell } from "../../../shared/ui/ModalShell";
import { ICON_STROKE_WIDTH } from "../../../shared/ui/Icon";

export interface ShareCardModalProps {
  open: boolean;
  onClose: () => void;
  baseData: Omit<ShareCardData, "kind">;
}

const CARD_OPTIONS: Array<{ kind: ShareCardKind; label: string }> = [
  { kind: "streak", label: "Streak" },
  { kind: "heatmap", label: "Heatmap" },
  { kind: "space_seal", label: "Space Seal" },
];

export function ShareCardModal({
  open,
  onClose,
  baseData,
}: ShareCardModalProps) {
  const [kind, setKind] = useState<ShareCardKind>(
    baseData.heatmapDays?.length ? "heatmap" : "streak"
  );
  const [copied, setCopied] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (!open || !canvasRef.current) return;
    renderShareCardToCanvas(canvasRef.current, { ...baseData, kind });
  }, [baseData, kind, open]);

  const handleDownload = () => {
    if (!canvasRef.current) return;
    try {
      const url = canvasRef.current.toDataURL("image/png");
      const link = document.createElement("a");
      link.download = `noesis-${kind}-card.png`;
      link.href = url;
      link.click();
      setStatusMessage("Saved PNG postcard.");
    } catch {
      setStatusMessage("Could not export PNG on this device.");
    }
  };

  const handleCopy = async () => {
    if (!canvasRef.current || !navigator.clipboard || typeof ClipboardItem === "undefined") {
      setStatusMessage("Image copy unavailable — use Download PNG.");
      return;
    }
    try {
      const blob = await new Promise<Blob | null>((resolve) =>
        canvasRef.current?.toBlob(resolve, "image/png")
      );
      if (!blob) throw new Error("No blob");
      await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
      setCopied(true);
      setStatusMessage("Copied postcard to clipboard.");
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setStatusMessage("Copy blocked — use Download PNG.");
    }
  };

  return (
    <ModalShell
      open={open}
      onClose={onClose}
      titleId="share-card-title"
      title="Share Study Card"
      subtitle="Rendered offline using your active Noesis theme."
      maxWidthClassName="max-w-lg"
      presentation="sheet"
    >
      <div className="flex flex-col gap-4">
        <div className="flex items-center gap-1.5 rounded-control bg-well p-1">
          {CARD_OPTIONS.map((opt) => (
            <button
              key={opt.kind}
              type="button"
              onClick={() => {
                setKind(opt.kind);
                setStatusMessage(null);
              }}
              className={`min-h-9 flex-1 rounded-[5px] px-3 text-[12.5px] font-medium transition-colors ${
                kind === opt.kind
                  ? "bg-raised text-ink-1 shadow-card"
                  : "text-ink-3 hover:text-ink-1"
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <div className="overflow-hidden rounded-card border border-hairline bg-canvas p-2 shadow-card">
          <canvas
            ref={canvasRef}
            className="mx-auto aspect-square w-full max-w-[360px] rounded-[8px]"
            aria-label="Generated editorial share card preview"
          />
        </div>

        {statusMessage && (
          <p className="text-center text-[12px] text-ink-2">{statusMessage}</p>
        )}

        <div className="flex flex-wrap items-center justify-end gap-2">
          <Button variant="secondary" size="md" onClick={handleCopy}>
            {copied ? (
              <Check className="h-4 w-4 text-success" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
            ) : (
              <Copy className="h-4 w-4" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
            )}
            {copied ? "Copied" : "Copy image"}
          </Button>
          <Button variant="primary" size="md" onClick={handleDownload}>
            <Download className="h-4 w-4" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
            Download PNG
          </Button>
        </div>
      </div>
    </ModalShell>
  );
}
