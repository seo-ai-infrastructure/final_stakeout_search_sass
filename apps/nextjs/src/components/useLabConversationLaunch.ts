'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import type { ConversationShape } from '@stakeout/core/conversationPlacement';

export type LabConversationScan = {
  id: string;
  keyword: string;
  targetBusiness: string;
  totalPins: number;
  completedPins: number;
  failedPins: number;
  status: string;
  createdAt: string;
};

type ScanList = {
  ready: boolean;
  supportedPointCounts: number[];
  creditsPerPin: number;
  creditBalance: number;
  scans: LabConversationScan[];
};

type LaunchInput = {
  targetBusiness: string;
  prompts: string[];
  centerLat: number;
  centerLng: number;
  shape: ConversationShape;
  radiusMiles: number;
};

const api = '/api/intelligence-lab/conversations';
export const labConversationReportHref = (id: string) => '/intelligence-lab/ai-conversations/' + encodeURIComponent(id);
export const isActiveLabConversation = (status: string) => ['SCHEDULED', 'QUEUED', 'RUNNING'].includes(status);

export function useLabConversationLaunch(enabled: boolean, pointCount: number, workspaceKey?: string) {
  const router = useRouter();
  const [list, setList] = useState<ScanList | null>(null);
  const [listError, setListError] = useState('');
  const [launchError, setLaunchError] = useState('');
  const [launching, setLaunching] = useState(false);
  const [revision, setRevision] = useState(0);
  const session = useRef<AbortController | null>(null);
  const request = useRef<{ body: string; key: string } | null>(null);
  const submitting = useRef(false);

  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    session.current = controller;
    return () => {
      controller.abort();
      session.current = null;
      submitting.current = false;
    };
  }, [enabled]);

  useEffect(() => {
    if (!enabled) {
      setList(null);
      setListError('');
      setLaunchError('');
      setLaunching(false);
      return;
    }

    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function update() {
      try {
        const response = await fetch(api, {
          cache: 'no-store', signal: controller.signal,
          headers: workspaceKey ? { 'X-Scan-Workspace': workspaceKey } : undefined,
        });
        if (controller.signal.aborted) return;
        if (response.status === 409) {
          setList(null);
          setListError('Workspace changed. Reload before scanning.');
          return;
        }
        if (response.status === 401 || response.status === 403) {
          setList(null);
          setListError('Sign in to your workspace to run this scan.');
          return;
        }
        if (!response.ok) throw new Error();
        const next: ScanList = await response.json();
        if (controller.signal.aborted) return;
        setList(next);
        setListError('');
      } catch {
        if (controller.signal.aborted) return;
        setListError('Scan availability could not be refreshed.');
      }
      timer = setTimeout(update, 15_000);
    }
    void update();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [enabled, revision, workspaceKey]);

  function refresh() {
    setList(null);
    setListError('');
    setRevision(value => value + 1);
  }

  const rate = list?.creditsPerPin ?? null;
  const total = rate === null ? null : rate * pointCount;
  const balance = list?.creditBalance ?? null;
  const shortfall = total !== null && balance !== null ? Math.max(0, total - balance) : 0;
  const activeScan = list?.scans.find(scan => isActiveLabConversation(scan.status));
  const ready = !!list?.ready && list.supportedPointCounts.includes(pointCount) && pointCount <= 16;
  const available = enabled && ready && !listError && !shortfall && !activeScan && !launching;

  async function launch(input: LaunchInput) {
    const signal = session.current?.signal;
    if (!available || total === null || submitting.current || !signal || signal.aborted) return;
    const targetBusiness = input.targetBusiness.trim();
    const prompts = input.prompts.map(prompt => prompt.trim());
    if (!targetBusiness || prompts.length !== 4 || prompts.some(p => !p || p.length > 200 || /[\x00-\x1f\x7f]/.test(p))) {
      setLaunchError('Enter the business name and all four prompts (up to 200 characters each).');
      return;
    }
    const body = JSON.stringify({ ...input, targetBusiness, prompts, pointCount, credits: total });
    if (request.current?.body !== body) request.current = { body, key: crypto.randomUUID() };
    submitting.current = true;
    setLaunching(true);
    setLaunchError('');
    try {
      const response = await fetch(api, {
        method: 'POST', signal, headers: { 'Content-Type': 'application/json', 'Idempotency-Key': request.current.key }, body,
      });
      const result = await response.json();
      if (signal.aborted) return;
      if (!response.ok || !result.scanId || typeof result.scanId !== 'string') throw new Error(result.error || 'Could not start your scan.');
      router.push(labConversationReportHref(result.scanId));
      request.current = null;
    } catch (error) {
      if (signal.aborted) return;
      submitting.current = false;
      setLaunching(false);
      setLaunchError(error instanceof Error ? error.message : 'Could not start your scan.');
      refresh();
    }
  }

  return {
    scans: list?.scans ?? null, listError, launchError, available, ready, loading: enabled && !list && !listError,
    launching, activeScan, rate, total, balance, shortfall, refresh, launch,
  };
}
