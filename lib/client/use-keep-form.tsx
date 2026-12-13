"use client";

import { useActionState, useTransition } from "react";

/**
 * Runs a form action without React clearing the fields afterwards, so a validation error doesn't
 * throw away what was typed.
 */
export function useKeepForm<T extends { error?: string; ok?: string }>(action: (prev: T | undefined, fd: FormData) => Promise<T | undefined>, onOk?: () => void) {
  const [state, dispatch, pending] = useActionState(async (prev: T | undefined, fd: FormData) => {
    const r = await action(prev, fd);
    if (r?.ok) onOk?.();
    return r;
  }, undefined);
  const [, start] = useTransition();
  const onSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    start(() => dispatch(fd));
  };
  return { state, pending, onSubmit };
}

export const ErrorText = ({ text }: { text?: string }) => (text ? <p role="alert" className="text-sm text-red-700">{text}</p> : null);
