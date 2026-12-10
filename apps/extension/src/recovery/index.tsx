import React from 'react';
import { createRoot } from 'react-dom/client';
import '../styles/global.css';
import './recovery.css';
import { RecoveryPage } from './RecoveryPage';
import { RecoveryGate } from '../components/RecoveryGate';
createRoot(document.getElementById('root')!).render(
  <RecoveryGate>
    <RecoveryPage />
  </RecoveryGate>,
);
