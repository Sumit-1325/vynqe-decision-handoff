import { Component, type PropsWithChildren } from 'react';
import { Button } from '@/components/ui/button';

export class PageErrorBoundary extends Component<PropsWithChildren> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;

    return (
      <section role="alert" className="surface space-y-4 p-6">
        <h1>This page could not load</h1>
        <p>Check your connection and reload the page. You can also open another section.</p>
        <Button onClick={() => window.location.reload()}>Reload page</Button>
      </section>
    );
  }
}
