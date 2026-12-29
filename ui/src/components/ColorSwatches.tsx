import { CURATED_SWATCHES } from "../types";
import { resolveSwatchColor } from "../utils/builtinThemes";

interface ColorSwatchesProps {
  value: string;
  onChange: (hex: string) => void;
}

/** The color choices for a roadmap, routine or calendar. The names show on hover. */
export function ColorSwatches({ value, onChange }: ColorSwatchesProps) {
  return (
    <div className="-ms-1.5 flex flex-wrap" role="group" aria-label="Color">
      {CURATED_SWATCHES.map((swatch) => (
        <button
          key={swatch.hex}
          type="button"
          className="focus-color-dot"
          aria-pressed={value === swatch.hex}
          aria-label={swatch.name}
          data-tip={swatch.name}
          style={{ color: resolveSwatchColor(swatch.hex) }}
          onClick={() => onChange(swatch.hex)}
        />
      ))}
    </div>
  );
}
