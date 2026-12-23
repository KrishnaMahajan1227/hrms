import { useEffect, useRef } from 'react';

export default function ProjectDialog({ close, children, preventClose = false }) {
  const dialog = useRef(null);
  useEffect(() => {
    const node = dialog.current;
    node.showModal();
    return () => node.close();
  }, []);
  return (
    <dialog
      ref={dialog}
      className="project-dialog"
      aria-labelledby="project-dialog-title"
      onCancel={e => { e.preventDefault(); if (!preventClose) close(); }}
    >
      {children}
    </dialog>
  );
}
