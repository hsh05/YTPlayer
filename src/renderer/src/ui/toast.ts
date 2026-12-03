// Tiny toast store; <Toasts/> renders it.
export interface Toast {
  id: number;
  text: string;
  kind: 'info' | 'error';
}
type L = (t: Toast[]) => void;
let toasts: Toast[] = [];
let seq = 0;
const listeners = new Set<L>();
const emit = (): void => listeners.forEach((l) => l(toasts));

export function toast(text: string, kind: Toast['kind'] = 'info'): void {
  const t = { id: ++seq, text, kind };
  toasts = [...toasts.slice(-3), t];
  emit();
  setTimeout(() => dismiss(t.id), kind === 'error' ? 6000 : 3200);
}
export function dismiss(id: number): void {
  toasts = toasts.filter((t) => t.id !== id);
  emit();
}
export const toastStore = {
  subscribe: (l: L) => (listeners.add(l), () => void listeners.delete(l)),
  get: () => toasts
};
