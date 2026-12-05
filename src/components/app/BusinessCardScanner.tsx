import { useRef, useState } from "react";
import { Camera, Loader2 } from "lucide-react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { scanBusinessCard } from "@/lib/card-scan.functions";
import { useLeadForm } from "@/lib/lead-form-store";
import type { BusinessType } from "@/lib/crm-constants";
import { Button } from "@/components/ui/button";

function fileToDataUrl(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("Couldn't read that photo."));
    reader.readAsDataURL(file);
  });
}

// Shrinks a phone photo so the upload stays small and fast.
async function downscale(dataUrl: string, max = 1600) {
  if (typeof document === "undefined") return dataUrl;
  const img = new Image();
  img.src = dataUrl;
  await new Promise((res, rej) => {
    img.onload = res;
    img.onerror = () => rej(new Error("Couldn't read that photo."));
  });
  const scale = Math.min(1, max / Math.max(img.width, img.height));
  if (scale === 1) return dataUrl;
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(img.width * scale);
  canvas.height = Math.round(img.height * scale);
  const ctx = canvas.getContext("2d");
  if (!ctx) return dataUrl;
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", 0.85);
}

export function BusinessCardScanner({
  className,
  label = "Snap Lead",
  compact = false,
}: {
  className?: string;
  label?: string;
  /** Icon-first button that hides its text label on very small screens. */
  compact?: boolean;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const scan = useServerFn(scanBusinessCard);
  const { openLeadForm } = useLeadForm();

  async function handleFile(file: File) {
    setBusy(true);
    try {
      const image = await downscale(await fileToDataUrl(file));
      const fields = await scan({ data: { image } });
      openLeadForm({
        ...fields,
        business_type: fields.business_type as BusinessType,
        tags: "business-card",
        notes: [fields.notes, "Added from a business card photo."].filter(Boolean).join("\n"),
      });
      toast.success(
        fields.business_name
          ? `Read card for ${fields.business_name}`
          : "Card read — check the details",
      );
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) handleFile(f);
        }}
      />
      <Button
        variant="hero"
        size="sm"
        className={[compact ? "shrink-0 px-2.5 sm:px-3" : "", className].filter(Boolean).join(" ")}
        disabled={busy}
        onClick={() => inputRef.current?.click()}
        aria-label={label}
        title="Snap a business card to create a lead"
      >
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Camera className="h-4 w-4" />}
        <span className={compact ? "hidden sm:inline" : undefined}>
          {busy ? "Reading card…" : label}
        </span>
      </Button>
    </>
  );
}
