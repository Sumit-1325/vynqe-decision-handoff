import type { ReactNode } from 'react';
import { Building2, LogOut, Menu, Users } from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';
import { ThemeToggle } from '@/app/Theme';
import { availableLinks, navigationPath } from '@/constants/navigation';
import type { Permission } from '@/constants/permissions';
import { routes } from '@/constants/routes';
import { Dialog, DialogClose } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';

export type Workspace = {
  name: string;
  role: string;
  organization: string;
  permissions: readonly Permission[];
};

export function Brand() {
  return (
    <div className="flex items-center gap-2 text-[26px] font-bold">
      <svg aria-hidden="true" width="36" height="36" viewBox="0 0 36 36">
        <rect width="36" height="36" rx="10" fill="var(--primary)" />
        <path fill="#afceff" d="M6 9H13L21 28H14Z" />
        <path fill="white" d="M22 9H30L20 28H13Z" />
      </svg>
      Vynqe
    </div>
  );
}

function Sidebar({
  user,
  mobile = false,
  onSignOut,
}: {
  user: Workspace;
  mobile?: boolean;
  onSignOut: () => void;
}) {
  const { pathname, search } = useLocation();
  const selected = navigationPath(pathname, search);

  function item(path: string, label: string, icon: ReactNode) {
    const active = path === selected;
    const link = (
      <Link className="nav-item" aria-current={active ? 'page' : undefined} to={path}>
        {icon}
        {label}
      </Link>
    );
    return mobile ? (
      <DialogClose key={path} asChild>
        {link}
      </DialogClose>
    ) : (
      <div key={path}>{link}</div>
    );
  }
  return (
    <nav aria-label="Workspace" className="flex min-h-full flex-col gap-1 px-4 py-5">
      <div className="pl-2">
        <Brand />
      </div>
      <div className="surface my-7 flex items-center gap-3 p-3 text-sm">
        <span className="rounded-lg bg-accent p-2.5 text-link">
          <Building2 />
        </span>
        <div>
          <strong>{user.organization}</strong>
          <small className="block">
            {user.permissions.includes('platform:read') ? 'Platform' : 'Organization'}
          </small>
        </div>
      </div>
      <strong className="mb-2 px-3 text-[11px] text-muted-foreground uppercase">Workspace</strong>
      {availableLinks(user.permissions).map(({ path, label, icon: Icon }) =>
        item(path, label, <Icon />),
      )}
      <div className="mt-auto pt-6">{item(routes.profile, 'My profile', <Users />)}</div>
      <button className="nav-item" onClick={onSignOut}>
        <LogOut />
        Sign out
      </button>
    </nav>
  );
}

type Props = {
  user: Workspace;
  title: string;
  children: ReactNode;
  onSignOut: () => void;
};

export function AppLayout({ user, title, children, onSignOut }: Props) {
  const links = { user, onSignOut };
  const initials = user.name
    .split(' ')
    .map((part) => part[0])
    .slice(0, 2)
    .join('');
  return (
    <div className="workspace">
      <a className="sr-only focus:not-sr-only focus:fixed focus:z-50 focus:bg-card" href="#main">
        Skip to content
      </a>
      <aside className="sidebar">
        <Sidebar {...links} />
      </aside>
      <header className="flex min-h-[72px] items-center gap-2 border-b bg-card px-8 text-sm max-[801px]:px-2">
        <div className="mobile-only">
          <Dialog
            drawer
            title="Navigation"
            description="Workspace links"
            trigger={
              <Button variant="icon" aria-label="Open navigation">
                <Menu />
              </Button>
            }
          >
            <Sidebar mobile {...links} />
          </Dialog>
        </div>
        <span className="desktop-only mr-4 text-muted-foreground">Workspace /</span>
        <div className="mr-auto flex flex-wrap items-center gap-x-2">
          <strong>{title}</strong>
        </div>
        <ThemeToggle />
        <Link
          className="flex min-h-11 items-center gap-3"
          to={routes.profile}
          aria-label="Open profile"
        >
          <strong className="grid size-10 place-items-center rounded-full bg-accent text-link">
            {initials}
          </strong>
          <div className="desktop-only min-w-28">
            <strong>{user.name}</strong>
            <small className="block">{user.role}</small>
          </div>
        </Link>
      </header>
      <main
        id="main"
        tabIndex={-1}
        className="grid min-w-0 gap-5 p-8 max-[801px]:gap-4 max-[801px]:px-4"
      >
        {children}
      </main>
    </div>
  );
}
