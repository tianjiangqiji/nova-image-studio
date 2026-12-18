'use client';

import dynamic from 'next/dynamic';

const WorkspaceApp = dynamic(() => import('@/components/workspace/WorkspaceApp'), { ssr: false });

export default function Home() {
  return <WorkspaceApp />;
}
