export function BrandMark({ className = "h-8 w-8" }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden="true">
      <rect width="64" height="64" rx="12" className="fill-primary" />
      <path d="M14 20h22v5h-8.5v21h-5V25H14z" className="fill-gold" />
      <path d="M34 25h5.5l5.5 15 5.5-15H56l-8.5 21h-5z" className="fill-primary-foreground" />
    </svg>
  );
}
