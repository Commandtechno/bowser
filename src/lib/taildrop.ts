import { runCapture } from "./exec";

export type TTaildropTarget = { ip: string; name: string; offline: boolean; note: string };

// `tailscale file cp --targets` prints one "ip\thostname[\tnote]" line per peer that can receive
// files, where the note is e.g. "offline; last seen 3h ago"
export const listTaildropTargets = async (): Promise<TTaildropTarget[]> => {
  const out = await runCapture("tailscale", ["file", "cp", "--targets"]);
  return out
    .toString()
    .split("\n")
    .filter(Boolean)
    .map(line => {
      const [ip, name, note = ""] = line.split("\t");
      return { ip, name, offline: note.startsWith("offline"), note };
    });
};
