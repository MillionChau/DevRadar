import React, { useState, useRef, useEffect, useLayoutEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';

export type TooltipPosition = 'top' | 'bottom' | 'left' | 'right';

export interface TooltipProps {
  content: React.ReactNode;
  /** Vị trí ưu tiên. Tooltip tự lật sang phía đối diện nếu không đủ chỗ trong viewport. */
  position?: TooltipPosition;
  delay?: number;
  disabled?: boolean;
  className?: string;
  children: React.ReactElement;
}

const GAP = 8; // khoảng cách giữa trigger và tooltip
const VIEWPORT_PADDING = 8; // khoảng đệm tối thiểu với mép màn hình

const OPPOSITE: Record<TooltipPosition, TooltipPosition> = {
  top: 'bottom',
  bottom: 'top',
  left: 'right',
  right: 'left',
};

interface Coords {
  top: number;
  left: number;
  placement: TooltipPosition;
  arrowOffset: number; // vị trí mũi tên theo trục phụ (px, tính từ mép tooltip)
}

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), Math.max(min, max));

/** Kiểm tra tooltip có vừa viewport ở phía `placement` hay không */
const fits = (placement: TooltipPosition, trigger: DOMRect, tip: DOMRect, vw: number, vh: number) => {
  switch (placement) {
    case 'top':
      return trigger.top - GAP - tip.height >= VIEWPORT_PADDING;
    case 'bottom':
      return trigger.bottom + GAP + tip.height <= vh - VIEWPORT_PADDING;
    case 'left':
      return trigger.left - GAP - tip.width >= VIEWPORT_PADDING;
    case 'right':
      return trigger.right + GAP + tip.width <= vw - VIEWPORT_PADDING;
  }
};

const computeCoords = (preferred: TooltipPosition, trigger: DOMRect, tip: DOMRect): Coords => {
  const vw = window.innerWidth;
  const vh = window.innerHeight;

  let placement = preferred;
  if (!fits(preferred, trigger, tip, vw, vh) && fits(OPPOSITE[preferred], trigger, tip, vw, vh)) {
    placement = OPPOSITE[preferred];
  }

  let top: number;
  let left: number;
  let arrowOffset: number;

  if (placement === 'top' || placement === 'bottom') {
    const centerX = trigger.left + trigger.width / 2;
    left = clamp(centerX - tip.width / 2, VIEWPORT_PADDING, vw - tip.width - VIEWPORT_PADDING);
    top = placement === 'top' ? trigger.top - GAP - tip.height : trigger.bottom + GAP;
    arrowOffset = clamp(centerX - left, 10, tip.width - 10);
  } else {
    const centerY = trigger.top + trigger.height / 2;
    top = clamp(centerY - tip.height / 2, VIEWPORT_PADDING, vh - tip.height - VIEWPORT_PADDING);
    left = placement === 'left' ? trigger.left - GAP - tip.width : trigger.right + GAP;
    arrowOffset = clamp(centerY - top, 8, tip.height - 8);
  }

  return { top, left, placement, arrowOffset };
};

export const Tooltip: React.FC<TooltipProps> = ({
  content,
  position = 'top',
  delay = 120,
  disabled = false,
  className = '',
  children,
}) => {
  const [isVisible, setIsVisible] = useState(false);
  const [coords, setCoords] = useState<Coords | null>(null);
  const timeoutRef = useRef<number | null>(null);
  const triggerRef = useRef<HTMLSpanElement>(null);
  const tooltipRef = useRef<HTMLSpanElement>(null);

  const showTooltip = () => {
    if (disabled || !content) return;
    timeoutRef.current = window.setTimeout(() => {
      setIsVisible(true);
    }, delay);
  };

  const hideTooltip = () => {
    if (timeoutRef.current) {
      clearTimeout(timeoutRef.current);
      timeoutRef.current = null;
    }
    setIsVisible(false);
    setCoords(null);
  };

  const updatePosition = useCallback(() => {
    if (!triggerRef.current || !tooltipRef.current) return;
    setCoords(
      computeCoords(position, triggerRef.current.getBoundingClientRect(), tooltipRef.current.getBoundingClientRect())
    );
  }, [position]);

  // Đo kích thước thật rồi mới đặt vị trí (trước khi trình duyệt vẽ → không nhấp nháy)
  useLayoutEffect(() => {
    if (isVisible) updatePosition();
  }, [isVisible, content, updatePosition]);

  // Cập nhật vị trí khi cuộn / đổi kích thước cửa sổ
  useEffect(() => {
    if (!isVisible) return;
    window.addEventListener('scroll', updatePosition, true);
    window.addEventListener('resize', updatePosition);
    return () => {
      window.removeEventListener('scroll', updatePosition, true);
      window.removeEventListener('resize', updatePosition);
    };
  }, [isVisible, updatePosition]);

  useEffect(() => {
    return () => {
      if (timeoutRef.current) {
        clearTimeout(timeoutRef.current);
      }
    };
  }, []);

  if (disabled || !content) {
    return children;
  }

  const placement = coords?.placement ?? position;

  const arrowClasses: Record<TooltipPosition, string> = {
    top: 'top-full -translate-x-1/2 border-t-surface-border border-l-transparent border-r-transparent border-b-transparent',
    bottom: 'bottom-full -translate-x-1/2 border-b-surface-border border-l-transparent border-r-transparent border-t-transparent',
    left: 'left-full -translate-y-1/2 border-l-surface-border border-t-transparent border-b-transparent border-r-transparent',
    right: 'right-full -translate-y-1/2 border-r-surface-border border-t-transparent border-b-transparent border-l-transparent',
  };

  const arrowStyle: React.CSSProperties =
    placement === 'top' || placement === 'bottom'
      ? { left: coords?.arrowOffset ?? '50%' }
      : { top: coords?.arrowOffset ?? '50%' };

  const bubble = isVisible
    ? createPortal(
        <span
          ref={tooltipRef}
          role="tooltip"
          style={{
            position: 'fixed',
            top: coords?.top ?? 0,
            left: coords?.left ?? 0,
            // Ẩn trong lần render đo kích thước đầu tiên
            visibility: coords ? 'visible' : 'hidden',
          }}
          className={`z-[1000] pointer-events-none animate-in fade-in zoom-in-95 duration-150 ${className}`}
        >
          <span className="relative block text-xs font-medium text-text-main bg-surface-elevated/95 backdrop-blur-md border border-surface-border px-2.5 py-1 rounded shadow-xl whitespace-nowrap max-w-[calc(100vw-16px)] overflow-hidden text-ellipsis">
            {content}
          </span>
          <span
            className={`absolute border-4 w-0 h-0 pointer-events-none ${arrowClasses[placement]}`}
            style={arrowStyle}
          />
        </span>,
        document.body
      )
    : null;

  return (
    <span
      ref={triggerRef}
      className="relative inline-flex items-center justify-center"
      onMouseEnter={showTooltip}
      onMouseLeave={hideTooltip}
      onFocus={showTooltip}
      onBlur={hideTooltip}
    >
      {children}
      {bubble}
    </span>
  );
};

export default Tooltip;
