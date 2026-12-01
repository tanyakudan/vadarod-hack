//идентификатор песочницы устройства (contracts/bank-api.md, раздел 10.1):
//формат sb_ и 16 hex-символов, хранится в localStorage и передается с каждым запросом
const STORAGE_KEY = 'vera_sandbox_id';
const SANDBOX_RE = /^sb_[0-9a-f]{16}$/;

function generateSandboxId(): string {
  const bytes = new Uint8Array(8);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 8; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `sb_${hex}`;
}

//если localStorage закрыт (приватный режим), держим номер в памяти вкладки: иначе каждый запрос
//уходил бы в новую песочницу, и подпись не нашла бы черновики
let memorySandboxId: string | null = null;

export function getSandboxId(): string {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved && SANDBOX_RE.test(saved)) return saved;
    const created = memorySandboxId ?? generateSandboxId();
    localStorage.setItem(STORAGE_KEY, created);
    return created;
  } catch {
    memorySandboxId ??= generateSandboxId();
    return memorySandboxId;
  }
}

export async function apiFetch(path: string, init?: RequestInit): Promise<Response> {
  const headers = new Headers(init?.headers);
  headers.set('X-Sandbox-Id', getSandboxId());
  if (init?.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  return fetch(path, { ...init, headers });
}
