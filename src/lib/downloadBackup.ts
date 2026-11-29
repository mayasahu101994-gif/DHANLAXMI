function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(url);
    a.remove();
  }, 1500);
}

export async function downloadVerifiedZip(
  filename = 'dhanlaxmi-smart-hisab-ai-full-code.zip'
): Promise<void> {
  const urls = [
    `/api/export/app-zip?t=${Date.now()}`,
    `/dhanlaxmi-smart-hisab-ai-full-code.zip?t=${Date.now()}`,
  ];

  let lastErr = 'Unable to download ZIP archive.';
  for (const url of urls) {
    try {
      const res = await fetch(url, { cache: 'no-store' });
      if (!res.ok) {
        lastErr = `Server returned HTTP ${res.status}`;
        continue;
      }
      const buf = await res.arrayBuffer();
      const bytes = new Uint8Array(buf);
      // Verify genuine PK\x03\x04 ZIP header so HTML fallback is never saved as .zip
      if (bytes.length < 22 || bytes[0] !== 0x50 || bytes[1] !== 0x4b) {
        lastErr = 'Received non-ZIP response (possibly intercepted by cache or HTML fallback).';
        continue;
      }
      const blob = new Blob([buf], { type: 'application/zip' });
      triggerBlobDownload(blob, filename);
      return;
    } catch (err) {
      lastErr = err instanceof Error ? err.message : 'Network error';
    }
  }
  throw new Error(lastErr);
}

export async function downloadVerifiedText(
  apiUrl: string,
  staticUrl: string,
  filename: string
): Promise<void> {
  const urls = [`${apiUrl}?t=${Date.now()}`, `${staticUrl}?t=${Date.now()}`];
  let lastErr = 'Unable to download text file.';
  for (const url of urls) {
    try {
      const res = await fetch(url, { cache: 'no-store' });
      if (!res.ok) {
        lastErr = `Server returned HTTP ${res.status}`;
        continue;
      }
      const text = await res.text();
      const trimmed = text.trimStart().toLowerCase();
      if (trimmed.startsWith('<!doctype html') || trimmed.startsWith('<html')) {
        lastErr = 'Received HTML page instead of text file.';
        continue;
      }
      const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
      triggerBlobDownload(blob, filename);
      return;
    } catch (err) {
      lastErr = err instanceof Error ? err.message : 'Network error';
    }
  }
  throw new Error(lastErr);
}
