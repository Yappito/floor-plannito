import { useEffect, useRef, useState, type CSSProperties } from 'react';

export interface ContextMenuItem {
  id: string;
  label: string;
  disabled?: boolean;
  shortcut?: string;
  danger?: boolean;
  divider?: boolean;
}

interface ContextMenuProps {
  x: number;
  y: number;
  items: ContextMenuItem[];
  onSelect: (id: string) => void;
  onClose: () => void;
}

export function ContextMenu({ x, y, items, onSelect, onClose }: ContextMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null);
  const onSelectRef = useRef(onSelect);
  const onCloseRef = useRef(onClose);
  const [focusIndex, setFocusIndex] = useState(0);
  const activeItems = items.filter((item) => !item.divider);
  onSelectRef.current = onSelect;
  onCloseRef.current = onClose;

  useEffect(() => {
    const handleClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onCloseRef.current();
      }
    };
    const handleScroll = () => onCloseRef.current();
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); onCloseRef.current(); return; }
      if (e.key === 'ArrowDown') { e.preventDefault(); setFocusIndex((i) => Math.min(i + 1, activeItems.length - 1)); return; }
      if (e.key === 'ArrowUp') { e.preventDefault(); setFocusIndex((i) => Math.max(i - 1, 0)); return; }
      if (e.key === 'Enter') {
        e.preventDefault();
        const item = activeItems[focusIndex];
        if (item && !item.disabled) { onSelectRef.current(item.id); onCloseRef.current(); }
      }
    };
    // Defer focus so the menu renders first
    const raf = requestAnimationFrame(() => {
      const buttons = menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]');
      buttons?.[focusIndex]?.focus();
    });
    document.addEventListener('mousedown', handleClick);
    document.addEventListener('scroll', handleScroll, true);
    document.addEventListener('keydown', handleKey);
    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener('mousedown', handleClick);
      document.removeEventListener('scroll', handleScroll, true);
      document.removeEventListener('keydown', handleKey);
    };
  }, [activeItems, focusIndex]);

  // Calculate position to stay within viewport
  const style: CSSProperties = {};
  style.position = 'fixed';
  style.zIndex = 50;
  const menuWidth = 200;
  const menuHeight = items.length * 32 + 8;
  style.left = Math.min(x, window.innerWidth - menuWidth - 8);
  style.top = Math.min(y, window.innerHeight - menuHeight - 8);
  if (style.top < 8) style.top = 8;
  if (style.left < 8) style.left = 8;

  return (
    <div
      ref={menuRef}
      role="menu"
      className="context-menu"
      style={style}
    >
      {items.map((item) => {
        if (item.divider) {
          return <div key={item.id} className="context-menu__divider" role="separator" />;
        }
        const activeIndex = activeItems.indexOf(item);
        return (
          <button
            key={item.id}
            role="menuitem"
            className={`context-menu__item${item.danger ? ' context-menu__item--danger' : ''}`}
            disabled={item.disabled}
            onClick={() => { if (!item.disabled) { onSelect(item.id); onClose(); } }}
            onMouseEnter={() => setFocusIndex(activeIndex)}
          >
            <span>{item.label}</span>
            {item.shortcut && <kbd>{item.shortcut}</kbd>}
          </button>
        );
      })}
    </div>
  );
}
