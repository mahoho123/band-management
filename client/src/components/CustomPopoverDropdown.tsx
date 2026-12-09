import { useEffect, useMemo, useRef, useState } from "react";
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
  const searchRef = useRef<HTMLInputElement>(null);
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
    const width = Math.max(rect.width, 180);
    const left = Math.min(
      Math.max(viewportPadding, rect.left),
      Math.max(viewportPadding, window.innerWidth - width - viewportPadding),
    );
    const spaceBelow = window.innerHeight - rect.bottom - viewportPadding;
    const estimatedHeight = Math.min(360, 56 + filteredOptions.length * 38);
    const top = spaceBelow >= Math.min(estimatedHeight, 240) || spaceBelow >= rect.top
      ? rect.bottom + 4
      : Math.max(viewportPadding, rect.top - Math.min(estimatedHeight, rect.top - viewportPadding) - 4);
    setPanelStyle({ top, left, width, maxHeight: Math.max(150, Math.min(360, window.innerHeight - top - viewportPadding)) });
  };

  useEffect(() => {
    if (!open) return;
    updatePosition();
    const handleViewportChange = () => updatePosition();
    window.addEventListener("resize", handleViewportChange);
    window.addEventListener("scroll", handleViewportChange, true);
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      const panel = document.getElementById("custom-popover-dropdown-panel");
      if (!triggerRef.current?.contains(target) && !panel?.contains(target)) setOpen(false);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    if (shouldSearch) requestAnimationFrame(() => searchRef.current?.focus());
    return () => {
      window.removeEventListener("resize", handleViewportChange);
      window.removeEventListener("scroll", handleViewportChange, true);
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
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
        <span className={`min-w-0 truncate ${selected ? "" : "text-gray-500"}`}>{selected?.label ?? placeholder}</span>
        <span aria-hidden="true" className={`shrink-0 text-amber-700 transition-transform duration-[1ms] ${open ? "rotate-180" : ""}`}>⌄</span>
      </button>
      {open && typeof document !== "undefined" && createPortal(
        <div
          id="custom-popover-dropdown-panel"
          role="listbox"
          aria-label={ariaLabel}
          style={panelStyle}
          className="fixed z-[100] overflow-hidden rounded-xl border border-amber-200 bg-[#fffaf0] p-1.5 shadow-[0_14px_35px_rgba(91,65,32,0.2)]"
        >
          {shouldSearch && (
            <input
              ref={searchRef}
              value={query}
              onChange={event => setQuery(event.target.value)}
              onKeyDown={event => event.stopPropagation()}
              placeholder={searchPlaceholder}
              className="mb-1.5 w-full rounded-lg border border-amber-200 bg-white px-3 py-2 text-sm text-gray-800 outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-200"
            />
          )}
          <div className="max-h-[300px] overflow-y-auto">
            {filteredOptions.map(option => (
              <button
                key={option.value}
                type="button"
                role="option"
                aria-selected={option.value === value}
                disabled={option.disabled}
                onClick={() => choose(option.value)}
                className={`flex w-full items-center rounded-lg px-3 py-2 text-left text-sm transition-colors duration-[1ms] ${option.value === value ? "bg-amber-200 font-semibold text-amber-950" : "text-gray-800 hover:bg-amber-100"} disabled:cursor-not-allowed disabled:opacity-50`}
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
