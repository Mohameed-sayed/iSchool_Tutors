import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '../index.css';
import PreviewApp from './PreviewApp.tsx';

// Preview entrypoint: must never import Supabase, Auth, RPC adapters, or Production App.
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <PreviewApp />
  </StrictMode>,
);
