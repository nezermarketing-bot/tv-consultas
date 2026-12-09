import { useId } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatDocumentInput, parseDocument } from "@/lib/documents";

export function DocumentInput({ value, onChange, allowAlphanumeric = false, label = "CPF ou CNPJ" }: { value: string; onChange: (v: string) => void; allowAlphanumeric?: boolean; label?: string }) {
  const id = useId();
  const parsed = parseDocument(value, { allowAlphanumericCnpj: allowAlphanumeric });
  const filled = value.replace(/[^0-9A-Za-z]/g, "").length;
  const showError = filled >= 11 && !parsed && (filled === 11 || filled >= 14);
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        inputMode={allowAlphanumeric ? "text" : "numeric"}
        autoComplete="off"
        value={value}
        onChange={(e) => onChange(formatDocumentInput(e.target.value, allowAlphanumeric))}
        onPaste={(e) => { e.preventDefault(); onChange(formatDocumentInput(e.clipboardData.getData("text"), allowAlphanumeric)); }}
        aria-invalid={showError}
        aria-describedby={`${id}-hint`}
        placeholder="000.000.000-00"
      />
      <p id={`${id}-hint`} className={showError ? "text-xs text-destructive" : "text-xs text-muted-foreground"}>
        {showError ? "Documento inválido (dígitos verificadores não conferem)." : parsed ? `${parsed.type.toUpperCase()} válido` : "Cole ou digite; a validação é feita pelos dígitos verificadores."}
      </p>
    </div>
  );
}
