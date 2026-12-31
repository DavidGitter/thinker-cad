export interface Field {
  label: string;
  value: number;
}

/** `values` holds what was typed, or undefined for fields left as they were. */
type Commit = (values: (number | undefined)[]) => void;

/** A small form that opens next to a handle. Enter or clicking away applies, Escape cancels. */
export class ValueEditor {
  private form?: HTMLFormElement;
  private apply?: () => void;

  constructor(private host: HTMLElement) {}

  open(at: { x: number; y: number }, fields: Field[], onCommit: Commit): void {
    this.commit();
    const form = document.createElement('form');
    form.className =
      'absolute z-10 flex -translate-x-1/2 gap-2 rounded-xl border border-sky-300 bg-white p-2 shadow-lg';
    // Keep the whole form inside the viewport.
    const margin = fields.length * 55 + 20;
    form.style.left = `${Math.min(Math.max(at.x, margin), this.host.clientWidth - margin)}px`;
    form.style.top = `${Math.min(at.y + 14, this.host.clientHeight - 50)}px`;

    const inputs = fields.map(({ label, value }) => {
      const wrapper = document.createElement('label');
      wrapper.className = 'flex items-center gap-1 text-xs text-slate-500';
      const input = document.createElement('input');
      input.className = 'input w-16 text-slate-800';
      input.inputMode = 'decimal';
      input.value = input.defaultValue = String(Math.round(value * 100) / 100);
      input.setAttribute('aria-label', label);
      wrapper.append(label, input);
      form.appendChild(wrapper);
      return input;
    });

    this.form = form;
    this.apply = () => {
      const values = inputs.map((input) => {
        const typed = Number(input.value.trim().replace(',', '.'));
        const changed = input.value !== input.defaultValue && input.value.trim() !== '';
        return changed && Number.isFinite(typed) ? typed : undefined;
      });
      if (values.some((v) => v !== undefined)) onCommit(values);
    };
    form.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        this.commit();
      } else if (event.key === 'Escape') {
        this.close();
      }
      event.stopPropagation();
    });
    form.addEventListener('focusout', (event) => {
      if (this.form === form && !form.contains(event.relatedTarget as Node)) this.commit();
    });
    this.host.appendChild(form);
    inputs[0].select();
  }

  commit(): void {
    const apply = this.apply;
    this.close();
    apply?.();
  }

  close(): void {
    const form = this.form;
    // Cleared first: removing a focused element fires focusout.
    this.form = this.apply = undefined;
    form?.remove();
  }
}
