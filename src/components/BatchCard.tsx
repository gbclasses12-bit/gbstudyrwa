import React from 'react';
import { BookOpen, Calendar, GraduationCap, PinOff, PlusCircle } from 'lucide-react';
import type { RwaBatch } from '../types/rwa';

interface BatchCardProps {
  batch: RwaBatch;
  enrolled: boolean;
  onOpen: () => void;
  onEnroll: () => void;
  onUnenroll: () => void;
}

function formatValidity(batch: RwaBatch): string {
  if (batch.validityLabel && batch.validityLabel.trim()) {
    return batch.validityLabel.trim();
  }
  if (batch.end_date) {
    const num = Number(batch.end_date);
    if (Number.isFinite(num) && num > 0) {
      return new Date(num * 1000).toLocaleDateString('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      });
    }
  }
  return 'Lifetime access';
}

export function BatchCard({
  batch,
  enrolled,
  onOpen,
  onEnroll,
  onUnenroll,
}: BatchCardProps) {
  const numericPrice = Number(batch.price);
  const showOldPrice = Number.isFinite(numericPrice) && numericPrice > 0;

  return (
    <article className="flex flex-wrap overflow-hidden rounded-xl border bg-white transition-shadow hover:shadow-lg dark:border-gray-700 dark:bg-gray-900">
      <div className="relative flex w-full items-center justify-between gap-4 p-4 pb-0">
        <h3 className="line-clamp-2 text-lg font-bold text-foreground">
          {batch.title}
        </h3>
        <span className="!m-0 shrink-0 rounded bg-yellow-400 px-2 py-1 text-xs font-medium text-black">
          {batch.is_trending === 'Trending' || batch.hasDemo || Number(batch.id) >= 1900 ? 'New' : 'Batch'}
        </span>
      </div>

      <div className="flex w-full flex-wrap justify-between p-4">
        <div
          onClick={onOpen}
          className="relative w-full cursor-pointer overflow-hidden rounded-lg bg-muted/30"
        >
          <img
            src={batch.thumbnail || '/assets/aistudio/gb-study-icon_5c58945d.png'}
            alt={batch.title}
            referrerPolicy="no-referrer"
            loading="lazy"
            className="aspect-video w-full object-contain"
            onError={(e) => {
              e.currentTarget.onerror = null;
              e.currentTarget.src = '/assets/aistudio/gb-study-icon_5c58945d.png';
            }}
          />
          <div className="absolute bottom-2 left-2 z-10">
            <span className="rounded-md bg-pink-500/70 px-2 py-1 text-xs font-medium text-white ring-1 ring-inset ring-pink-700/10 dark:bg-green-500/80">
              {batch.exam || 'RWA'}
            </span>
          </div>
        </div>

        <div className="w-full space-y-3 pt-3">
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <GraduationCap className="h-4 w-4 shrink-0" />
            <span className="text-xs font-semibold text-foreground">
              Free learning batch
            </span>
          </div>

          <div className="flex items-center gap-1 text-xs text-muted-foreground">
            <Calendar className="h-4 w-4 shrink-0" />
            <span>Valid till </span>
            <span className="font-semibold text-foreground">
              {formatValidity(batch)}
            </span>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center">
              <span className="text-base font-bold text-green-600 sm:text-lg dark:text-green-400">
                ₹ FREE
              </span>
              {showOldPrice && (
                <span className="ml-2 text-xs text-muted-foreground line-through">
                  ₹{numericPrice}
                </span>
              )}
            </div>
            <span className="rounded bg-green-50 px-2 py-1 text-xs text-green-600 dark:bg-green-500 dark:text-white">
              100% Free For Students
            </span>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={onOpen}
              className="inline-flex h-10 min-w-[120px] flex-1 cursor-pointer items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
            >
              <BookOpen className="mr-2 h-4 w-4" />
              Study
            </button>

            {enrolled ? (
              <button
                type="button"
                onClick={onUnenroll}
                className="inline-flex h-10 min-w-[120px] flex-1 cursor-pointer items-center justify-center rounded-md bg-red-600 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-red-700 sm:text-sm"
              >
                <PinOff className="mr-1 h-4 w-4" />
                Unenroll
              </button>
            ) : (
              <button
                type="button"
                onClick={onEnroll}
                className="inline-flex h-10 min-w-[120px] flex-1 cursor-pointer items-center justify-center rounded-md bg-green-400 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-green-600 sm:text-sm"
              >
                Enroll Now
                <PlusCircle className="ml-1 h-4 w-4" />
              </button>
            )}
          </div>
        </div>
      </div>
    </article>
  );
}
