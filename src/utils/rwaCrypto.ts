const AES_KEYS = ['638udh3829162018', '6383296064528172'];
const INVALID_PREFIX = '6JaMPbY1Wn6AVb5u6uhyiBiomWEZo4qFvj6t7Um+HV4=';

function base64ToUint8Array(base64: string): Uint8Array {
  const normalized = base64.replace(/\s+/g, '');
  const binary = atob(normalized);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export async function decryptRwaUrl(raw?: string | null): Promise<string | null> {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.startsWith(INVALID_PREFIX)) return null;

  let decoded = trimmed;
  if (trimmed.includes(':') && !trimmed.startsWith('http://') && !trimmed.startsWith('https://')) {
    const [cipherB64, ivB64] = trimmed.split(':');
    if (cipherB64 && ivB64 && typeof crypto !== 'undefined' && crypto.subtle) {
      const cipherBytes = base64ToUint8Array(cipherB64);
      const ivBytes = base64ToUint8Array(ivB64);
      for (const keyStr of AES_KEYS) {
        try {
          const keyBytes = new TextEncoder().encode(keyStr);
          const cryptoKey = await crypto.subtle.importKey(
            'raw',
            keyBytes.buffer as ArrayBuffer,
            { name: 'AES-CBC' },
            false,
            ['decrypt']
          );
          const plainBuffer = await crypto.subtle.decrypt(
            { name: 'AES-CBC', iv: ivBytes.buffer as ArrayBuffer },
            cryptoKey,
            cipherBytes.buffer as ArrayBuffer
          );
          const plainText = new TextDecoder().decode(plainBuffer).trim();
          if (plainText) {
            decoded = plainText;
            break;
          }
        } catch {
          // Try next key
        }
      }
    }
  }

  return normalizeRwaUrl(decoded);
}

export function normalizeRwaUrl(raw?: string | null): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const t = raw.trim();
  if (!t || (!t.startsWith('http://') && !t.startsWith('https://')) || t.includes('pdflink.com')) {
    return null;
  }
  if (t.includes('static-db-v2.appx.co.in/')) {
    return t.split('?')[0].replace('static-db-v2.appx.co.in/', 'appx-content-v2.classx.co.in/');
  }
  return t;
}

export function formatDuration(val?: string | number | null): string {
  if (!val) return '';
  if (typeof val === 'string' && val.includes(':')) return val;
  const sec = Number(val);
  if (Number.isNaN(sec) || sec <= 0) return '';
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${String(s).padStart(2, '0')}s`;
  return `${s}s`;
}
