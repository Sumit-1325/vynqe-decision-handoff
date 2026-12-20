import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils';

const field = 'min-h-11 min-w-0 rounded-lg border bg-card px-3 text-base';
export function Input({ className, ...props }: ComponentProps<'input'>) {
  return <input className={cn(field, className)} {...props} />;
}
export function Select({ className, ...props }: ComponentProps<'select'>) {
  return <select className={cn(field, className)} {...props} />;
}
