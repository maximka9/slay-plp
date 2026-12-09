import type { ButtonHTMLAttributes } from 'react';
import { cn } from './cn';

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'ghost' | 'quiet' };
export function Button({ className, variant = 'primary', ...props }: ButtonProps) {
  return <button className={cn('btn', `btn-${variant}`, className)} {...props} />;
}
