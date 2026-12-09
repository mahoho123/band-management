import { useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";

export interface CustomDropdownOption {
  value: string;
  label: string;
  disabled?: boolean;
}

interface CustomPopoverDropdownProps {
  value: string;
  onValueChange: (value: string) => void;
  options: CustomDropdownOption[];
  placeholder?: string;
  ariaLabel?: string;
  className?: string;
  buttonClassName?: string;
  disabled?: boolean;
  searchable?: boolean;
  searchPlaceholder?: string;
}

export function CustomPopoverDropdown({
  value,
  onValueChange,
  options,
  placeholder = "請選擇",
  ariaLabel,
  className = "",
  buttonClassName = "",
  disabled = false,
  searchable,
  searchPlaceholder = "搜尋選項…",
}: CustomPopoverDropdownProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [panelStyle, setPanelStyle] = useState<React.CSSProperties>({});
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const panelId = `custom-popover-dropdown-${useId().replace(/:/g, "")}`;
  const shouldSearch = searchable ?? options.length >= 8;
  const selected = options.find(option => option.value === value);
  const filteredOptions = useMemo(() => {
    const normalized = query.trim().toLocaleLowerCase();
    if (!normalized) return options;
    return options.filter(option => option.label.toLocaleLowerCase().includes(normalized));
  }, [options, query]);

  const updatePosition = () => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const viewportPadding = 8;
    const availableWidth = Math.max(1, window.innerWidth - viewportPadding * 2);
    const width = Math.min(Math.max(rect.width, 180), availableWidth);
    const left = Math.min(
      Math.max(viewportPadding, rect.left),
      Math.max(viewportPadding, window.innerWidth - width - viewportPadding),
    );
    const mobileBottomReserve = window.innerWidth < 768 ? 76 : 0;
    const safeViewportBottom = window.innerHeight - viewportPadding - mobileBottomReserve;
    const spaceBelow = safeViewportBottom - rect.bottom;
    const spaceAbove = rect.top - viewportPadding;
    const estimatedHeight = Math.min(360, 56 + filteredOptions.length * 38);
    const openBelow = spaceBelow >= Math.min(estimatedHeight, 240) || spaceBelow >= spaceAbove;
    const availableHeight = Math.max(48, Math.min(360, openBelow ? spaceBelow : spaceAbove));
    const maxHeight = Math.min(estimatedHeight, availableHeight);
    const top = openBelow
      ? Math.min(rect.bottom + 4, safeViewportBottom - maxHeight)
      : Math.max(viewportPadding, rect.top - maxHeight - 4);
    setPanelStyle({ top, left, width, maxHeight });
  };

  useEffect(() => {
    if (!open) return;
    updatePosition();
    let frame = 0;
    const handleViewportChange = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        updatePosition();
      });
    };
    window.addEventListener("resize", handleViewportChange);
    window.addEventListener("scroll", handleViewportChange, true);
    window.visualViewport?.addEventListener("resize", handleViewportChange);
    window.visualViewport?.addEventListener("scroll", handleViewportChange);
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!triggerRef.current?.contains(target) && !panelRef.current?.contains(target)) setOpen(false);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener("pointerdown", handlePointerDown, true);
    document.addEventListener("keydown", handleKeyDown);
    if (shouldSearch) requestAnimationFrame(() => searchRef.current?.focus());
    return () => {
      window.removeEventListener("resize", handleViewportChange);
      window.removeEventListener("scroll", handleViewportChange, true);
      window.visualViewport?.removeEventListener("resize", handleViewportChange);
      window.visualViewport?.removeEventListener("scroll", handleViewportChange);
      document.removeEventListener("pointerdown", handlePointerDown, true);
      document.removeEventListener("keydown", handleKeyDown);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, [open, shouldSearch, filteredOptions.length]);

  const choose = (nextValue: string) => {
    onValueChange(nextValue);
    setOpen(false);
    setQuery("");
    triggerRef.current?.focus();
  };

  return (
    <div className={`relative min-w-0 ${className}`}>
      <button
        ref={triggerRef}
        type="button"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => setOpen(current => !current)}
        className={`flex min-h-10 w-full items-center justify-between gap-2 rounded-xl border border-amber-200 bg-[#fffaf0] px-3 py-2 text-left text-sm text-gray-800 shadow-sm outline-none transition-[border-color,box-shadow,background-color] duration-[1ms] hover:border-amber-400 focus:border-amber-500 focus:ring-2 focus:ring-amber-200 disabled:cursor-not-allowed disabled:opacity-50 ${buttonClassName}`}
      >
        <span className={`min-w-0 flex-1 whitespace-normal break-words leading-5 ${selected ? "" : "text-gray-500"}`}>{selected?.label ?? placeholder}</span>
        <span aria-hidden="true" className={`shrink-0 text-amber-700 transition-transform duration-[1ms] ${open ? "rotate-180" : ""}`}>⌄</span>
      </button>
      {open && typeof document !== "undefined" && createPortal(
        <div
          ref={panelRef}
          id={panelId}
          role="listbox"
          aria-label={ariaLabel}
          style={panelStyle}
          className="fixed z-[1000] flex min-w-0 flex-col overflow-hidden rounded-xl border border-amber-200 bg-[#fffaf0] p-1.5 shadow-[0_14px_35px_rgba(91,65,32,0.2)]"
        >
          {shouldSearch && (
            <input
              ref={searchRef}
              value={query}
              onChange={event => setQuery(event.target.value)}
              onKeyDown={event => event.stopPropagation()}
              placeholder={searchPlaceholder}
              className="mb-1.5 min-h-10 w-full shrink-0 rounded-lg border border-amber-200 bg-white px-3 py-2 text-sm leading-5 text-gray-800 outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-200"
            />
          )}
          <div className="min-h-0 flex-1 overscroll-contain overflow-y-auto" style={{ maxHeight: Math.max(64, Number(panelStyle.maxHeight ?? 300) - (shouldSearch ? 58 : 8)) }}>
            {filteredOptions.map(option => (
              <button
                key={option.value}
                type="button"
                role="option"
                aria-selected={option.value === value}
                disabled={option.disabled}
                onClick={() => choose(option.value)}
                className={`flex min-h-10 w-full items-center rounded-lg px-3 py-2 text-left text-sm leading-5 whitespace-normal break-words transition-colors duration-[1ms] ${option.value === value ? "bg-amber-200 font-semibold text-amber-950" : "text-gray-800 hover:bg-amber-100"} disabled:cursor-not-allowed disabled:opacity-50`}
              >
                {option.label}
              </button>
            ))}
            {filteredOptions.length === 0 && <p className="px-3 py-3 text-sm text-gray-500">沒有符合的選項</p>}
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
}
