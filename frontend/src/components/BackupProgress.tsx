'use client';

import { useEffect } from 'react';
import { AlertCircle } from 'lucide-react';
import { useI18n } from '@/lib/i18n';

interface BackupProgressProps {
    percent: number;
    message: string;
    isActive: boolean;
}

export function BackupProgress({ percent, message, isActive }: BackupProgressProps) {
    const { t } = useI18n();
    useEffect(() => {
        if (!isActive) return;

        // 防止用户在操作期间刷新页面或关闭标签页
        const handleBeforeUnload = (e: BeforeUnloadEvent) => {
            e.preventDefault();
            e.returnValue = ''; // Chrome 需要设置 returnValue
            return ''; // 其他浏览器
        };

        window.addEventListener('beforeunload', handleBeforeUnload);

        return () => {
            window.removeEventListener('beforeunload', handleBeforeUnload);
        };
    }, [isActive]);

    if (!isActive) return null;

    return (
        <div className="space-y-4">
            {/* 警告横幅 */}
            <div className="flex items-start gap-3 p-4 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded-lg">
                <AlertCircle className="w-5 h-5 text-amber-600 dark:text-amber-500 flex-shrink-0 mt-0.5" />
                <div className="flex-1 text-sm">
                    <p className="font-medium text-amber-900 dark:text-amber-100 mb-1">
                        {t('backup.warningTitle')}
                    </p>
                    <p className="text-amber-700 dark:text-amber-300">
                        {t('backup.warningDesc')}
                    </p>
                </div>
            </div>

            {/* 进度条 */}
            <div className="space-y-2">
                <div className="flex items-center justify-between text-sm">
                    <span className="text-muted-foreground">{message}</span>
                    <span className="font-medium">{percent}%</span>
                </div>

                <div className="h-2 bg-secondary rounded-full overflow-hidden">
                    <div
                        className="h-full bg-primary transition-all duration-300 ease-out"
                        style={{ width: `${percent}%` }}
                    />
                </div>
            </div>
        </div>
    );
}
