import {lstat} from "node:fs/promises";
import {join} from "node:path";

async function present(file) {
  try {
    await lstat(file);
    return true;
  } catch (error) {
    if (error.code === "ENOENT") return false;
    throw error;
  }
}

export async function resolveAudioOptions({audioDir, catalogPath, legacyCatalogPath, audioRoot}) {
  const canonical = join(audioDir, "catalog.json");
  let selected = catalogPath ?? canonical;
  if (catalogPath === undefined && !await present(canonical) && legacyCatalogPath && await present(legacyCatalogPath)) {
    selected = legacyCatalogPath;
  }
  return {
    audioDir,
    catalogPath: selected,
    audioRoot: audioRoot !== undefined ? (audioRoot || null) : (process.env.FOCUS_AUDIO_ROOT || process.env.UNDERTONE_AUDIO_ROOT || null),
  };
}
