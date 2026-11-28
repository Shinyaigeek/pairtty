export function assetName(platform: string, arch: string): string | undefined {
  return (platform === "linux" || platform === "darwin") && (arch === "x64" || arch === "arm64") ? `pairtty-${platform}-${arch}` : undefined;
}

export type Release = { tag: string; assets: Map<string, string> };

export function parseRelease(json: unknown): Release | undefined {
  const j = json as { tag_name?: unknown; assets?: unknown } | null;
  if (typeof j?.tag_name !== "string" || !Array.isArray(j.assets)) return undefined;
  const assets = new Map<string, string>();
  for (const a of j.assets as { name?: unknown; browser_download_url?: unknown }[])
    if (typeof a?.name === "string" && typeof a.browser_download_url === "string") assets.set(a.name, a.browser_download_url);
  return { tag: j.tag_name, assets };
}

export function managedBy(path: string): { manager: string; command: string } | undefined {
  if (/\/node_modules\/pairtty-(linux|darwin)-(x64|arm64)\/bin\/pairtty$/.test(path)) return { manager: "npm", command: "npm install -g pairtty@latest" };
  if (/\/Cellar\/pairtty\//.test(path)) return { manager: "Homebrew", command: "brew upgrade pairtty" };
  return undefined;
}
