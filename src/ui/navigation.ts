/** Accessible tabs: click, arrow keys, Home/End, and a single tab stop. */
export function bindTabs(onChange?: (name: string) => void): (name: string) => void {
  const buttons = Array.from(document.querySelectorAll<HTMLButtonElement>('[role="tab"][data-tab]'));
  const select = (name: string) => {
    if (!buttons.some((button) => button.dataset['tab'] === name)) return;
    for (const button of buttons) {
      const active = button.dataset['tab'] === name;
      button.setAttribute('aria-selected', String(active)); button.tabIndex = active ? 0 : -1;
      const panel = document.getElementById(button.getAttribute('aria-controls') ?? '');
      if (panel) panel.hidden = !active;
    }
    document.querySelector('.content')?.scrollTo?.(0, 0);
    onChange?.(name);
  };
  buttons.forEach((button, index) => {
    button.addEventListener('click', () => select(button.dataset['tab']!));
    button.addEventListener('keydown', (event) => {
      let next: number;
      if (event.key === 'ArrowRight') next = (index + 1) % buttons.length;
      else if (event.key === 'ArrowLeft') next = (index - 1 + buttons.length) % buttons.length;
      else if (event.key === 'Home') next = 0;
      else if (event.key === 'End') next = buttons.length - 1;
      else return;
      event.preventDefault(); const target = buttons[next]!; select(target.dataset['tab']!); target.focus();
    });
  });
  document.querySelectorAll<HTMLElement>('[data-go]').forEach((link) => link.addEventListener('click', () => select(link.dataset['go']!)));
  select(buttons.find((button) => button.getAttribute('aria-selected') === 'true')?.dataset['tab'] ?? buttons[0]?.dataset['tab'] ?? '');
  return select;
}
