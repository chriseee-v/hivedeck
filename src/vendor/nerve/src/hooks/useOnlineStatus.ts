// @ts-nocheck
import { useEffect, useState } from 'react';
import { readOnlineStatus, subscribeToOnlineStatus } from '@/vendor/nerve/src/pwa/online';

/** Whether the browser reports a network connection; updates on online/offline. */
export function useOnlineStatus(): boolean {
  const [online, setOnline] = useState(readOnlineStatus);

  useEffect(() => subscribeToOnlineStatus(setOnline), []);

  return online;
}
