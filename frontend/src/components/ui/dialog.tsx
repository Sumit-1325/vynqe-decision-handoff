import type { ReactElement, ReactNode } from 'react';
import { Dialog as Modal } from 'radix-ui';
import { X } from 'lucide-react';
import { Button } from './button';

type Props = {
  trigger: ReactElement;
  title: string;
  description: string;
  children: ReactNode;
  drawer?: boolean;
  busy?: boolean;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
};
export const DialogClose = Modal.Close;

export function Dialog({
  trigger,
  title,
  description,
  children,
  drawer,
  busy,
  open,
  onOpenChange,
}: Props) {
  return (
    <Modal.Root
      {...(open === undefined ? {} : { open })}
      onOpenChange={(value) => {
        if (!busy) onOpenChange?.(value);
      }}
    >
      <Modal.Trigger asChild>{trigger}</Modal.Trigger>
      <Modal.Portal>
        <Modal.Overlay className="fixed inset-0 z-30 bg-slate-950/50" />
        <Modal.Content
          className={drawer ? 'drawer' : 'dialog'}
          onOpenAutoFocus={(event) => {
            if (!drawer || !(event.target instanceof HTMLElement)) return;
            const firstLink = event.target.querySelector('a');
            if (firstLink) {
              event.preventDefault();
              firstLink.focus();
            }
          }}
        >
          <Modal.Title className={drawer ? 'sr-only' : 'pr-10 text-xl font-bold'}>
            {title}
          </Modal.Title>
          <Modal.Description className={drawer ? 'sr-only' : 'my-4 text-muted-foreground'}>
            {description}
          </Modal.Description>
          {children}
          <Modal.Close asChild>
            <Button
              disabled={!!busy}
              variant="icon"
              className="absolute top-2 right-2"
              aria-label="Close"
            >
              <X />
            </Button>
          </Modal.Close>
        </Modal.Content>
      </Modal.Portal>
    </Modal.Root>
  );
}
