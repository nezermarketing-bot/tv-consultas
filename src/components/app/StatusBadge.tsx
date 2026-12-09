import { STATUS_LABELS, type ConsultationStatus } from "@/lib/consultation-state";
import { cn } from "@/lib/utils";

const STYLE: Record<ConsultationStatus, string> = {
  draft: "bg-muted text-muted-foreground",
  reserved: "bg-muted text-foreground",
  submitted: "bg-secondary text-secondary-foreground",
  processing: "bg-warning/15 text-warning border-warning/40",
  success: "bg-success/15 text-success border-success/40",
  no_records: "bg-success/10 text-success border-success/30",
  failed: "bg-destructive/10 text-destructive border-destructive/30",
  ambiguous: "bg-accent text-accent-foreground border-gold/50",
  reconciliation_required: "bg-accent text-accent-foreground border-gold/50",
};

export function StatusBadge({ status }: { status: string }) {
  const s = (status in STATUS_LABELS ? status : "draft") as ConsultationStatus;
  return <span className={cn("inline-flex items-center whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-medium", STYLE[s])}>{STATUS_LABELS[s]}</span>;
}
