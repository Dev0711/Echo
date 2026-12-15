'use client';
import { useEffect } from 'react';

/** Connections now live inside the app. Old links to /settings land there. */
export default function SettingsRedirect() {
  useEffect(() => { window.location.replace('/dashboard#connections'); }, []);
  return null;
}
