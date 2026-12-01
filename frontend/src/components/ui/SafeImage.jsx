import { useState } from "react";
import Icon from "./Icon";

/**
 * An <img> that copes with a missing file. Images uploaded before the move to Supabase Storage were lost when the
 * Render server restarted: in the HM's Posts page they show "Image missing — upload again" (`missingLabel`); on the
 * public site (no label) the broken picture is simply hidden.
 */
export default function SafeImage({ src, alt = "", className = "", missingLabel, ...rest }) {
  const [broken, setBroken] = useState(false);
  if (broken) {
    if (!missingLabel) return null;
    return (
      <span className={`${className} flex flex-col items-center justify-center gap-0.5 bg-red-50 text-red-600 text-[10px] font-semibold text-center leading-tight p-1`} title={missingLabel}>
        <Icon name="ImagePlus" size={16} />
        {missingLabel}
      </span>
    );
  }
  return <img src={src} alt={alt} className={className} onError={() => setBroken(true)} {...rest} />;
}
