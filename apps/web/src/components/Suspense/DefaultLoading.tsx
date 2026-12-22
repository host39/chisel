import "@web/components/Suspense/loading.css";

const WALLS = "M12 8H108V72H70M54 72H12V8M62 8V30M62 46V52H12M62 52H84M98 52H108";
const FURNITURE = [
  { x: 20, y: 16, width: 26, height: 14 },
  { x: 76, y: 16, width: 22, height: 22 },
  { x: 20, y: 59, width: 18, height: 6 },
];

/** A floor plan is drawn wall by wall, and the furniture moves in. */
export function DefaultLoading({ label = "Opening Chisel" }: { label?: string }) {
  return (
    <div role="status" className="app-loading">
      <svg aria-hidden="true" className="app-loading-art" viewBox="0 0 120 80">
        <path className="art-track" d={WALLS} />
        <path className="art-draw" pathLength={1} d={WALLS} />
        {FURNITURE.map((piece, index) => (
          <rect
            key={piece.x + piece.y}
            className="art-piece art-on"
            rx={2}
            {...piece}
            style={{ animationDelay: `${0.5 + index * 0.35}s` }}
          />
        ))}
      </svg>
      {label}
    </div>
  );
}
