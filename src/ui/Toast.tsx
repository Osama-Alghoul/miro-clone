import { create } from 'zustand';

const useToast = create<{ msg: string | null; n: number }>(() => ({ msg: null, n: 0 }));
let timer: ReturnType<typeof setTimeout> | undefined;

export function toast(msg: string) {
  clearTimeout(timer);
  useToast.setState((s) => ({ msg, n: s.n + 1 }));
  timer = setTimeout(() => useToast.setState({ msg: null }), 2500);
}

export function Toast() {
  const { msg, n } = useToast();
  if (!msg) return null;
  return (
    <div className="toast" key={n} role="status">
      {msg}
    </div>
  );
}
