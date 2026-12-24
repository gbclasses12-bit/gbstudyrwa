import React, { useEffect, useState } from 'react';
import { BookmarkCheck } from 'lucide-react';
import type { RwaBatch } from '../types/rwa';
import { BatchCard } from '../components/BatchCard';
import {
  enrollBatch,
  getEnrolledBatches,
  unenrollBatch,
} from '../utils/storage';
import { useToast } from '../components/Toast';

interface MyBatchesPageProps {
  navigate: (to: string) => void;
}

export function MyBatchesPage({ navigate }: MyBatchesPageProps) {
  const [batches, setBatches] = useState<RwaBatch[]>(() => getEnrolledBatches());
  const { showToast } = useToast();

  useEffect(() => {
    const sync = () => setBatches(getEnrolledBatches());
    window.addEventListener('batchesUpdated', sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener('batchesUpdated', sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  const handleOpen = (batch: RwaBatch) => {
    try {
      sessionStorage.setItem(
        `rwa_meta_${batch.id}`,
        JSON.stringify({
          id: batch.id,
          title: batch.title,
          thumbnail: batch.thumbnail || '',
        })
      );
    } catch {
      // Ignore
    }
    navigate(`/rwa/${encodeURIComponent(String(batch.id))}`);
  };

  const handleUnenroll = (batch: RwaBatch) => {
    unenrollBatch(String(batch.id));
    setBatches(getEnrolledBatches());
    showToast(`You have been unenrolled from "${batch.title}".`, 'info');
  };

  return (
    <div className="container mx-auto px-4 py-6">
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-foreground">My Batches</h1>
        <p className="text-sm text-muted-foreground">
          Quick access to batches you have enrolled in
        </p>
      </div>

      {batches.length > 0 ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {batches.map((batch) => (
            <BatchCard
              key={batch.id}
              batch={batch}
              enrolled
              onOpen={() => handleOpen(batch)}
              onEnroll={() => {
                enrollBatch(batch);
                setBatches(getEnrolledBatches());
              }}
              onUnenroll={() => handleUnenroll(batch)}
            />
          ))}
        </div>
      ) : (
        <div className="grid min-h-[50vh] place-items-center text-center">
          <div>
            <BookmarkCheck className="mx-auto h-12 w-12 text-muted-foreground/60" />
            <h2 className="mt-4 text-lg font-semibold text-foreground">
              No enrolled batches yet
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Click "Enroll Now" on any batch to pin it here.
            </p>
            <button
              type="button"
              onClick={() => navigate('/rwa')}
              className="mt-4 rounded-lg bg-green-400 px-5 py-2.5 text-sm font-medium text-white transition hover:bg-green-600"
            >
              Browse Batches
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
