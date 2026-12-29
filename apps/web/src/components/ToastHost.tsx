import React from 'react';

export function ToastHost({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <div className="sb-toast" role="status" aria-live="polite">
      {message}
    </div>
  );
}
