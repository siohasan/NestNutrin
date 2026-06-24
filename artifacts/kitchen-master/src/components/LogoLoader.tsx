/**
 * Branded loading indicator — the NestNutrin logo gently "breathing" (fading and
 * scaling in/out) instead of a generic spinner. Use anywhere the app is loading
 * or waiting. Pair with an optional label.
 */
interface Props {
  size?: number;
  label?: string;
  className?: string;
}

export default function LogoLoader({ size = 88, label, className = '' }: Props) {
  return (
    <div className={`flex flex-col items-center justify-center gap-4 ${className}`}>
      <div className="relative" style={{ width: size, height: size }}>
        {/* soft glow pulsing behind the mark */}
        <div className="absolute inset-0 rounded-full bg-secondary/20 blur-xl animate-[breathe_1.8s_ease-in-out_infinite]" />
        <div
          className="relative rounded-full overflow-hidden bg-card shadow-lg ring-1 ring-border/50 animate-[breathe_1.8s_ease-in-out_infinite]"
          style={{ width: size, height: size }}
        >
          <img src="/logo.png" alt="NestNutrin" className="w-full h-full object-contain" />
        </div>
      </div>
      {label && (
        <p className="text-sm font-medium text-muted-foreground animate-pulse">{label}</p>
      )}
    </div>
  );
}
