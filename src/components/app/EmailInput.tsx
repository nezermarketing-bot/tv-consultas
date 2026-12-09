import { useId, useState } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { emailSuggestions } from "@/lib/email-suggest";
import { cn } from "@/lib/utils";

export function EmailInput({ value, onChange, label = "E-mail", required, name, autoComplete = "email" }: { value: string; onChange: (v: string) => void; label?: string; required?: boolean; name?: string; autoComplete?: string }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const list = emailSuggestions(value);
  const show = open && list.length > 0;
  const pick = (v: string) => { onChange(v); setOpen(false); };
  return (
    <div className="relative space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id} type="email" name={name} required={required} autoComplete={autoComplete} value={value}
        role="combobox" aria-expanded={show} aria-controls={`${id}-list`} aria-autocomplete="list"
        aria-activedescendant={show ? `${id}-opt-${active}` : undefined}
        onChange={(e) => { onChange(e.target.value); setOpen(true); setActive(0); }}
        onBlur={() => setTimeout(() => setOpen(false), 120)}
        onKeyDown={(e) => {
          if (!show) return;
          if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => (a + 1) % list.length); }
          else if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => (a - 1 + list.length) % list.length); }
          else if (e.key === "Enter" || e.key === "Tab") { const v = list[active]; if (v) { if (e.key === "Enter") e.preventDefault(); pick(v); } }
          else if (e.key === "Escape") setOpen(false);
        }}
      />
      {show && (
        <ul id={`${id}-list`} role="listbox" className="absolute z-50 mt-1 w-full overflow-hidden rounded-md border bg-popover shadow-md">
          {list.map((s, i) => (
            <li key={s} id={`${id}-opt-${i}`} role="option" aria-selected={i === active}
              className={cn("cursor-pointer px-3 py-2 text-sm", i === active && "bg-accent text-accent-foreground")}
              onMouseDown={(e) => { e.preventDefault(); pick(s); }} onMouseEnter={() => setActive(i)}>
              {s}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
