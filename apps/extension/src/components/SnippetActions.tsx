import React, { useEffect, useRef, useState } from 'react';
import { Copy, MoreHorizontal, Trash2, History } from 'lucide-react';

/** Native disclosure keeps normal Tab navigation and provides a labelled action list. */
export function SnippetActions({
  trigger,
  duplicate,
  remove,
  history,
}: {
  trigger: string;
  duplicate: () => void;
  remove: () => void;
  history?: () => void;
}) {
  const details = useRef<HTMLDetailsElement>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (details.current && !details.current.contains(event.target as Node))
        details.current.open = false;
    };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [open]);
  const close = () => {
    if (details.current) {
      details.current.open = false;
      details.current.querySelector('summary')?.focus();
    }
  };
  return (
    <details
      className="snippet-more"
      ref={details}
      onToggle={(event) => setOpen(event.currentTarget.open)}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && details.current?.open) {
          event.preventDefault();
          event.stopPropagation();
          close();
        }
      }}
    >
      <summary
        className="icon-button"
        aria-label={`More actions for ${trigger}`}
        title={`More actions for ${trigger}`}
      >
        <MoreHorizontal size={15} />
      </summary>
      <div
        className="snippet-action-list"
        role="group"
        aria-label={`Actions for ${trigger}`}
      >
        <button
          type="button"
          onClick={() => {
            close();
            duplicate();
          }}
        >
          <Copy size={14} />
          Duplicate
        </button>
        {history && (
          <button
            type="button"
            onClick={() => {
              close();
              history();
            }}
          >
            <History size={14} />
            Edit history
          </button>
        )}
        <button
          type="button"
          title="Delete snippet"
          aria-label="Delete snippet"
          onClick={() => {
            close();
            remove();
          }}
        >
          <Trash2 size={14} />
          Delete
        </button>
      </div>
    </details>
  );
}
