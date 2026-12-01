'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';

const STORAGE_KEY = 'freshmart_nav_stack_v1';
const NAV_EVENT = 'freshmart-nav-stack-updated';

function readStack(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function writeStack(stack: string[]) {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(stack.slice(-40)));
    window.dispatchEvent(new Event(NAV_EVENT));
  } catch {
    // ignore storage errors
  }
}

export function NavHistoryTracker() {
  const pathname = usePathname();
  const popPendingRef = useRef(false);

  useEffect(() => {
    const onPopState = () => {
      popPendingRef.current = true;
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    if (!pathname || pathname === '/login') return;
    const currentUrl =
      typeof window !== 'undefined' ? `${window.location.pathname}${window.location.search}` : pathname;
    const stack = readStack();

    if (popPendingRef.current) {
      popPendingRef.current = false;
      const idx = stack.lastIndexOf(currentUrl);
      if (idx >= 0) {
        writeStack(stack.slice(0, idx + 1));
        return;
      }
    }

    if (stack[stack.length - 1] !== currentUrl) {
      stack.push(currentUrl);
      writeStack(stack);
    } else {
      window.dispatchEvent(new Event(NAV_EVENT));
    }
  }, [pathname]);

  return null;
}

export function useSmartBack(fallbackHref = '/') {
  const router = useRouter();
  const pathname = usePathname();
  const [previousUrl, setPreviousUrl] = useState<string | null>(null);

  useEffect(() => {
    const sync = () => {
      const stack = readStack();
      const prev = stack.length >= 2 ? stack[stack.length - 2] : null;
      setPreviousUrl(prev && prev !== '/login' ? prev : null);
    };
    sync();
    window.addEventListener(NAV_EVENT, sync);
    return () => window.removeEventListener(NAV_EVENT, sync);
  }, [pathname]);

  const goBack = useCallback(() => {
    const stack = readStack();
    const prev = stack.length >= 2 ? stack[stack.length - 2] : null;
    if (prev && prev !== '/login') {
      writeStack(stack.slice(0, -1));
      if (typeof window !== 'undefined' && window.history.length > 1) {
        router.back();
        return;
      }
      router.push(prev);
      return;
    }
    router.push(fallbackHref);
  }, [router, fallbackHref]);

  return {
    canGoBack: Boolean(previousUrl),
    targetHref: previousUrl ?? fallbackHref,
    goBack,
  };
}

export function SmartBackLink({
  fallbackHref,
  label = '‹ Quay lại trang trước',
  className,
}: {
  fallbackHref: string;
  label?: string;
  className?: string;
}) {
  const { canGoBack, targetHref, goBack } = useSmartBack(fallbackHref);
  const displayLabel = canGoBack ? label : label.replace('trang trước', 'danh sách');

  return (
    <a
      href={targetHref}
      className={className}
      onClick={(event) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
        event.preventDefault();
        goBack();
      }}
    >
      {displayLabel}
    </a>
  );
}
