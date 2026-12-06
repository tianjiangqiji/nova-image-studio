'use client';

import dynamic from 'next/dynamic';

const WorkspaceShell = dynamic(
  () => import('@/components/workspace/WorkspaceShell').then(module => module.WorkspaceShell),
  { ssr: false },
);

export default function Home() {
  return <WorkspaceShell />;
}
